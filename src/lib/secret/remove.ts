// 開いた内容を削除する (docs/141)。ブラウザ専用。
//
// 消すのはサーバ (本文の参照と暗号文)。ここがするのは、サーバに読めないこと —
// 消す物がほかの内容の中で使われていないかの確かめ — と、端末の控えの片付け
import { noteWritten } from '@/lib/client/invalidate'
import { forgetCachedUrl } from '../offline/cacheNames'
import { deleteSecret } from './api'
import { secretContext, SecretLockedError } from './content'
import { openSecret } from './envelope'
import { SECRET_TEXT_MIME } from './payload'
import { chunkSecretFetch } from './search'
import { fetchAllSecretTexts, fetchSecretTextBlobs } from './searchApi'
import { allSecretNames, secretUrl } from './secrets'
import { unlockedKey } from './session'

const UNSURE_MESSAGE = 'ほかの内容で使われていないか確かめられませんでした。削除していません'

async function namesIn(key: CryptoKey, name: string, data: Uint8Array): Promise<string[]> {
  try {
    const plain = await openSecret(key, data, secretContext(name, SECRET_TEXT_MIME))
    return allSecretNames(new TextDecoder().decode(plain))
  } catch (cause) {
    console.error(`削除の前に復号化できませんでした (${name})`, cause)
    throw new Error(UNSURE_MESSAGE)
  }
}

// ほかの内容の中で使っている名前。「コピー」で別の所へ貼ると、同じ添付を 2 つが指す。
// **確かめきれなければ投げる** (消してからでは戻せない)
async function usedByOthers(name: string): Promise<Set<string>> {
  const key = unlockedKey()
  if (key === null) {
    throw new SecretLockedError()
  }
  const others = (await fetchAllSecretTexts()).filter((text) => text.name !== name)
  const bytes = new Map(others.map((text) => [text.name, text.bytes]))
  const used = new Set<string>()
  for (const chunk of chunkSecretFetch([...bytes.keys()], (n) => bytes.get(n) ?? 0)) {
    const blobs = await fetchSecretTextBlobs(chunk)
    if (blobs.size !== chunk.length) {
      throw new Error(UNSURE_MESSAGE)
    }
    for (const [other, data] of blobs) {
      ;(await namesIn(key, other, data)).forEach((n) => used.add(n))
    }
  }
  return used
}

// nested は開いた内容の中で参照している名前。kept は、本体の暗号文が残ったか
export async function removeSecretContent(
  itemId: string,
  name: string,
  nested: readonly string[],
): Promise<{ kept: boolean }> {
  const used = await usedByOthers(name)
  // 本体がほかの内容の中で使われていれば、参照だけを抜く (添付も本体の一部のまま)
  const keep = used.has(name)
  const owned = keep ? [] : nested.filter((n) => !used.has(n))
  const { item, deleted, kept } = await deleteSecret(name, { itemId, nested: owned, keep })
  // 端末に残った暗号文も捨てる (圏外で開けないようにする)
  await Promise.all(deleted.map((n) => forgetCachedUrl(secretUrl(n))))
  noteWritten(itemId, item)
  return { kept }
}
