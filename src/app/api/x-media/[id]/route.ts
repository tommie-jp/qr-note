import type { NextResponse } from 'next/server'
import { cachedLookupXPost } from '@/lib/external/xPost'
import { isXPostId } from '@/lib/external/xPostUrl'
import { externalLookup, type ExternalLookupSpec } from '@/lib/route/lookup'

// X の投稿の画像・動画の実体の URL を返す (docs/133-外部メディア表示計画.md §9)。
//
// 本文の `![](https://x.com/…/status/<番号>)` を閲覧が描くときに、端末から引かれる。
// 投稿の URL は HTML のページなので、そのままでは <video> に入れられない。
//
// 門番 (ログイン + クロスサイト) は externalLookup が通す。この口は X の窓口を
// 叩く踏み台でもあるので、第三者のページから動かされないようにする
// (api/books/[isbn] と同じ考え方)。未ログインの公開ビューでは 401 になり、
// 閲覧は投稿へのリンクに戻る。
//
// 見つからない (data: null) はエラーではない。消えた投稿・画像も動画も無い投稿。
const X_MEDIA_LOOKUP: ExternalLookupSpec<'id'> = {
  param: 'id',
  // URL に載せるのは検算した数字だけ (引き先のホストは固定)
  isValidCode: isXPostId,
  invalidCodeMessage: 'X の投稿の番号ではありません',
  lookup: (id) => cachedLookupXPost(id),
  failureMessage: 'X の投稿の取得に失敗しました',
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  return externalLookup(request, params, X_MEDIA_LOOKUP)
}
