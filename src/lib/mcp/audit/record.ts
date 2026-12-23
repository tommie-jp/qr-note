// 口 (route) から呼ぶ、記録の組み立て (docs/142 §2)
import 'server-only'
import { findClient, type AccessTokenOwner } from '../../oauth/store'
import { readMcpReadOnly, setMcpReadOnly, writeCountSince } from '../control/state'
import type { ToolGateDeps } from '../control/toolGate'
import {
  countRecentWrites,
  finishMcpEvent,
  insertMcpEvent,
  logMcpEvent,
  mergeMcpEvent,
  type NewMcpEvent,
} from './eventStore'

// 記録に載せる接続の名前 (登録のときの自己申告)。引けなくても処理は止めない
export async function clientNameOf(clientId: string): Promise<string | null> {
  try {
    return (await findClient(clientId))?.clientName ?? null
  } catch (error) {
    console.error('MCP の接続の名前を引けませんでした', error)
    return null
  }
}

export interface AuditSession {
  readonly gate: ToolGateDeps
  // Claude が接続し直した (initialize)
  readonly connected: () => Promise<void>
}

// 1 回の要求ぶん。持ち主 (接続) と送信元を結んで、ツールの門に渡す
export function auditSession(owner: AccessTokenOwner, ip: string): AuditSession {
  let name: Promise<string | null> | null = null
  const eventOf = async (event: Omit<NewMcpEvent, 'userName'>): Promise<NewMcpEvent> => {
    name ??= clientNameOf(owner.clientId)
    return { ...event, userName: owner.userName, grantId: owner.grantId, clientName: await name, ip }
  }
  const gate: ToolGateDeps = {
    readOnly: () => readMcpReadOnly(owner.userName),
    begin: async (call) => insertMcpEvent(await eventOf({ kind: 'call', ...call })),
    finish: finishMcpEvent,
    record: async (call) => logMcpEvent(await eventOf({ kind: 'call', ...call })),
    refused: async (call) => mergeMcpEvent(await eventOf({ kind: 'call', ...call })),
    recentWrites: async () => countRecentWrites(owner.userName, await writeCountSince(owner.userName)),
    tripWriteLimit: async () => {
      await setMcpReadOnly(owner.userName, 'limit')
      await logMcpEvent(await eventOf({ kind: 'write_limit', ok: false }))
    },
  }
  return { gate, connected: async () => logMcpEvent(await eventOf({ kind: 'connect' })) }
}
