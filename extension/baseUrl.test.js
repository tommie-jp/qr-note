import { expect, test } from 'vitest'
import { normalizeBaseUrl } from './baseUrl.js'

test('https の URL は origin だけにする (パス・クエリ・末尾の / を落とす)', () => {
  expect(normalizeBaseUrl(' https://qr.example.com/item/1?x=1 ')).toBe('https://qr.example.com')
  expect(normalizeBaseUrl('https://qr.example.com:8443/')).toBe('https://qr.example.com:8443')
})

test('http は localhost だけ (manifest の host_permissions と揃える)', () => {
  expect(normalizeBaseUrl('http://localhost:3000/')).toBe('http://localhost:3000')
  expect(normalizeBaseUrl('http://qr.example.com')).toBeNull()
  expect(normalizeBaseUrl('http://127.0.0.1:3000')).toBeNull()
})

test('URL でなければ・他の方式なら null', () => {
  for (const raw of ['', 'qr.example.com', 'javascript:alert(1)', 'ftp://a.example', undefined]) {
    expect(normalizeBaseUrl(raw), String(raw)).toBeNull()
  }
})

test('資格情報を含む URL は null', () => {
  expect(normalizeBaseUrl('https://u:p@qr.example.com')).toBeNull()
})
