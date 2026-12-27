import { afterAll, describe, expect, it } from 'vitest'
import { blankState, currentStreak, DAY, freezeAvailable, freezeDaysLeft, freezeFiredToday, gradeNoWord } from './store'
import type { AppState } from './types'

/**
 * «Вчера» и «позавчера» для серии и заморозки считаются по локальному календарю,
 * а не вычитанием 24 часов (DAY). В зонах с переводом часов сутки перехода длятся
 * 23 или 25 часов, и «now минус сутки» даёт не вчерашнюю дату.
 * Node применяет process.env.TZ на лету; исходную зону возвращаем в afterAll.
 */
const ORIGINAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone

/** Момент локального времени в текущей зоне. */
const local = (y: number, m: number, d: number, h: number, min = 0): number => new Date(y, m - 1, d, h, min).getTime()

afterAll(() => {
  process.env.TZ = ORIGINAL_TZ
})

describe('календарные «вчера/позавчера» при переводе часов', () => {
  it('Europe/Berlin, весна: сутки перехода короче на час (2026-03-29, 23 часа)', () => {
    process.env.TZ = 'Europe/Berlin'
    // Зона действительно применилась: 28 марта ещё UTC+1, 29 марта уже UTC+2.
    expect(new Date(2026, 2, 28, 12).getTimezoneOffset()).toBe(-60)
    expect(new Date(2026, 2, 29, 12).getTimezoneOffset()).toBe(-120)

    // 00:30 30 марта: минус DAY — это 23:30 28 марта, а календарное вчера — 29 марта.
    const now = local(2026, 3, 30, 0, 30)
    expect(new Date(now - DAY).getDate()).toBe(28)

    // Вчерашний ответ (29 марта) продлевает серию: старый код видел 28 марта и сбрасывал её.
    const yesterday: AppState = blankState({ streak: 5, lastDay: '2026-03-29', days: { '2026-03-29': 2 } })
    expect(currentStreak(yesterday, now)).toBe(5)
    const next = gradeNoWord(yesterday, true, now)
    expect(next.streak).toBe(6)
    expect(next.lastDay).toBe('2026-03-30')
    expect(next.freeze).toBeNull()

    // Заморозка сработала вчера (29 марта), сегодня уже есть ответ: статус занят, сообщение показываем.
    const fired: AppState = blankState({
      streak: 5,
      lastDay: '2026-03-30',
      days: { '2026-03-30': 1 },
      freeze: { day: '2026-03-29', at: local(2026, 3, 29, 12) },
    })
    expect(freezeFiredToday(fired, now)).toBe(true)
    expect(freezeAvailable(fired, now)).toBe(false)
    expect(freezeDaysLeft(fired, now)).toBe(7)

    // Пропуск 29 марта закрывается заморозкой: в freeze.day пишется календарное вчера.
    const missedOne: AppState = blankState({ streak: 5, lastDay: '2026-03-28', days: { '2026-03-28': 2 } })
    expect(currentStreak(missedOne, now)).toBe(5)
    const closed = gradeNoWord(missedOne, true, now)
    expect(closed.streak).toBe(6)
    expect(closed.lastDay).toBe('2026-03-30')
    expect(closed.freeze).toEqual({ day: '2026-03-29', at: now })
    expect(freezeFiredToday(closed, now)).toBe(true)
  })

  it('Europe/Berlin, осень: сутки перехода длиннее на час (2026-10-25, 25 часов)', () => {
    process.env.TZ = 'Europe/Berlin'
    // Зона действительно применилась: 24 октября ещё UTC+2, 25 октября уже UTC+1.
    expect(new Date(2026, 9, 24, 12).getTimezoneOffset()).toBe(-120)
    expect(new Date(2026, 9, 25, 12).getTimezoneOffset()).toBe(-60)

    // 23:30 25 октября: минус DAY — это 00:30 всё ещё 25 октября, то есть сегодня, а не вчера.
    const now = local(2026, 10, 25, 23, 30)
    expect(new Date(now - DAY).getDate()).toBe(25)

    // Вчерашний ответ (24 октября) просто продлевает серию: заморозка не тратится.
    const yesterday: AppState = blankState({ streak: 4, lastDay: '2026-10-24', days: { '2026-10-24': 2 } })
    expect(currentStreak(yesterday, now)).toBe(4)
    const next = gradeNoWord(yesterday, true, now)
    expect(next.streak).toBe(5)
    expect(next.lastDay).toBe('2026-10-25')
    expect(next.freeze).toBeNull()
    expect(freezeFiredToday(next, now)).toBe(false)

    // Заморозка сработала вчера (24 октября).
    const fired: AppState = blankState({
      streak: 4,
      lastDay: '2026-10-25',
      days: { '2026-10-25': 1 },
      freeze: { day: '2026-10-24', at: local(2026, 10, 24, 12) },
    })
    expect(freezeFiredToday(fired, now)).toBe(true)

    // Пропуск 24 октября при последнем ответе 23 октября закрывается заморозкой.
    const missedOne: AppState = blankState({ streak: 4, lastDay: '2026-10-23', days: { '2026-10-23': 2 } })
    expect(currentStreak(missedOne, now)).toBe(4)
    const closed = gradeNoWord(missedOne, true, now)
    expect(closed.streak).toBe(5)
    expect(closed.lastDay).toBe('2026-10-25')
    expect(closed.freeze).toEqual({ day: '2026-10-24', at: now })
    expect(freezeFiredToday(closed, now)).toBe(true)
  })

  it('America/New_York, весна: сутки перехода короче на час (2026-03-08, 23 часа)', () => {
    process.env.TZ = 'America/New_York'
    // Зона действительно применилась: 7 марта ещё UTC-5, 8 марта уже UTC-4.
    expect(new Date(2026, 2, 7, 12).getTimezoneOffset()).toBe(300)
    expect(new Date(2026, 2, 8, 12).getTimezoneOffset()).toBe(240)

    // 00:30 9 марта: минус DAY — это 23:30 7 марта, а календарное вчера — 8 марта.
    const now = local(2026, 3, 9, 0, 30)
    expect(new Date(now - DAY).getDate()).toBe(7)

    const yesterday: AppState = blankState({ streak: 3, lastDay: '2026-03-08', days: { '2026-03-08': 1 } })
    expect(currentStreak(yesterday, now)).toBe(3)
    const next = gradeNoWord(yesterday, true, now)
    expect(next.streak).toBe(4)
    expect(next.lastDay).toBe('2026-03-09')
    expect(next.freeze).toBeNull()

    const fired: AppState = blankState({
      streak: 3,
      lastDay: '2026-03-09',
      days: { '2026-03-09': 1 },
      freeze: { day: '2026-03-08', at: local(2026, 3, 8, 12) },
    })
    expect(freezeFiredToday(fired, now)).toBe(true)
    expect(freezeAvailable(fired, now)).toBe(false)
  })
})
