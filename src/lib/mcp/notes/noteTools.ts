// QR ノートのノートを Claude から読み書きするツール (docs/138 §4-4)。
// DB は NoteRepo (noteRepo.ts) 越しにしか触らない — テストでは差し替える。
//
// 守っていること:
//   - **本文の丸ごとの上書きはさせない。** 末尾に足すか、一致した 1 か所を置き換える
//     (モデルがほかの段落を落とす事故を防ぐ)
//   - 書き換える前の本文はノートの履歴に残す。残せなければ書かない
//   - 図のフェンスは書き込む前に検査し、読めなければ書かない (fenceCheck.ts)
//   - シークレットは伏せて渡し、参照に触る書き換えは断る (noteText.ts)
//   - ゴミ箱のノートは読まない・書かない。削除と公開の切り替えは持たない
import { pickCircuitFences } from '../../circuit/fences'
import { MAX_CIRCUITS_PER_MEMO } from '../../circuit/types'
import { MAX_QUERY_LENGTH } from '../../api/searchParams'
import { suggestFenceLang } from '../../markdown/fenceLanguages'
import { memoSummary } from '../../markdown/memoSummary'
import { extractTags } from '../../markdown/tags/tags'
import { optionalInteger, optionalString, rejectUnknownKeys, requiredItemId, requiredString } from '../args'
import { ToolError, type McpTool } from '../types'
import { addedFences, checkableFences, checkFence, fenceKey } from './fenceCheck'
import { appendBlock, assertWritableText, redactSecrets, replaceOnce, toLf } from './noteText'
import { fencesIn } from './parsed'
import { assertSafeBody } from './writeGuard'

export interface StoredNote {
  itemId: string
  memo: string
  tags: readonly string[]
  updatedAt: Date
  deleted: boolean
  isPublic: boolean
}

export interface NotePage {
  notes: readonly StoredNote[]
  total: number
  page: number
  pageCount: number
}

export type UpdateResult = 'ok' | 'conflict' | 'missing' | 'historyFailed'

export interface NoteRepo {
  // ゴミ箱を除く検索。更新の新しい順
  searchNotes(query: string, page: number): Promise<NotePage>
  getNote(itemId: string): Promise<StoredNote | null>
  // 新しいノートを作り、その itemId を返す
  createNote(memo: string): Promise<string>
  // いまの本文を履歴に残してから、updatedAt が読んだときのままなら書く
  updateNote(itemId: string, memo: string, updatedAt: Date): Promise<UpdateResult>
}

export interface NoteToolContext {
  readonly repo: NoteRepo
  // ノートを開く URL の土台 (https://qr.tommie.jp)
  readonly origin: string
}

// 1 回の呼び出しで書ける字数。JSON-RPC の本文の上限 (lib/mcp/http.ts) に、
// edit_note の 2 つを足しても収まる大きさ
export const MAX_WRITE_CHARS = 10_000
const MAX_SEARCH_PAGE = 1000
// 図の検査は同期の描画。1 回の書き込みで足せる数を抑える
export const MAX_NEW_FENCES = 8

interface NoteSummary {
  itemId: string
  title: string
  tags: readonly string[]
  public: boolean
  url: string
}

function summaryOf(ctx: NoteToolContext, itemId: string, memo: string, isPublic: boolean): NoteSummary {
  // 見出しとタグは、伏せた後の本文から拾う
  const shown = redactSecrets(memo)
  return {
    itemId,
    title: memoSummary(shown),
    tags: extractTags(shown),
    public: isPublic,
    url: `${ctx.origin}/item/${itemId}`,
  }
}

async function loadNote(ctx: NoteToolContext, itemId: string): Promise<StoredNote> {
  const note = await ctx.repo.getNote(itemId)
  if (note === null || note.deleted) {
    throw new ToolError('その itemId のノートは見つかりません (ゴミ箱に移したか、無いノートです)')
  }
  return note
}

// フェンスの言語名の打ち間違い (黙ってコードとして表示される) を知らせる
function typoWarnings(before: string, after: string): string[] {
  const old = new Set(fencesIn(before).map(fenceKey))
  return fencesIn(after)
    .filter((fence) => !old.has(fenceKey(fence)))
    .flatMap((fence) => {
      const suggestion = suggestFenceLang(fence.lang)
      return suggestion === null
        ? []
        : [`言語名 ${fence.lang} は ${suggestion} の打ち間違いではありませんか (このままでは図になりません)`]
    })
}

function assertCircuitCount(before: string, after: string): void {
  const circuits = pickCircuitFences(fencesIn(after)).length
  if (circuits > MAX_CIRCUITS_PER_MEMO && circuits > pickCircuitFences(fencesIn(before)).length) {
    throw new ToolError(`1 つのノートに描ける回路図は ${MAX_CIRCUITS_PER_MEMO} 個までです`)
  }
}

