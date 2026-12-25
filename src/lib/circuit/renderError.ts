// 回路図の描画エラー (docs/93-リファクタリング計画.md §2-2)。
//
// SVG の検査 (markdown/safeSvg.ts) が投げる。検査はブラウザでも動くので、
// サーバ専用のモジュールに属さないここに置く

export class CircuitRenderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CircuitRenderError'
  }
}
