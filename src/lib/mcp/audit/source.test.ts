import { describe, expect, test } from 'vitest'
import { requestIp, sourceLabel } from './source'

describe('送信元', () => {
  test('nginx が付ける X-Real-IP を読む。形の違う値は捨てる', () => {
    expect(requestIp(new Headers({ 'x-real-ip': '160.79.104.10' }))).toBe('160.79.104.10')
    expect(requestIp(new Headers({ 'x-real-ip': '<script>' }))).toBe('')
    expect(requestIp(new Headers({ 'x-forwarded-for': '1.2.3.4' }))).toBe('')
  })

  test.each([
    ['160.79.104.10', 'Claude のサーバ (Anthropic)'],
    ['153.61.223.255', 'Claude のサーバ (Anthropic)'],
    ['::ffff:160.79.111.1', 'Claude のサーバ (Anthropic)'],
    ['100.101.102.103', 'Tailscale (自分の端末)'],
    ['127.0.0.1', 'サーバ自身'],
    ['192.168.1.5', 'LAN'],
    ['8.8.8.8', 'インターネット'],
    ['160.79.112.1', 'インターネット'],
    ['', '不明'],
  ])('%s は %s', (ip, label) => {
    expect(sourceLabel(ip)).toBe(label)
  })
})
