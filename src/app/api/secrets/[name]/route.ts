import { NextResponse } from 'next/server'
import { toItemDto } from '@/lib/api/itemDto'
import { runCommand } from '@/lib/api/runCommand'
import { deleteNoteSecret } from '@/lib/commands/noteCommands'
import { byteHeaders, bytesResponse } from '@/lib/route/bytes'
import { parseJsonBody } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import { SECRET_MIME_HEADER } from '@/lib/secret/payload'
import { guardSecretRequest, readSecretBody } from '@/lib/secret/route'
import { findSecret, saveSecret } from '@/lib/secret/store'
import { isValidSecretName } from '@/lib/secret/secrets'
import { isValidItemId } from '@/lib/validation'

interface RouteContext {
  params: Promise<{ name: string }>
}

// 暗号文とはいえ**キャッシュに残さない** (docs/51-部分暗号化計画.md §10)。
// 画像の immutable キャッシュとは逆の選択で、これによって同名上書き
// (断片の編集) の結果が古い暗号文に化けることもない。
const NO_STORE = 'no-store'

// 断片の配信。**ログイン必須** — 公開ノート (publicAt) に参照が書かれていても、
// 未ログインの閲覧者には暗号文すら配らない (docs/51 §10)。
//
// auth/publicPaths.ts の isSelfGuardedPath に /api/secrets/ を載せていないので
// proxy.ts が先に 401 で止めるが、そこを唯一の砦にはしない (route/guard.ts の作法)。
export async function GET(
  request: Request,
  { params }: RouteContext,
): Promise<NextResponse> {
  const guard = await guardSecretRequest(request)
  if (!guard.ok) {
    return guard.response
  }

  const { name } = await params
  if (!isValidSecretName(name)) {
    return apiFail('不正なシークレット名です', 400)
  }

  const secret = await findSecret(name)
  if (secret === null) {
    return apiFail('シークレットが見つかりません', 404)
  }

  return bytesResponse(
    secret.data,
    byteHeaders({
      // 中身は暗号文であって画像でも markdown でもない。復号後の種別は
      // 別ヘッダで伝え、ブラウザにはただのバイト列として渡す
      contentType: 'application/octet-stream',
      extra: { [SECRET_MIME_HEADER]: secret.mime },
      cacheControl: NO_STORE,
    }),
  )
}

// 断片の保存 (新規も編集も同じ口)。
//
// **名前はクライアントが決める**。エンベロープの AAD が名前に縛られている以上、
// 封をする時点で名前が要るため (secret/store.ts の saveSecret に経緯)。
// 受け付けるのは UUID の書式だけなので、トラバーサルの余地は無い。
export async function PUT(
  request: Request,
  { params }: RouteContext,
): Promise<NextResponse> {
  const guard = await guardSecretRequest(request)
  if (!guard.ok) {
    return guard.response
  }

  const { name } = await params
  if (!isValidSecretName(name)) {
    return apiFail('不正なシークレット名です', 400)
  }

  const body = await readSecretBody(request)
  if (body instanceof NextResponse) {
    return body
  }

  await saveSecret(name, body.mime, body.bytes)

  return apiOk({ name })
}

// 中の添付の名前の上限。表示する数 (nestedMedia.ts の 20) より多めに取る
const MAX_NESTED_NAMES = 100

function deletionOf(body: Readonly<Record<string, unknown>>) {
  const { itemId, nested = [], keep = false } = body
  if (typeof itemId !== 'string' || !isValidItemId(itemId) || typeof keep !== 'boolean') {
    return null
  }
  if (!Array.isArray(nested) || nested.length > MAX_NESTED_NAMES) {
    return null
  }
  if (!nested.every((n): n is string => typeof n === 'string' && isValidSecretName(n))) {
    return null
  }
  return { itemId, nested, keep }
}

// 内容の削除 (docs/141)。ノートの参照の行を抜き、どのノートも参照しなくなった
// 暗号文を消す。参照が残る暗号文は消さない (kept)
export async function DELETE(
  request: Request,
  { params }: RouteContext,
): Promise<NextResponse> {
  const guard = await guardSecretRequest(request)
  if (!guard.ok) {
    return guard.response
  }

  const { name } = await params
  if (!isValidSecretName(name)) {
    return apiFail('不正なシークレット名です', 400)
  }

  const body = await parseJsonBody(request, deletionOf)
  if (!body.ok) {
    return body.response
  }

  const { itemId, ...deletion } = body.value
  return runCommand('暗号化した内容の削除', async () => {
    const { item, deleted, kept } = await deleteNoteSecret(itemId, name, deletion)
    return apiOk({ item: toItemDto(item), deleted, kept })
  })
}
