// 描いた回路図の SVG を保存する前に軽くする (docs/124 §2)。
//
// 座標を小数 2 桁に丸める。0.01 の差は画面では見えない。
//
// **形は変えない。** 後から正規表現で SVG を読む処理がある (刻印は <svg> の
// data-circuit-fence)。属性をグループへ寄せる・要素をまとめる類の書き換えは
// 止め、数の丸めと空白の詰めだけに絞る。
//
// 軽くできなかった (例外・安全検査に落ちた) ときは元の SVG を返す。図は
// キャッシュ (派生データ) で、軽くできないことで図が出なくなるほうが困る
import 'server-only'
import { optimize, type Config } from 'svgo'
import { assertSafeCircuitSvg } from './hash'

export const SVG_FLOAT_PRECISION = 2

const CONFIG: Config = {
  multipass: true,
  floatPrecision: SVG_FLOAT_PRECISION,
  plugins: [
    {
      name: 'preset-default',
      params: {
        // 一覧のサムネは viewBox で枠に合わせる (globals.css の .circuit-thumb)。
        // svgo 4 から removeViewBox は preset-default に入っていないので、
        // 何もしなくても残る (ここで false を書くと「組に無い」と毎回警告が出る)
        overrides: {
          cleanupIds: false,
          // <text> の font-family など、属性は書かれた要素に残す
          moveElemsAttrsToGroup: false,
          moveGroupAttrsToElems: false,
          collapseGroups: false,
          mergePaths: false,
          // <style> と style 属性を触らない
          minifyStyles: false,
          inlineStyles: false,
        },
      },
    },
  ],
}

export function optimizeCircuitSvg(svg: string): string {
  try {
    const optimized = optimize(svg, CONFIG).data
    // 刻印を落としていたら使わない (形が変わった印)
    if (svg.includes('data-circuit-fence') && !optimized.includes('data-circuit-fence')) {
      return svg
    }
    return assertSafeCircuitSvg(optimized)
  } catch (error) {
    console.warn('回路図の SVG を軽くできませんでした (元のまま控える)', error)
    return svg
  }
}

// まだ軽くしていない SVG か。小数 3 桁の数が残っている (軽くした後は 2 桁以下)。
// 図の中の文字 (素子の値「1.234」など) に当たって軽くした後も
// 当たることはあるが、もう一度軽くしても同じ物になるだけ (冪等)
export const UNOPTIMIZED_SVG_PATTERN = '[0-9]\\.[0-9]{3}'
