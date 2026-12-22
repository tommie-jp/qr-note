import { beforeEach, describe, expect, test } from 'vitest'
import { extractTags } from '@/lib/markdown/tags/tags'
import { ToolError } from '../types'
import { checkFence } from './fenceCheck'
import {
  NOTE_SERVER_INSTRUCTIONS,
  NOTE_TOOLS,
  type NoteRepo,
  type NoteToolContext,
  type StoredNote,
  type UpdateResult,
} from './noteTools'

const ORIGIN = 'https://qr.tommie.jp'
const ID_A = '019b1a00-0000-7000-8000-00000000000a'
const ID_B = '019b1a00-0000-7000-8000-00000000000b'
const ID_NEW = '019b1a00-0000-7000-8000-0000000000ff'
const SECRET = '![口座の番号](/api/secrets/11111111-2222-3333-4444-555555555555)'

const GOOD_CIRCUIT = '```circuit\nparts:\n  R1: resistor 1,1 2,1 10k\n```'
const BAD_CIRCUIT = '```circuit\nparts:\n  X1: nothing 1,1\n```'

class FakeRepo implements NoteRepo {
  notes = new Map<string, StoredNote>()
  conflictsLeft = 0
  historyFails = false
  queries: Array<[string, number]> = []

  put(itemId: string, memo: string, extra: Partial<StoredNote> = {}): void {
    this.notes.set(itemId, {
      itemId,
      memo,
      tags: extractTags(memo),
      updatedAt: new Date(1000),
      deleted: false,
      isPublic: false,
      ...extra,
    })
  }

  memoOf(itemId: string): string {
    return this.notes.get(itemId)?.memo ?? ''
  }

  async searchNotes(query: string, page: number) {
    this.queries.push([query, page])
    const notes = [...this.notes.values()].filter((note) => !note.deleted)
    return { notes, total: notes.length, page, pageCount: 1 }
  }

  async getNote(itemId: string) {
    return this.notes.get(itemId) ?? null
  }

  async createNote(memo: string) {
    this.put(ID_NEW, memo)
    return ID_NEW
  }

  async updateNote(itemId: string, memo: string, updatedAt: Date): Promise<UpdateResult> {
    const note = this.notes.get(itemId)
    if (note === undefined) {
      return 'missing'
    }
    if (this.historyFails) {
      return 'historyFailed'
    }
    if (this.conflictsLeft > 0) {
      this.conflictsLeft--
      this.notes.set(itemId, { ...note, updatedAt: new Date(note.updatedAt.getTime() + 1) })
      return 'conflict'
    }
    if (note.updatedAt.getTime() !== updatedAt.getTime()) {
      return 'conflict'
    }
    this.notes.set(itemId, { ...note, memo, updatedAt: new Date(updatedAt.getTime() + 1) })
    return 'ok'
  }
}

let repo: FakeRepo
let ctx: NoteToolContext

function tool(name: string) {
  const found = NOTE_TOOLS.find((t) => t.name === name)
  if (found === undefined) {
    throw new Error(name)
  }
  return (args: Record<string, unknown>) => found.run(args, ctx)
}

beforeEach(() => {
  repo = new FakeRepo()
  ctx = { repo, origin: ORIGIN }
  repo.put(ID_A, `# RC フィルタ\n\n#回路\n\n抵抗は 10k。\nコンデンサは 100n。\n`)
  repo.put(ID_B, `# 銀行\n\n${SECRET}\n\n口座の番号は窓口で聞く。\n`)
})

describe('ツールの一覧', () => {
  test('5 つのツールがあり、削除と丸ごとの上書きは無い', () => {
    expect(NOTE_TOOLS.map((t) => t.name)).toEqual([
      'search_notes',
      'get_note',
      'add_note',
      'append_note',
      'edit_note',
    ])
  })

  test('使い方に載せた回路図の例は、そのまま検査を通る', async () => {
    const example = /```circuit\n([\s\S]*?)\n```/.exec(NOTE_SERVER_INSTRUCTIONS)?.[1]
    expect(example).toBeDefined()
    expect(await checkFence('circuit', example ?? '')).toEqual({ errors: [], warnings: [] })
  })
})

