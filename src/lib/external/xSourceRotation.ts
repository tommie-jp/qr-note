// X の取得先を順番に使い、使えない物をしばらく外す (docs/133-外部メディア表示計画.md §13-3〜13-5)。
//
// 順番に使うのは負荷を散らすためより、どれかが壊れたらログで先に気づくため。
// 失敗した取得先は続けて失敗した回数に応じて外し、時間切れを毎回待たないようにする。
// 状態はプロセスのメモリに持つ (app のコンテナは 1 つ。再起動で全部戻る)。
//
// ログは console.warn で /logs に残る (書誌の取得と同じ経路)。

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

// 続けて失敗した回数ごとに外す時間。止まったままの取得先は 6 時間に 1 回試される
export const X_SOURCE_BACKOFF_MS: readonly number[] = [5 * MINUTE_MS, 30 * MINUTE_MS, 2 * HOUR_MS, 6 * HOUR_MS]

interface Named {
  readonly name: string
}

interface Health {
  readonly failures: number
  readonly downUntil: number
}

const HEALTHY: Health = { failures: 0, downUntil: 0 }

export interface Rotation<T extends Named> {
  // 今回試す並び。外していない物を、始まりを 1 つずつずらして返す
  order(now: number): readonly T[]
  succeeded(name: string): void
  // detail は「番号 1、10ms: 503」の形 (ログの括弧の中)
  failed(name: string, now: number, detail: string): void
}

function durationText(ms: number): string {
  return ms >= HOUR_MS ? `${ms / HOUR_MS} 時間` : `${ms / MINUTE_MS} 分`
}

export function createRotation<T extends Named>(
  sources: readonly T[],
  // 呼ぶ時点の console.warn を引く。作った時点の物を握ると、後から /logs の
  // 包み (logging/buffer.ts) が入っても素の console に書かれ、/logs に載らない
  log: (message: string) => void = (message) => console.warn(message),
): Rotation<T> {
  const health = new Map<string, Health>()
  let cursor = 0
  const healthOf = (name: string): Health => health.get(name) ?? HEALTHY

  return {
    order(now) {
      const start = cursor % sources.length
      cursor = start + 1
      const turned = [...sources.slice(start), ...sources.slice(0, start)]
      const up = turned.filter((s) => healthOf(s.name).downUntil <= now)
      if (up.length > 0) {
        return up
      }
      // 全部が外れている。何も試さずに諦めず、いちばん早く戻る 1 つを試す
      const soonest = [...sources].sort((a, b) => healthOf(a.name).downUntil - healthOf(b.name).downUntil)
      return soonest.slice(0, 1)
    },
    succeeded(name) {
      if (healthOf(name).failures > 0) {
        log(`X の取得先 ${name} が戻りました`)
      }
      health.set(name, HEALTHY)
    },
    failed(name, now, detail) {
      // 外し中なら数えない。同時に飛んでいた照会の失敗が重なり、一度の不調で
      // 外す時間が何時間にも延びるのを防ぐ (ログも 1 回の不調につき 1 行)
      if (healthOf(name).downUntil > now) {
        return
      }
      const failures = healthOf(name).failures + 1
      const backoff = X_SOURCE_BACKOFF_MS[Math.min(failures, X_SOURCE_BACKOFF_MS.length) - 1]
      health.set(name, { failures, downUntil: now + backoff })
      log(`X の取得先 ${name} が使えませんでした (${detail}) → ${durationText(backoff)}外します`)
    },
  }
}

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return '時間切れ'
  }
  return error instanceof Error ? error.message : String(error)
}

interface TryOptions {
  readonly now: () => number
  readonly signal?: AbortSignal
}

// candidates を順に試し、最初に結果を返した物の結果を返す。
// - 失敗 (投げた) は外して次へ。全部が失敗なら投げる
// - 「無い」(null) も次に聞く。壊れた取得先がどの投稿にも「無い」と答える形を、
//   消えた投稿と取り違えないため。「無い」は成功とも失敗とも数えず、**後の取得先で
//   取れたら、「無い」と答えた物を失敗として外す** (ログに残る)。
//   1 つでも「無い」と答え、どれも結果を返さなければ null
// - 打ち切られたら次を叩かず、失敗とも数えない
export async function tryInTurn<T extends Named, R>(
  rotation: Rotation<T>,
  candidates: readonly T[],
  id: string,
  run: (source: T) => Promise<R | null>,
  { now, signal }: TryOptions,
): Promise<R | null> {
  const saidMissing: T[] = []
  for (const source of candidates) {
    signal?.throwIfAborted()
    const started = now()
    try {
      const result = await run(source)
      if (result === null) {
        saidMissing.push(source)
        continue
      }
      rotation.succeeded(source.name)
      for (const wrong of saidMissing) {
        rotation.failed(wrong.name, now(), `番号 ${id}: 投稿が無いと答えた (${source.name} では取れた)`)
      }
      return result
    } catch (error) {
      if (signal?.aborted) {
        throw error
      }
      rotation.failed(source.name, now(), `番号 ${id}、${now() - started}ms: ${reasonOf(error)}`)
    }
  }
  if (saidMissing.length === 0) {
    throw new Error('X のどの取得先からも取得できませんでした')
  }
  return null
}
