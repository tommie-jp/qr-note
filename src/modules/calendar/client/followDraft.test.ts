import { expect, test } from 'vitest'
import type { Draft } from './EventFormFields'
import { followDraft } from './followDraft'

const base: Draft = {
  title: '歯医者',
  date: '2026-11-05',
  allDay: true,
  start: '10:00',
  end: '',
  priority: 'normal',
  tags: ['予定'],
}

test('takes the new value for fields the user has not touched', () => {
  const next = { ...base, date: '2026-11-09', tags: ['予定', '仕事'] }

  expect(followDraft({ ...base, tags: ['予定'] }, base, next)).toEqual(next)
})

test('keeps the fields the user has typed', () => {
  const draft = { ...base, title: '歯医者 (本院)', tags: ['予定', '家'] }
  const next = { ...base, title: '通院', date: '2026-11-09', tags: ['予定', '仕事'] }

  expect(followDraft(draft, base, next)).toEqual({ ...next, title: '歯医者 (本院)', tags: ['予定', '家'] })
})