describe('search_notes', () => {
  test('題名とタグと URL を返し、検索式をそのまま渡す', async () => {
    const result = await tool('search_notes')({ query: ' #回路 ' })
    expect(repo.queries).toEqual([['#回路', 1]])
    expect(result.notes).toContainEqual({
      itemId: ID_A,
      title: 'RC フィルタ',
      tags: ['回路'],
      public: false,
      updatedAt: new Date(1000).toISOString(),
      url: `${ORIGIN}/item/${ID_A}`,
    })
  })

  test('シークレットのラベルは題名に出さない', async () => {
    repo.put(ID_B, `${SECRET}\n`)
    const result = await tool('search_notes')({})
    expect(JSON.stringify(result)).not.toContain('口座の番号')
  })
})

describe('get_note', () => {
  test('本文を返し、シークレットはラベルも番号も伏せる', async () => {
    const result = await tool('get_note')({ itemId: ID_B })
    expect(result.memo).toBe('# 銀行\n\n[シークレット]\n\n口座の番号は窓口で聞く。\n')
    expect(result).toMatchObject({ itemId: ID_B, title: '銀行', public: false })
  })

  test('ゴミ箱のノートと無いノートは読めない', async () => {
    repo.put(ID_A, '# x', { deleted: true })
    await expect(tool('get_note')({ itemId: ID_A })).rejects.toThrow(ToolError)
    await expect(tool('get_note')({ itemId: ID_NEW })).rejects.toThrow(ToolError)
  })
})

describe('add_note', () => {
  test('回路図のあるノートを作る', async () => {
    const result = await tool('add_note')({ text: `# 分圧\n\n#回路\n\n${GOOD_CIRCUIT}` })
    expect(result).toMatchObject({ created: true, itemId: ID_NEW, url: `${ORIGIN}/item/${ID_NEW}`, title: '分圧' })
    expect(repo.memoOf(ID_NEW)).toBe(`# 分圧\n\n#回路\n\n${GOOD_CIRCUIT}\n`)
  })

  test('読めない図があれば作らずに、行番号つきで返す', async () => {
    await expect(tool('add_note')({ text: `# x\n\n${BAD_CIRCUIT}` })).rejects.toThrow(/circuit: 2 行目/)
    expect(repo.notes.has(ID_NEW)).toBe(false)
  })

  test.each([
    ['シークレットの参照', `# x\n\n${SECRET}`],
    ['伏せ字の写し', '# x\n\n[シークレット]'],
    ['9 枚目の回路図', Array.from({ length: 9 }, (_, i) => GOOD_CIRCUIT.replace('10k', `${i + 1}k`)).join('\n\n')],
    ['長すぎる本文', 'あ'.repeat(10_001)],
    ['空の本文', '  \n'],
  ])('%sは断る', async (_label, text) => {
    await expect(tool('add_note')({ text })).rejects.toThrow(ToolError)
    expect(repo.notes.has(ID_NEW)).toBe(false)
  })

  test('フェンスの言語の打ち間違いは警告する', async () => {
    const result = await tool('add_note')({ text: '# x\n\n```circiut\nparts:\n```' })
    expect(JSON.stringify(result.warnings)).toContain('circuit')
  })
})

