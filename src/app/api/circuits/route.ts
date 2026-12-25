import type { NextResponse } from 'next/server'
import { renderCircuitYaml } from '@/lib/circuit/yaml'
import { isCircuitLang } from '@/lib/markdown/fenceLanguages'
import { guardRequest } from '@/lib/route/guard'
import { readJsonObject } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import { MAX_TEXT_LENGTH } from '@/lib/validation'

// 受け付けるソースの長さ。本文を経由しない直接の呼び出しを断つための門で、
// **本文そのものの上限に合わせる** — 1 つのフェンスが本文より長くなることは
// ないので、これ以上絞ると本文に書ける図を描けなくする側の門になる
// (別の数を置くと、本文上限を上げたときに黙ってそちら側へ倒れる)
const MAX_CIRCUIT_SOURCE_CHARS = MAX_TEXT_LENGTH

// 回路フェンスを SVG にする口 (docs/70-編集ライブプレビュー計画.md §7)。
//
// **編集画面のライブプレビューのためだけにある。** 閲覧 (MarkdownView) は
// ページを描くサーバが planCircuits で先に始めて props で渡すので、この口を
// 通らない。編集画面はクライアントで、その結果を持っていないため要る。
//
// 描画そのものは renderCircuitYaml に任せる — DB キャッシュ (circuit_svgs)・
// 出力の検査 (assertSafeCircuitSvg)・大きさの上限はすべて向こうが持っており、
// **閲覧とまったく同じ 1 本を通る**。ここが別経路で描くと、編集画面でだけ
// 通る図・通らない図が出てしまう。
//
// デモは断らない。回路図は本文の一部で、デモでも閲覧では描かれている
// (閉じると編集画面だけ図が出ない、という食い違いになる)。

export async function POST(request: Request): Promise<NextResponse> {
  const guard = await guardRequest(request, { demo: 'allow' })
  if (!guard.ok) {
    return guard.response
  }

  const body = await readJsonObject(request)
  const source = body?.source
  if (typeof source !== 'string' || source.trim() === '') {
    return apiFail('回路図のソースがありません', 400)
  }
  // 長さで断る。描画はこのプロセスの中で走るので、際限なく長い入力を
  // 受けると 1 要求で手を塞がれてしまう。本文側と同じ上限に合わせる
  if (source.length > MAX_CIRCUIT_SOURCE_CHARS) {
    return apiFail('回路図のソースが長すぎます', 413)
  }

  if (!isCircuitLang(body?.lang)) {
    return apiFail('知らないフェンス言語です', 400)
  }

  // 投げない造り (読めない行も描けなかった理由も結果に畳んで返す)。書き間違いは
  // **普通のこと**なので 200 で返す — 編集中は毎打鍵のように失敗するため、
  // そのたびに 5xx を出すと本物の不具合が埋もれる
  return apiOk({ ...(await renderCircuitYaml(source.trim())) })
}