// 足した図が、足した後の本文でも図のままであること。本文の末尾でコードの区切りが
// 開いたままだと、足した分がコードの中に入る
function assertStaysDrawn(appended: string, after: string): void {
  const drawn = new Set(checkableFences(after).map(fenceKey))
  if (!checkableFences(appended).every((fence) => drawn.has(fenceKey(fence)))) {
    throw new ToolError(
      '本文の末尾に閉じていないコードの区切りがあるので、足しても図になりません。先に edit_note で閉じてください',
    )
  }
}

// 描画の合間に、ほかの要求を通す
const yieldToOthers = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

async function checkFences(before: string, after: string): Promise<{ errors: string[]; warnings: string[] }> {
  const fences = addedFences(before, after)
  if (fences.length > MAX_NEW_FENCES) {
    throw new ToolError(`一度に足せる図は ${MAX_NEW_FENCES} 個までです。分けて足してください`)
  }
  const errors: string[] = []
  const warnings: string[] = []
  for (const fence of fences) {
    await yieldToOthers()
    const result = await checkFence(fence.lang, fence.source)
    errors.push(...result.errors.map((message) => `${fence.lang}: ${message}`))
    warnings.push(...result.warnings.map((message) => `${fence.lang}: ${message}`))
  }
  return { errors, warnings }
}

// 書き込んでよいかを確かめ、伝える警告を返す。だめなら ToolError。
// appended は末尾に足した分 (書き換えのときは空)
async function checkWrite(before: string, after: string, appended = ''): Promise<string[]> {
  // 先頭に置く。ここより前で本文を解析しない
  assertSafeBody(before, after)
  assertCircuitCount(before, after)
  assertStaysDrawn(appended, after)
  const { errors, warnings } = await checkFences(before, after)
  if (errors.length > 0) {
    throw new ToolError(`図が読めないので保存していません。直して送り直してください\n${errors.join('\n')}`)
  }
  return [...typoWarnings(before, after), ...warnings]
}

const withWarnings = (warnings: string[]): { warnings?: string[] } => (warnings.length > 0 ? { warnings } : {})

// 読んでから書くまでに QR ノートで書き換えられたら、読み直して 1 度だけやり直す
const UPDATE_ATTEMPTS = 2

async function rewriteNote(
  ctx: NoteToolContext,
  itemId: string,
  change: (memo: string) => string,
  appended = '',
): Promise<Record<string, unknown>> {
  for (let attempt = 1; attempt <= UPDATE_ATTEMPTS; attempt++) {
    const note = await loadNote(ctx, itemId)
    const before = toLf(note.memo)
    const after = change(before)
    if (after === before) {
      return { updated: false, ...summaryOf(ctx, itemId, before, note.isPublic) }
    }
    const warnings = await checkWrite(before, after, appended)
    const result = await ctx.repo.updateNote(itemId, after, note.updatedAt)
    if (result === 'ok') {
      return { updated: true, ...summaryOf(ctx, itemId, after, note.isPublic), ...withWarnings(warnings) }
    }
    if (result === 'missing') {
      throw new ToolError('その itemId のノートは見つかりません')
    }
    if (result === 'historyFailed') {
      throw new ToolError('いまの本文を履歴に残せなかったので、書き換えていません')
    }
  }
  throw new ToolError('QR ノートで同時に書き換えられているので書けませんでした。少しおいてやり直してください')
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const

const ITEM_ID_SCHEMA = {
  type: 'string',
  description: 'search_notes が返した itemId (ノートの URL の /item/ の後ろと同じ)',
}

const FENCE_NOTE = '図のフェンス (circuit・breadboard など) は保存の前に検査し、読めなければ保存しない。'

const searchNotes: McpTool<NoteToolContext> = {
  name: 'search_notes',
  title: 'ノートを探す',
  description:
    'QR ノートのノートを探す。query は検索式 (語を空白で並べると AND、"#タグ"、OR、先頭の ! で否定)。' +
    '省くと全部。更新の新しい順に 1 ページ 20 件を返す。',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '検索式 (例: "#回路 ローパス")。省くと全部' },
      page: { type: 'integer', minimum: 1, maximum: MAX_SEARCH_PAGE, description: '何ページ目か。省くと 1' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'ノートを探す', ...READ_ONLY, idempotentHint: true },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['query', 'page'])
    const query = (optionalString(args, 'query', MAX_QUERY_LENGTH) ?? '').trim()
    const requested = optionalInteger(args, 'page', 1, MAX_SEARCH_PAGE) ?? 1
    const { notes, total, page, pageCount } = await ctx.repo.searchNotes(query, requested)
    return {
      total,
      page,
      pageCount,
      notes: notes.map((note) => ({
        ...summaryOf(ctx, note.itemId, note.memo, note.isPublic),
        updatedAt: note.updatedAt.toISOString(),
      })),
    }
  },
}