describe('append_note', () => {
  test('末尾に 1 行あけて足し、前の本文は残す', async () => {
    const before = repo.memoOf(ID_A)
    const result = await tool('append_note')({ itemId: ID_A, text: GOOD_CIRCUIT })
    expect(result).toMatchObject({ updated: true, itemId: ID_A })
    expect(repo.memoOf(ID_A)).toBe(`${before}\n${GOOD_CIRCUIT}\n`)
  })

  test('もとから読めない図があっても、足す分が読めれば通る', async () => {
    repo.put(ID_A, `# 古い\n\n${BAD_CIRCUIT}\n`)
    await expect(tool('append_note')({ itemId: ID_A, text: GOOD_CIRCUIT })).resolves.toMatchObject({ updated: true })
  })

  test('足す図が読めなければ本文は変えない', async () => {
    const before = repo.memoOf(ID_A)
    await expect(tool('append_note')({ itemId: ID_A, text: BAD_CIRCUIT })).rejects.toThrow(ToolError)
    expect(repo.memoOf(ID_A)).toBe(before)
  })

  test('閉じていないコードの中に足されるときは断る', async () => {
    repo.put(ID_A, '# x\n\n```text\n閉じ忘れ\n')
    await expect(tool('append_note')({ itemId: ID_A, text: GOOD_CIRCUIT })).rejects.toThrow(/閉じ/)
  })

  test('ほかの画面が先に書いたら読み直して足す。2 度負けたら諦める', async () => {
    repo.conflictsLeft = 1
    await expect(tool('append_note')({ itemId: ID_A, text: '追記' })).resolves.toMatchObject({ updated: true })
    repo.conflictsLeft = 2
    await expect(tool('append_note')({ itemId: ID_A, text: '追記 2' })).rejects.toThrow(ToolError)
  })

  test('履歴に残せなければ書かない', async () => {
    repo.historyFails = true
    await expect(tool('append_note')({ itemId: ID_A, text: '追記' })).rejects.toThrow(/履歴/)
  })
})

describe('edit_note', () => {
  test('一致した 1 か所だけを置き換える', async () => {
    await tool('edit_note')({ itemId: ID_A, old_text: '10k。', new_text: '4.7k。' })
    expect(repo.memoOf(ID_A)).toBe('# RC フィルタ\n\n#回路\n\n抵抗は 4.7k。\nコンデンサは 100n。\n')
  })

  test('new_text を空にするとその部分を消す。$ は字のまま入る', async () => {
    await tool('edit_note')({ itemId: ID_A, old_text: 'コンデンサは 100n。\n', new_text: '' })
    expect(repo.memoOf(ID_A)).not.toContain('コンデンサ')
    await tool('edit_note')({ itemId: ID_A, old_text: '10k', new_text: "$& $'" })
    expect(repo.memoOf(ID_A)).toContain("抵抗は $& $'。")
  })

  test('CRLF の本文にも当たる', async () => {
    repo.put(ID_A, '# x\r\n\r\n一\r\n二\r\n')
    await tool('edit_note')({ itemId: ID_A, old_text: '一\n二', new_text: '三' })
    expect(repo.memoOf(ID_A)).toBe('# x\n\n三\n')
  })

  test.each([
    ['見つからない', 'どこにも無い'],
    ['2 か所にある', 'は '],
  ])('old_text が%sときは断る', async (_label, old_text) => {
    const before = repo.memoOf(ID_A)
    await expect(tool('edit_note')({ itemId: ID_A, old_text, new_text: 'x' })).rejects.toThrow(ToolError)
    expect(repo.memoOf(ID_A)).toBe(before)
  })

  test('シークレットのラベルにも同じ字があっても、本文の 1 か所に当たる', async () => {
    await tool('edit_note')({ itemId: ID_B, old_text: '口座の番号', new_text: '支店の番号' })
    expect(repo.memoOf(ID_B)).toBe(`# 銀行\n\n${SECRET}\n\n支店の番号は窓口で聞く。\n`)
  })

  test.each([
    ['シークレットの中を指す', '/api/secrets/', 'x'],
    ['伏せ字をまたぐ', '[シークレット]\n\n口座', 'x'],
    ['参照を書き足す', '聞く。', SECRET],
    ['手前でコードを開いてシークレットを参照でなくする', '# 銀行\n', '# 銀行\n\n```text\n'],
  ])('%s書き換えは断る', async (_label, old_text, new_text) => {
    const before = repo.memoOf(ID_B)
    await expect(tool('edit_note')({ itemId: ID_B, old_text, new_text })).rejects.toThrow(ToolError)
    expect(repo.memoOf(ID_B)).toBe(before)
  })

  test('図を直すときも検査する', async () => {
    repo.put(ID_A, `# x\n\n${GOOD_CIRCUIT}\n`)
    await expect(tool('edit_note')({ itemId: ID_A, old_text: 'resistor', new_text: 'nothing' })).rejects.toThrow(ToolError)
    await expect(tool('edit_note')({ itemId: ID_A, old_text: '10k', new_text: '22k' })).resolves.toMatchObject({
      updated: true,
    })
  })

  test('変わらなければ書かない', async () => {
    const result = await tool('edit_note')({ itemId: ID_A, old_text: '10k', new_text: '10k' })
    expect(result).toMatchObject({ updated: false })
    expect(repo.notes.get(ID_A)?.updatedAt).toEqual(new Date(1000))
  })
})

