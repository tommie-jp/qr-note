import { afterEach, expect, test } from 'vitest'
import { hasUnsavedChanges, registerUnsavedCheck } from './unsavedChanges'

const unregisters: (() => void)[] = []

function register(check: () => boolean): () => void {
  const unregister = registerUnsavedCheck(check)
  unregisters.push(unregister)
  return unregister
}

afterEach(() => {
  for (const unregister of unregisters.splice(0)) {
    unregister()
  }
})

test('何も登録されていなければ未保存なし', () => {
  expect(hasUnsavedChanges()).toBe(false)
})

test('登録された判定のどれかが true なら未保存あり', () => {
  // Arrange
  register(() => false)
  register(() => true)

  // Act / Assert
  expect(hasUnsavedChanges()).toBe(true)
})

test('登録を外した判定はもう尋ねない', () => {
  // Arrange
  const unregister = register(() => true)

  // Act
  unregister()

  // Assert
  expect(hasUnsavedChanges()).toBe(false)
})

test('判定は尋ねるたびに呼び直す (登録時の答えを覚えない)', () => {
  // Arrange
  let dirty = false
  register(() => dirty)

  // Act
  dirty = true

  // Assert
  expect(hasUnsavedChanges()).toBe(true)
})
