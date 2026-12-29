import { describe, expect, test } from 'vitest'
import {
  applyEvent,
  copiedEventMemo,
  eventTitleOf,
  moveEventDate,
  newEventMemo,
  requiredTags,
  setEventCancelled,
  setEventDone,
  setEventOrder,
  setEventPriority,
  setEventTime,
  setEventTitle,
} from './eventMemo'

const timed = { title: '歯医者', date: '2026-11-05', start: '10:00', end: '11:00' }
const allDay = { title: '歯医者', date: '2026-11-05', start: null, end: null }

describe('newEventMemo', () => {
  test('検索式のタグを付ける', () => {
    expect(newEventMemo(timed, '#予定 #仕事')).toBe(
      '# 歯医者\n\n#予定 #仕事\ndate=2026-11-05 start=10:00 end=11:00\n',
    )
  })

  test('検索式に #予定 が無くても #予定 を足す (カレンダーが引く式のタグ。docs/132)', () => {
    expect(newEventMemo(timed, '#仕事')).toBe(
      '# 歯医者\n\n#予定 #仕事\ndate=2026-11-05 start=10:00 end=11:00\n',
    )
  })

  test('#予定 を否定した式では、式のタグだけ (無ければ #予定)', () => {
    expect(newEventMemo(allDay, '!#予定 #記念日')).toBe('# 歯医者\n\n#記念日\ndate=2026-11-05\n')
    expect(newEventMemo(allDay, '!#予定')).toBe('# 歯医者\n\n#予定\ndate=2026-11-05\n')
  })

  test('タグの無い検索式なら #予定', () => {
    expect(newEventMemo(allDay, '')).toBe('# 歯医者\n\n#予定\ndate=2026-11-05\n')
  })

  test('題名の改行は空白に畳む', () => {
    expect(newEventMemo({ ...allDay, title: ' 歯\n医者 ' }, '')).toMatch(/^# 歯 医者\n/)
  })
})

describe('requiredTags', () => {
  test('AND の肯定のタグだけ', () => {
    expect(requiredTags('#予定 #仕事 会議')).toEqual(['予定', '仕事'])
    expect(requiredTags('#予定 OR #仕事')).toEqual([])
    expect(requiredTags('#予定 -#仕事')).toEqual(['予定'])
  })
})

describe('applyEvent', () => {
  test('題名と時刻のトークンだけ差し替え、他は残す', () => {
    const memo = '# 歯科\n\n#予定 #通院\ndate=2026-11-04 start=09:00 room=3\n\n受付で保険証\n![](a.jpg)\n'
    expect(applyEvent(memo, timed)).toBe(
      '# 歯医者\n\n#予定 #通院\ndate=2026-11-05 start=10:00 end=11:00 room=3\n\n受付で保険証\n![](a.jpg)\n',
    )
  })

  test('終日にすると start と end を抜く', () => {
    expect(applyEvent('# 歯医者\ndate=2026-11-05 start=10:00 end=11:00\n', allDay)).toBe(
      '# 歯医者\ndate=2026-11-05\n',
    )
  })

  test('until は触らない', () => {
    expect(applyEvent('# 旅行\ndate=2026-11-05 until=2026-11-07\n', { ...allDay, title: '旅行' })).toBe(
      '# 旅行\ndate=2026-11-05 until=2026-11-07\n',
    )
  })

  test('見出しが無ければ先頭に挿す', () => {
    expect(applyEvent('歯医者のメモ\ndate=2026-11-05\n', allDay)).toBe('# 歯医者\n\n歯医者のメモ\ndate=2026-11-05\n')
  })

  test('date= の行が無ければ末尾に足す', () => {
    expect(applyEvent('# 歯医者\n\n本文\n\n', timed)).toBe(
      '# 歯医者\n\n本文\ndate=2026-11-05 start=10:00 end=11:00\n',
    )
  })

  test('他のプロパティ行は触らず、date= の行を探す', () => {
    expect(applyEvent('# 歯医者\nhFE=208\ndate=2026-11-01\n', allDay)).toBe('# 歯医者\nhFE=208\ndate=2026-11-05\n')
  })

  test('コードフェンスの中の date= は触らない', () => {
    const memo = '# 歯医者\n```\ndate=2000-01-01\n```\n'
    expect(applyEvent(memo, allDay)).toBe('# 歯医者\n```\ndate=2000-01-01\n```\ndate=2026-11-05\n')
  })

  test('CRLF の本文は CRLF のまま', () => {
    expect(applyEvent('# a\r\ndate=2026-11-01\r\n', allDay)).toBe('# 歯医者\r\ndate=2026-11-05\r\n')
  })

  test('#タグ の行は見出しと見なさない', () => {
    expect(applyEvent('#予定\ndate=2026-11-01\n', allDay)).toBe('# 歯医者\n\n#予定\ndate=2026-11-05\n')
  })
})

describe('eventTitleOf', () => {
  test('先頭の見出しを読む', () => {
    expect(eventTitleOf('\n# 歯医者 \n本文')).toBe('歯医者')
    expect(eventTitleOf('#予定\n')).toBe('')
    expect(eventTitleOf('')).toBe('')
  })
})

describe('setEventDone', () => {
  test('予定の行の末尾に done= を足す。他の行・トークンは触らない', () => {
    const memo = '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 place=駅前\n\n本文\n'
    expect(setEventDone(memo, '2026-11-08')).toBe(
      '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 place=駅前 done=2026-11-08\n\n本文\n',
    )
  })

  test('済みを外すと done= だけを抜く', () => {
    const memo = '# 歯医者\ndate=2026-11-05 done=2026-11-08 start=10:00\n'
    expect(setEventDone(memo, null)).toBe('# 歯医者\ndate=2026-11-05 start=10:00\n')
  })

  test('既に済みなら日付を差し替える (2 つにしない)', () => {
    const memo = 'date=2026-11-05 done=2026-11-06\n'
    expect(setEventDone(memo, '2026-11-08')).toBe('date=2026-11-05 done=2026-11-08\n')
  })

  test('フェンスの中の date= は予定の行と見なさない。CRLF を保つ', () => {
    const memo = '```\r\ndate=2000-01-01\r\n```\r\ndate=2026-11-05\r\n'
    expect(setEventDone(memo, '2026-11-08')).toBe('```\r\ndate=2000-01-01\r\n```\r\ndate=2026-11-05 done=2026-11-08\r\n')
  })

  test('予定の行が無ければ本文をそのまま返す', () => {
    expect(setEventDone('# メモ\n', '2026-11-08')).toBe('# メモ\n')
  })

  test('applyEvent は done= を残す', () => {
    const memo = '# 歯医者\ndate=2026-11-05 done=2026-11-08\n'
    expect(applyEvent(memo, { title: '歯医者', date: '2026-11-06', start: null, end: null })).toBe(
      '# 歯医者\ndate=2026-11-06 done=2026-11-08\n',
    )
  })
})

describe('setEventCancelled', () => {
  test('予定の行の末尾に cancelled= を足す。他の行・トークンは触らない', () => {
    const memo = '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 place=駅前\n\n本文\n'
    expect(setEventCancelled(memo, '2026-11-04')).toBe(
      '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 place=駅前 cancelled=2026-11-04\n\n本文\n',
    )
  })

  test('取り消すと cancelled= だけを抜く', () => {
    expect(setEventCancelled('date=2026-11-05 cancelled=2026-11-04 start=10:00\n', null)).toBe('date=2026-11-05 start=10:00\n')
  })

  test('済みとキャンセルは同時に付かない (後から付けたほうが残る)', () => {
    expect(setEventCancelled('date=2026-11-05 done=2026-11-05\n', '2026-11-06')).toBe('date=2026-11-05 cancelled=2026-11-06\n')
    expect(setEventDone('date=2026-11-05 cancelled=2026-11-04\n', '2026-11-06')).toBe('date=2026-11-05 done=2026-11-06\n')
  })

  test('未済に戻す操作は、もう片方の印に触らない', () => {
    expect(setEventDone('date=2026-11-05 cancelled=2026-11-04\n', null)).toBe('date=2026-11-05 cancelled=2026-11-04\n')
  })

  test('applyEvent は cancelled= を残し、コピーは外す', () => {
    const memo = '# 歯医者\ndate=2026-11-05 cancelled=2026-11-04\n'
    expect(applyEvent(memo, { title: '歯医者', date: '2026-11-06', start: null, end: null })).toBe(
      '# 歯医者\ndate=2026-11-06 cancelled=2026-11-04\n',
    )
    expect(copiedEventMemo(memo, '2026-11-10')).toBe('# 歯医者\ndate=2026-11-10\n')
  })
})

describe('優先度 (priority=)', () => {
  test('高い・低いは予定の行に priority= を書く', () => {
    expect(applyEvent('# 歯医者\ndate=2026-11-05\n', { ...allDay, priority: 'high' })).toBe(
      '# 歯医者\ndate=2026-11-05 priority=high\n',
    )
    expect(newEventMemo({ ...timed, priority: 'low' }, '')).toBe(
      '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 end=11:00 priority=low\n',
    )
  })

  test('標準にすると priority= を抜く (書かないのが標準)', () => {
    expect(applyEvent('# 歯医者\ndate=2026-11-05 priority=high done=2026-11-08\n', { ...allDay, priority: 'normal' })).toBe(
      '# 歯医者\ndate=2026-11-05 done=2026-11-08\n',
    )
    expect(newEventMemo({ ...allDay, priority: 'normal' }, '')).toBe('# 歯医者\n\n#予定\ndate=2026-11-05\n')
  })

  test('既にあれば位置ごと差し替える。優先度を渡さなければ触らない', () => {
    expect(applyEvent('# 歯医者\ndate=2026-11-05 priority=low place=駅前\n', { ...allDay, priority: 'high' })).toBe(
      '# 歯医者\ndate=2026-11-05 priority=high place=駅前\n',
    )
    expect(applyEvent('# 歯医者\ndate=2026-11-05 priority=low\n', allDay)).toBe('# 歯医者\ndate=2026-11-05 priority=low\n')
  })
})

describe('setEventTitle', () => {
  test('先頭の見出しだけを差し替える。他の行は触らない', () => {
    expect(setEventTitle('# 歯医者\n\n#予定\ndate=2026-11-05\n', '眼科')).toBe('# 眼科\n\n#予定\ndate=2026-11-05\n')
  })

  test('見出しが無ければ先頭に挿す。改行は空白に畳む。CRLF を保つ', () => {
    expect(setEventTitle('date=2026-11-05\r\n', ' 眼\n科 ')).toBe('# 眼 科\r\n\r\ndate=2026-11-05\r\n')
  })
})

describe('setEventTime', () => {
  test('時刻を足すときは date= の直後に start= end= を置く。他のトークンは残す', () => {
    expect(setEventTime('# a\ndate=2026-11-05 priority=high\n', '10:00', '11:00')).toBe(
      '# a\ndate=2026-11-05 start=10:00 end=11:00 priority=high\n',
    )
  })

  test('差し替え・終わりを外す・終日にする', () => {
    const memo = '# a\ndate=2026-11-05 start=10:00 end=11:00 done=2026-11-08\n'
    expect(setEventTime(memo, '13:15', '14:00')).toBe('# a\ndate=2026-11-05 start=13:15 end=14:00 done=2026-11-08\n')
    expect(setEventTime(memo, '13:15', null)).toBe('# a\ndate=2026-11-05 start=13:15 done=2026-11-08\n')
    expect(setEventTime(memo, null, null)).toBe('# a\ndate=2026-11-05 done=2026-11-08\n')
  })

  test('予定の行が無ければそのまま', () => {
    expect(setEventTime('# a\n', '10:00', null)).toBe('# a\n')
  })
})

describe('setEventOrder', () => {
  test('予定の行の末尾に order= を足す。既にあれば位置ごと差し替える', () => {
    expect(setEventOrder('# a\ndate=2026-11-05 start=10:00\n', 2)).toBe('# a\ndate=2026-11-05 start=10:00 order=2\n')
    expect(setEventOrder('# a\ndate=2026-11-05 order=5 start=10:00\n', 1)).toBe('# a\ndate=2026-11-05 order=1 start=10:00\n')
  })

  test('予定の行が無ければそのまま', () => {
    expect(setEventOrder('# a\n', 1)).toBe('# a\n')
  })
})

describe('moveEventDate', () => {
  test('date= だけを差し替え、他は残す', () => {
    expect(moveEventDate('# a\ndate=2026-11-05 start=10:00 order=2\n', '2026-11-20')).toBe(
      '# a\ndate=2026-11-20 start=10:00 order=2\n',
    )
  })

  test('複数日なら until= も同じ日数だけずらす', () => {
    expect(moveEventDate('# 旅行\ndate=2026-11-05 until=2026-11-07\n', '2026-12-30')).toBe(
      '# 旅行\ndate=2026-12-30 until=2027-01-01\n',
    )
  })

  test('予定の行が無ければそのまま', () => {
    expect(moveEventDate('# a\n', '2026-11-20')).toBe('# a\n')
  })
})

describe('copiedEventMemo (予定をペースト)', () => {
  test('date= を貼る日にし、done= と order= を外す。他は残す', () => {
    expect(
      copiedEventMemo('# a\n\n#予定\ndate=2026-11-05 start=10:00 done=2026-11-05 order=2 priority=high\n本文\n', '2026-12-08'),
    ).toBe('# a\n\n#予定\ndate=2026-12-08 start=10:00 priority=high\n本文\n')
  })

  test('複数日なら until= も同じ日数だけずらす', () => {
    expect(copiedEventMemo('# 旅行\ndate=2026-11-05 until=2026-11-07\n', '2026-12-30')).toBe(
      '# 旅行\ndate=2026-12-30 until=2027-01-01\n',
    )
  })

  test('予定の行が無ければそのまま', () => {
    expect(copiedEventMemo('# a\n', '2026-11-20')).toBe('# a\n')
  })

  // 同じ断片を 2 つの予定で共有すると、片方の直しがもう片方にも出る (docs/140 §4-4)
  test('暗号化した内容の参照は写さない', () => {
    const notation = '![予定の内容](/api/secrets/0193f2c4-1111-7222-8333-944445555666)'

    expect(copiedEventMemo(`# a\ndate=2026-11-05\n本文\n\n${notation}\n`, '2026-12-08')).toBe(
      '# a\ndate=2026-12-08\n本文\n',
    )
    // 文の中に書いた参照は、参照だけを抜く。間の空行は重ねない
    expect(copiedEventMemo(`# a\ndate=2026-11-05\n鍵は ${notation} 。\n\n${notation}\n\n後\n`, '2026-12-08')).toBe(
      '# a\ndate=2026-12-08\n鍵は  。\n\n後\n',
    )
  })
})

describe('setEventPriority', () => {
  const memo = '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 done=2026-11-05\n本文\n'

  test('無ければ予定の行の末尾に足す', () => {
    expect(setEventPriority(memo, 'high')).toBe(
      '# 歯医者\n\n#予定\ndate=2026-11-05 start=10:00 done=2026-11-05 priority=high\n本文\n',
    )
  })

  test('あれば位置ごと差し替える', () => {
    const withLow = '#予定\ndate=2026-11-05 priority=low start=10:00\n'
    expect(setEventPriority(withLow, 'high')).toBe('#予定\ndate=2026-11-05 priority=high start=10:00\n')
  })

  test('標準にすると priority= を抜く', () => {
    expect(setEventPriority('date=2026-11-05 priority=high\n', 'normal')).toBe('date=2026-11-05\n')
  })

  test('予定の行が無ければそのまま', () => {
    expect(setEventPriority('# メモ\n', 'high')).toBe('# メモ\n')
  })
})