const getNote: McpTool<NoteToolContext> = {
  name: 'get_note',
  title: 'ノートを読む',
  description: 'ノート 1 件の本文 (markdown) を返す。[シークレット] は暗号化した部分で、中身は渡らない。',
  inputSchema: {
    type: 'object',
    properties: { itemId: ITEM_ID_SCHEMA },
    required: ['itemId'],
    additionalProperties: false,
  },
  annotations: { title: 'ノートを読む', ...READ_ONLY, idempotentHint: true },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId'])
    const note = await loadNote(ctx, requiredItemId(args))
    const memo = toLf(note.memo)
    return {
      ...summaryOf(ctx, note.itemId, memo, note.isPublic),
      updatedAt: note.updatedAt.toISOString(),
      memo: redactSecrets(memo),
    }
  },
}

const addNote: McpTool<NoteToolContext> = {
  name: 'add_note',
  title: 'ノートを作る',
  description:
    `新しいノートを 1 つ作る。text は markdown の本文で、1 行目が見出し、タグは本文に #タグ と書く。${FENCE_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string', description: `本文 (${MAX_WRITE_CHARS} 文字まで)` } },
    required: ['text'],
    additionalProperties: false,
  },
  annotations: {
    title: 'ノートを作る',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['text'])
    const text = toLf(requiredString(args, 'text', MAX_WRITE_CHARS))
    assertWritableText(text)
    const memo = appendBlock('', text)
    const warnings = await checkWrite('', memo)
    const itemId = await ctx.repo.createNote(memo)
    return { created: true, ...summaryOf(ctx, itemId, memo, false), ...withWarnings(warnings) }
  },
}

const appendNote: McpTool<NoteToolContext> = {
  name: 'append_note',
  title: 'ノートに書き足す',
  description: `ノートの本文の末尾に、1 行あけて markdown を足す。回路図を足すのはこれ。${FENCE_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: {
      itemId: ITEM_ID_SCHEMA,
      text: { type: 'string', description: `足す markdown (${MAX_WRITE_CHARS} 文字まで)` },
    },
    required: ['itemId', 'text'],
    additionalProperties: false,
  },
  annotations: {
    title: 'ノートに書き足す',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId', 'text'])
    const itemId = requiredItemId(args)
    const text = toLf(requiredString(args, 'text', MAX_WRITE_CHARS))
    assertWritableText(text)
    return rewriteNote(ctx, itemId, (memo) => appendBlock(memo, text), text)
  },
}

const editNote: McpTool<NoteToolContext> = {
  name: 'edit_note',
  title: 'ノートの一部を書き換える',
  description:
    'ノートの本文の old_text を new_text に置き換える。old_text は本文に 1 か所だけある字をそのまま渡す ' +
    `(get_note で読んでから)。new_text を空にすると消す。図を直すときは、直す行かフェンスを丸ごと指す。${FENCE_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: {
      itemId: ITEM_ID_SCHEMA,
      old_text: { type: 'string', description: '置き換える字 (本文に 1 か所だけあるもの)' },
      new_text: { type: 'string', description: '置き換えた後の字。空なら消す' },
    },
    required: ['itemId', 'old_text', 'new_text'],
    additionalProperties: false,
  },
  annotations: {
    title: 'ノートの一部を書き換える',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId', 'old_text', 'new_text'])
    const itemId = requiredItemId(args)
    const oldText = toLf(requiredString(args, 'old_text', MAX_WRITE_CHARS))
    const newText = optionalString(args, 'new_text', MAX_WRITE_CHARS)
    if (newText === undefined) {
      throw new ToolError('new_text を渡してください (消すときは空の文字列)')
    }
    assertWritableText(newText)
    return rewriteNote(ctx, itemId, (memo) => replaceOnce(memo, oldText, toLf(newText)))
  },
}

export const NOTE_TOOLS: readonly McpTool<NoteToolContext>[] = [searchNotes, getNote, addNote, appendNote, editNote]

export const NOTE_SERVER_INSTRUCTIONS =
  'QR ノートのノート (markdown。1 行目が見出し、タグは本文の #タグ) を探して読み、足し、一部を書き換える。' +
  '回路図などの図は、言語名を circuit・breadboard・perfboard・copper・vna・scope・spectrum・graph・logic にした' +
  'コードフェンスに YAML で書くと描かれる (tommie-fence の記法。tommie-fence の MCP が使えるなら、書く前に ' +
  'fence_guide と fence_examples を読む)。回路図の例:\n' +
  '```circuit\n' +
  'title: RC ローパス\n' +
  'parts:\n' +
  '  IN:  port 1,1\n' +
  '  R1:  resistor 1,1 2,1 10k\n' +
  '  C1:  capacitor 2,1 2,2 100n\n' +
  '  OUT: port 3,1\n' +
  '  G1:  ground 2,2\n' +
  'wires:\n' +
  '  - 2,1 -- 3,1\n' +
  '```\n' +
  '保存の前に QR ノートの版で図を検査し、読めない行があれば保存せずに返すので、直して送り直す。' +
  '書き換える前に get_note で今の本文を読む。公開中 (public: true) のノートは、書き込む内容を利用者に' +
  '確かめてから書く。[シークレット] は暗号化した部分で、読むことも書き換えることもできない。' +
  '外部のサイトの画像は足せない (リンクにする)。書き換える前の本文はノートの履歴に残る。'
