import { describe, expect, test } from 'vitest'
import { permissionsOf } from './permissions'

describe('permissionsOf', () => {
  test('予定だけなら、ほかのノートには触れないと出す', () => {
    const { target, lines } = permissionsOf('calendar')
    expect(target).toBe('予定')
    expect(lines).toContain('予定でないノートには触れません')
  })

  test('ノートも渡すなら、すべてのノートを読み書きすると出す', () => {
    const { target, lines } = permissionsOf('calendar notes')
    expect(target).toBe('予定とノート')
    expect(lines.join('\n')).toContain('すべてのノート')
    expect(lines).not.toContain('予定でないノートには触れません')
  })

  test('ノートだけ', () => {
    expect(permissionsOf('notes').target).toBe('ノート')
  })
})
