// MCP の URL の鍵の読み書き (作り方は urlKey.ts。docs/138-MCP対応計画.md §2-1)
import 'server-only'
import { prisma } from '../db'
import { findUserSettingOwner, readUserSetting, writeUserSetting } from '../prefs/userSettingStore'
import { mcpResourceUrl } from './config'
import { MCP_KEY_PATTERN } from './paths'
import { MCP_URL_KEY_SETTING, newMcpUrlKey } from './urlKey'

// 鍵を作り直す。前の URL はこの時点で使えなくなる
export async function rotateMcpUrlKey(userName: string): Promise<string> {
  const key = newMcpUrlKey()
  await writeUserSetting(userName, MCP_URL_KEY_SETTING, key)
  return key
}

// 利用者の鍵。無ければ作る。同時に作っても 1 つになるよう、無いときだけ足してから
// 読み直す
export async function mcpUrlKeyOf(userName: string): Promise<string> {
  const current = await readUserSetting(userName, MCP_URL_KEY_SETTING)
  if (current !== null) {
    return MCP_KEY_PATTERN.test(current) ? current : rotateMcpUrlKey(userName)
  }
  await prisma.userSetting.createMany({
    data: [{ userName, key: MCP_URL_KEY_SETTING, value: newMcpUrlKey() }],
    skipDuplicates: true,
  })
  const created = await readUserSetting(userName, MCP_URL_KEY_SETTING)
  if (created === null) {
    throw new Error('MCP の URL の鍵を作れませんでした')
  }
  return created
}

// その利用者が Claude に登録する URL (メタデータの resource と同じ物)
export async function mcpResourceUrlOf(userName: string): Promise<string> {
  return mcpResourceUrl(await mcpUrlKeyOf(userName))
}

// 届いた鍵の持ち主。今の鍵でなければ null。形の違う物は DB を引かずに断る
export async function mcpUrlKeyOwner(key: string): Promise<string | null> {
  return MCP_KEY_PATTERN.test(key) ? findUserSettingOwner(MCP_URL_KEY_SETTING, key) : null
}