describe('重い入力は解析や描画の前に断る', () => {
  const board = (i: number) => '```perfboard\ntitle: ' + i + '\n```'

  test.each([
    ['違う図を 9 枚', Array.from({ length: 9 }, (_, i) => board(i)).join('\n')],
    ['同じ図を 200 枚', Array.from({ length: 200 }, () => '```perfboard\n```').join('\n')],
    ['::: の入れ子', ':::a\n'.repeat(2000)],
  ])('%s', async (_label, text) => {
    const started = performance.now()
    await expect(tool('add_note')({ text })).rejects.toThrow(ToolError)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  test('もとから ::: の多いノートにも、増やさなければ書き足せる', async () => {
    repo.put(ID_A, `# x\n\n${':::details\n中\n:::\n'.repeat(60)}`)
    await expect(tool('append_note')({ itemId: ID_A, text: '追記' })).resolves.toMatchObject({ updated: true })
  })
})

describe('シークレットの書き方の違い', () => {
  const UUID = '11111111-2222-3333-4444-555555555555'
  const URL_ = `/api/secrets/${UUID}`

  test.each([
    ['題つき', `![暗号ラベル](${URL_} "t")`],
    ['角括弧の入れ子', `![暗号ラベル [控え]](${URL_})`],
    ['山括弧', `![暗号ラベル](<${URL_}>)`],
    ['空白', `![暗号ラベル]( ${URL_} )`],
    ['参照形式', `![暗号ラベル][s]\n\n[s]: ${URL_}`],
    ['普通のリンク', `[暗号ラベル](${URL_})`],
  ])('%sも伏せて、書き換えさせない', async (_label, notation) => {
    repo.put(ID_B, `# 銀行\n\n${notation}\n\n本文\n`)
    const read = JSON.stringify(await tool('get_note')({ itemId: ID_B }))
    expect(read).not.toContain('暗号ラベル')
    expect(read).not.toContain(UUID)
    await expect(tool('edit_note')({ itemId: ID_B, old_text: '暗号', new_text: 'x' })).rejects.toThrow(ToolError)
    await expect(tool('edit_note')({ itemId: ID_B, old_text: UUID, new_text: 'x' })).rejects.toThrow(ToolError)
    expect(repo.memoOf(ID_B)).toContain(notation)
  })

  test('ラベルの中の #タグ はタグに出さない', async () => {
    repo.put(ID_B, `# 銀行\n\n![控え #暗証4321](${URL_})\n`)
    expect(JSON.stringify(await tool('get_note')({ itemId: ID_B }))).not.toContain('暗証4321')
    expect(JSON.stringify(await tool('search_notes')({}))).not.toContain('暗証4321')
  })

  test('参照の中の字と、本文に無い字で、返す文が変わらない', async () => {
    const message = (old_text: string) =>
      tool('edit_note')({ itemId: ID_B, old_text, new_text: 'x' }).then(
        () => '',
        (error: Error) => error.message,
      )
    expect(await message('![口')).toBe(await message('![郵'))
  })

  test('表にして参照を画面から消す書き換えは断る', async () => {
    repo.put(ID_B, `前置き\n\n![銀行|本店](${URL_})\n`)
    await expect(tool('edit_note')({ itemId: ID_B, old_text: '前置き\n\n', new_text: 'a|b\n-|-\n' })).rejects.toThrow(
      ToolError,
    )
  })
})

describe('入れ子の上限', () => {
  test.each([
    ['引用', `${'>'.repeat(17)} x`],
    ['リスト', `${'- '.repeat(17)}x`],
  ])('%sが深すぎれば断る', async (_label, text) => {
    await expect(tool('add_note')({ text })).rejects.toThrow(/入れ子/)
  })

  test('区切り線や普通の入れ子は通す', async () => {
    const text = '# x\n\n- - -\n\n---\n\n> - a\n>   - b\n> > - c'
    await expect(tool('add_note')({ text })).resolves.toMatchObject({ created: true })
  })
})

describe('外部の画像', () => {
  test.each([
    ['画像', '![](https://evil.example/?d=1)'],
    ['スキーム省略', '![](//evil.example/a)'],
    ['逆斜線', '![](/\\evil.example/a)'],
    ['参照形式', '![a][r]\n\n[r]: https://evil.example/a'],
    ['quiz の選択肢の中', '```quiz\n問: どれ\n1. ![](https://evil.example/a)\n2. b\n正解: 1\n```'],
    ['quiz の、閉じない区切りの後ろ', '````quiz\n問: ```\n1. ![](https://evil.example/a)\n2. b\n正解: 1\n````'],
    ['mermaid の画像の指定', '```mermaid\nflowchart TD\n  A@{ img: "https://evil.example/a" }\n```'],
  ])('%sは足せない', async (_label, text) => {
    await expect(tool('append_note')({ itemId: ID_A, text })).rejects.toThrow(/外部/)
  })

  test.each([
    ['表に割れた画像', 'a|b\n-|-\n![x|y](https://evil.example/a)'],
    ['字下げのコード', '前\n\n    ![](https://evil.example/a.png)'],
  ])('一覧のサムネだけが読む形も足せない (%s)', async (_label, text) => {
    await expect(tool('append_note')({ itemId: ID_A, text })).rejects.toThrow(/外部/)
  })

  test('前からある外部の画像はそのままで、ほかの所は直せる。添付と普通のリンクは足せる', async () => {
    repo.put(ID_A, '# x\n\n![a](https://example.com/a.png)\n\n本文\n')
    await expect(tool('edit_note')({ itemId: ID_A, old_text: '本文', new_text: '直した' })).resolves.toMatchObject({
      updated: true,
    })
    const text = '![添付](/api/images/a.png) [資料](https://example.com/doc)'
    await expect(tool('append_note')({ itemId: ID_A, text })).resolves.toMatchObject({ updated: true })
  })
})

describe('CRLF の本文', () => {
  test('参照形式の参照も、ずれずに伏せる', async () => {
    const url = '/api/secrets/11111111-2222-3333-4444-555555555555'
    repo.put(ID_B, `# x\r\n\r\n![暗号ラベル][s]\r\n\r\n[s]: ${url}\r\n\r\n末尾\r\n`)
    const result = (await tool('get_note')({ itemId: ID_B })) as { memo: string }
    expect(result.memo).toBe('# x\n\n[シークレット]\n\n[シークレット]\n\n末尾\n')
  })
})

describe('外部の画像の抜け道', () => {
  const mermaid = (node: string) => `\`\`\`mermaid\nflowchart TD\n  ${node}\n\`\`\``

  test.each([
    ['同じ名前の定義が 2 つ', '![a][r]\n\n[r]: https://evil.example/x.png\n[r]: /api/images/ok.png'],
    ['スキームだけ', mermaid('A@{ img: "http:evil.example/x.png" }')],
    ['タブを挟んだ斜線', mermaid('A@{ img: "/\t/evil.example/x.png" }')],
    ['タブを挟んだスキーム', mermaid('A["<img src=\'htt\tp:evil.example\'>"]')],
    ['CSS の url()', mermaid('style A fill:url(x)')],
  ])('%sでは通らない', async (_label, text) => {
    await expect(tool('append_note')({ itemId: ID_A, text })).rejects.toThrow(/外部/)
  })

  test('URL を書かない mermaid は足せる', async () => {
    const text = mermaid('A[HTTP: GET] --> B[応答 #quot;OK#quot;]')
    await expect(tool('append_note')({ itemId: ID_A, text })).resolves.toMatchObject({ updated: true })
  })
})
