import { describe, expect, test } from 'vitest'
import { circuitHash, assertSafeCircuitSvg } from './hash'
import { CircuitRenderError } from './renderError'

const SIMPLE = `parts:
  R1: resistor 1,1 3,1 10k`

const DIVIDER = `parts:
  R1: resistor 1,1 1,3 10k
  R2: resistor 1,3 1,5 10k`

const VERSION = 'v1'

describe('circuitHash', () => {
  test('is stable for the same source', () => {
    expect(circuitHash(SIMPLE, VERSION)).toBe(circuitHash(SIMPLE, VERSION))
  })

  test('differs for different sources', () => {
    expect(circuitHash(SIMPLE, VERSION)).not.toBe(circuitHash(DIVIDER, VERSION))
  })

  test('is a hex digest usable as a primary key', () => {
    expect(circuitHash(SIMPLE, VERSION)).toMatch(/^[0-9a-f]{64}$/)
  })

  // 同じ図が閲覧 (DB の本文 = CRLF のことがある) と編集のライブプレビュー
  // (CodeMirror が LF に揃える) で別々に届く。出る絵は同じなのに
  // 鍵が分かれると、同じ図を二重に描く
  test('ignores the line ending so one figure keeps one key', () => {
    expect(circuitHash(SIMPLE.replace(/\n/g, '\r\n'), VERSION)).toBe(circuitHash(SIMPLE, VERSION))
    expect(circuitHash(SIMPLE.replace(/\n/g, '\r'), VERSION)).toBe(circuitHash(SIMPLE, VERSION))
  })

  // Wikimedia の Math 拡張はレンダラ版をキーに含めておらず、
  // レンダラ更新時にキャッシュが無効化されない。同じ轍を踏まない
  test('changes when the renderer version changes', () => {
    expect(circuitHash(SIMPLE, 'v1')).not.toBe(circuitHash(SIMPLE, 'v2'))
  })
})

describe('assertSafeCircuitSvg', () => {
  test('passes the drawing itself through unchanged', () => {
    const svg =
      '<svg viewBox="0 0 1 1"><g stroke="#000"><path d="M0 0"/></g><text x="1">R</text></svg>'
    expect(assertSafeCircuitSvg(svg)).toBe(svg)
  })

  // 以下はいずれも、旧「危険なものを消す」実装が実際に取り逃がしていたもの
  test('rejects script elements', () => {
    expect(() => assertSafeCircuitSvg('<svg><script>alert(1)</script></svg>')).toThrow(
      CircuitRenderError,
    )
  })

  test('rejects a self-closing script tag', () => {
    expect(() => assertSafeCircuitSvg('<svg><script xlink:href="data:,alert(1)"/></svg>')).toThrow(
      CircuitRenderError,
    )
  })

  test('rejects SMIL animation that assigns an event handler', () => {
    expect(() =>
      assertSafeCircuitSvg('<svg><set attributeName="onload" to="alert(1)"/></svg>'),
    ).toThrow(CircuitRenderError)
  })

  test('rejects javascript: links', () => {
    expect(() => assertSafeCircuitSvg('<svg><a href="javascript:alert(1)"/></svg>')).toThrow(
      CircuitRenderError,
    )
  })

  test('rejects event handler attributes', () => {
    expect(() => assertSafeCircuitSvg('<svg onload="alert(1)"><path/></svg>')).toThrow(
      CircuitRenderError,
    )
    expect(() => assertSafeCircuitSvg('<svg><path onclick=alert(2) /></svg>')).toThrow(
      CircuitRenderError,
    )
  })

  test('rejects foreignObject (任意の HTML を持ち込める)', () => {
    expect(() =>
      assertSafeCircuitSvg('<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>'),
    ).toThrow(CircuitRenderError)
  })

  test('rejects references to the outside world', () => {
    expect(() => assertSafeCircuitSvg('<svg><use href="https://evil.example/x"/></svg>')).toThrow(
      CircuitRenderError,
    )
    expect(() =>
      assertSafeCircuitSvg('<svg><style>@import url(https://evil.example/x.css);</style></svg>'),
    ).toThrow(CircuitRenderError)
  })
  // url() を使わない書き方でも外を読みに行ける (docs/124 §1 のレビュー)
  test.each([
    ['引用符だけの @import', '<svg><style>@import "https://evil.example/x.css";</style></svg>'],
    ['自分の口の CSS を url() で', '<svg><style>@import url(/other.css);</style></svg>'],
  ])('%s は断る', (_label, svg) => {
    expect(() => assertSafeCircuitSvg(svg)).toThrow()
  })


  test('allows internal references (glyph の再利用)', () => {
    const svg = '<svg><defs><path id="g1" d="M0 0"/></defs><use href="#g1"/></svg>'
    expect(assertSafeCircuitSvg(svg)).toBe(svg)
  })
})
