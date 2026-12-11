// 設定画面に入れた QR-Note の URL を読む (docs/137 §3-1)。
//
// 送れる先は manifest.json の host_permissions が決める。権限の無い先へは fetch が
// 「Failed to fetch」で落ちるだけで理由が分からないので、保存の時点で断る
// (https はどこでも、http は手元の確認用の localhost だけ)。
// 127.0.0.1 は QR-Note 自身が localhost へ送り直すので受けない

export function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string') {
    return null
  }
  let url
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.username !== '' || url.password !== '') {
    return null
  }
  const allowed =
    url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost')
  return allowed ? url.origin : null
}
