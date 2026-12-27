import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REMINDERS,
  REMINDERS_KEY,
  canNotifyAt,
  dayAllowed,
  isQuietTime,
  markNotified,
  nextReminderAt,
  normalizeReminders,
  parseReminderTime,
  quietAt,
  readLastNotified,
  readReminders,
  writeReminders,
  type ReminderSettings,
} from './reminders'
import { todayKey } from './store'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

const broken = {
  getItem: () => {
    throw new Error('storage disabled')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
}

/** Местное время: 2026-03-02 — понедельник, 2026-03-07 — суббота, 2026-03-08 — воскресенье. */
function at(month: number, day: number, hours: number, minutes = 0): number {
  return new Date(2026, month - 1, day, hours, minutes, 0, 0).getTime()
}

function settings(over: Partial<ReminderSettings> = {}): ReminderSettings {
  return { enabled: true, time: '19:00', days: 'daily', ...over }
}

describe('настройки напоминаний в localStorage', () => {
  it('хранятся в отдельном ключе и не трогают прогресс', () => {
    const storage = memoryStorage({ 'kazakh-trainer-v1': '{"xp":1}' })
    writeReminders(storage, { enabled: true, time: '09:30', days: 'weekdays' })
    expect(REMINDERS_KEY).toBe('kazakh-trainer-reminders-v1')
    expect(JSON.parse(storage.getItem(REMINDERS_KEY) ?? '')).toEqual({
      enabled: true,
      time: '09:30',
      days: 'weekdays',
    })
    expect(storage.getItem('kazakh-trainer-v1')).toBe('{"xp":1}')
  })

  it('по умолчанию напоминание выключено', () => {
    expect(readReminders(memoryStorage())).toEqual(DEFAULT_REMINDERS)
    expect(DEFAULT_REMINDERS.enabled).toBe(false)
    expect(readReminders(null)).toEqual(DEFAULT_REMINDERS)
  })

  it('битые данные и недоступное хранилище дают значения по умолчанию', () => {
    for (const bad of ['не json', 'null', '[]', '"строка"', '42']) {
      expect(readReminders(memoryStorage({ [REMINDERS_KEY]: bad }))).toEqual(DEFAULT_REMINDERS)
    }
    expect(readReminders(broken)).toEqual(DEFAULT_REMINDERS)
    expect(readLastNotified(broken)).toBeNull()
  })

  it('валидация: битые поля заменяются по отдельности, включённым считается только enabled === true', () => {
    expect(normalizeReminders({ enabled: true, time: '25:00', days: 'weekly' })).toEqual({
      enabled: true,
      time: DEFAULT_REMINDERS.time,
      days: DEFAULT_REMINDERS.days,
    })
    expect(normalizeReminders({ enabled: 'true', time: '7:05', days: null })).toEqual(DEFAULT_REMINDERS)
    expect(normalizeReminders({ enabled: 1, time: '08:00', days: 'weekends' })).toEqual({
      enabled: false,
      time: '08:00',
      days: 'weekends',
    })
    expect(normalizeReminders({ enabled: true, time: '23:59', days: 'weekdays' })).toEqual({
      enabled: true,
      time: '23:59',
      days: 'weekdays',
    })
  })

  it('разбор времени и тихие часы 22:00–08:00', () => {
    expect(parseReminderTime('09:05')).toEqual({ hours: 9, minutes: 5 })
    expect(parseReminderTime('00:00')).toEqual({ hours: 0, minutes: 0 })
    for (const bad of ['9:05', '24:00', '12:60', '12:5', '', null, 19]) {
      expect(parseReminderTime(bad)).toBeNull()
    }
    expect(isQuietTime('08:00')).toBe(false)
    expect(isQuietTime('07:59')).toBe(true)
    expect(isQuietTime('21:59')).toBe(false)
    expect(isQuietTime('22:00')).toBe(true)
    expect(isQuietTime('23:30')).toBe(true)
    expect(isQuietTime('00:00')).toBe(true)
  })

  it('запись не падает без хранилища и при ошибке хранилища', () => {
    expect(() => writeReminders(null, settings())).not.toThrow()
    expect(() => writeReminders(broken, settings())).not.toThrow()
    expect(() => markNotified(null, '2026-03-02')).not.toThrow()
    expect(() => markNotified(broken, '2026-03-02')).not.toThrow()
  })

  it('отметка о последнем уведомлении переживает смену настроек', () => {
    const storage = memoryStorage()
    writeReminders(storage, settings({ time: '10:00' }))
    markNotified(storage, '2026-03-02')
    expect(readLastNotified(storage)).toBe('2026-03-02')
    writeReminders(storage, settings({ time: '11:00', days: 'weekends' }))
    expect(readReminders(storage)).toEqual({ enabled: true, time: '11:00', days: 'weekends' })
    expect(readLastNotified(storage)).toBe('2026-03-02')
    // мусор вместо дня не принимаем
    markNotified(storage, 'вчера')
    expect(readLastNotified(storage)).toBe('2026-03-02')
    const brokenMark = memoryStorage({ [REMINDERS_KEY]: JSON.stringify({ ...settings(), lastNotified: 'не дата' }) })
    expect(readLastNotified(brokenMark)).toBeNull()
  })
})

describe('следующее срабатывание напоминания', () => {
  it('выключенное напоминание не срабатывает', () => {
    expect(nextReminderAt(settings({ enabled: false }), at(3, 2, 10))).toBeNull()
  })

  it('время в тихом окне не назначается никогда', () => {
    expect(nextReminderAt(settings({ time: '23:00' }), at(3, 2, 10))).toBeNull()
    expect(nextReminderAt(settings({ time: '07:30' }), at(3, 2, 10))).toBeNull()
    expect(nextReminderAt(settings({ time: '22:00' }), at(3, 2, 10))).toBeNull()
    expect(nextReminderAt(settings({ time: '08:00' }), at(3, 2, 10))).toBe(at(3, 3, 8))
    expect(nextReminderAt(settings({ time: '08:00' }), at(3, 2, 7))).toBe(at(3, 2, 8))
  })

  it('сегодняшнее время ещё впереди — срабатывает сегодня', () => {
    expect(nextReminderAt(settings(), at(3, 2, 10))).toBe(at(3, 2, 19))
  })

  it('сегодняшнее время прошло — переносится на завтра', () => {
    expect(nextReminderAt(settings(), at(3, 2, 20))).toBe(at(3, 3, 19))
    // ровно в момент напоминания уже не срабатываем повторно
    expect(nextReminderAt(settings(), at(3, 2, 19))).toBe(at(3, 3, 19))
  })

  it('переход через полночь: вечером ищем завтрашнее утреннее время', () => {
    expect(nextReminderAt(settings({ time: '08:00' }), at(3, 2, 23, 30))).toBe(at(3, 3, 8))
    expect(nextReminderAt(settings({ time: '08:00' }), at(3, 2, 0, 10))).toBe(at(3, 2, 8))
  })

  it('будни: в пятницу вечером — понедельник; выходные: в пятницу — суббота', () => {
    // 2026-03-06 — пятница
    expect(nextReminderAt(settings({ days: 'weekdays' }), at(3, 6, 20))).toBe(at(3, 9, 19))
    expect(nextReminderAt(settings({ days: 'weekdays' }), at(3, 7, 10))).toBe(at(3, 9, 19))
    expect(nextReminderAt(settings({ days: 'weekends' }), at(3, 6, 20))).toBe(at(3, 7, 19))
    // в воскресенье вечером выходные уже прошли — следующие в субботу
    expect(nextReminderAt(settings({ days: 'weekends' }), at(3, 8, 20))).toBe(at(3, 14, 19))
    expect(nextReminderAt(settings({ days: 'daily' }), at(3, 8, 20))).toBe(at(3, 9, 19))
  })

  it('не больше одного уведомления в день: показанный сегодня день пропускаем', () => {
    expect(nextReminderAt(settings(), at(3, 2, 10), { lastNotified: todayKey(at(3, 2, 10)) })).toBe(at(3, 3, 19))
    // вчерашняя отметка не мешает сегодняшнему
    expect(nextReminderAt(settings(), at(3, 2, 10), { lastNotified: todayKey(at(3, 1, 10)) })).toBe(at(3, 2, 19))
    // будни: отметка в пятницу переносит на понедельник
    expect(nextReminderAt(settings({ days: 'weekdays' }), at(3, 6, 10), { lastNotified: '2026-03-06' })).toBe(at(3, 9, 19))
  })

  it('выполненная дневная цель пропускает сегодняшнее напоминание', () => {
    const now = at(3, 2, 10)
    const today = todayKey(now)
    expect(nextReminderAt(settings(), now, { goalMet: (key) => key === today })).toBe(at(3, 3, 19))
    expect(nextReminderAt(settings(), now, { goalMet: () => false })).toBe(at(3, 2, 19))
    // цель выполнена на все дни — напоминаний нет
    expect(nextReminderAt(settings(), now, { goalMet: () => true })).toBeNull()
    // будни и цель выполнена в понедельник — перенос на вторник
    expect(nextReminderAt(settings({ days: 'weekdays' }), now, { goalMet: (key) => key === today })).toBe(at(3, 3, 19))
  })

  it('тихие часы при срабатывании: quietAt — с 22:00 до 08:00', () => {
    expect(quietAt(at(3, 2, 22, 0))).toBe(true)
    expect(quietAt(at(3, 2, 23, 59))).toBe(true)
    expect(quietAt(at(3, 2, 0, 0))).toBe(true)
    expect(quietAt(at(3, 2, 7, 59))).toBe(true)
    expect(quietAt(at(3, 2, 8, 0))).toBe(false)
    expect(quietAt(at(3, 2, 19, 0))).toBe(false)
    expect(quietAt(at(3, 2, 21, 59))).toBe(false)
  })

  it('плановое 19:00, фактическое 02:30 следующего дня → не показываем, напоминание переносится на 19:00 этих суток', () => {
    const planned = at(3, 2, 19)
    const fired = at(3, 3, 2, 30)
    expect(quietAt(fired)).toBe(true)
    expect(canNotifyAt(planned, fired)).toBe(false)
    // день не «съеден»: отметки нет, вечернее напоминание этих суток остаётся
    expect(nextReminderAt(settings(), fired, { lastNotified: null })).toBe(at(3, 3, 19))
  })

  it('таймер, сработавший в те же местные сутки (в том числе с опозданием), показывается', () => {
    expect(canNotifyAt(at(3, 2, 19), at(3, 2, 19))).toBe(true)
    expect(canNotifyAt(at(3, 2, 19), at(3, 2, 19, 5))).toBe(true)
    expect(canNotifyAt(at(3, 2, 19), at(3, 2, 21, 59))).toBe(true)
  })

  it('плановое 21:59, фактическое 22:30 тех же суток → не показываем (отсекают только тихие часы)', () => {
    const planned = at(3, 2, 21, 59)
    const fired = at(3, 2, 22, 30)
    // те же местные сутки: проверка даты не сработала бы, решение принимает quietAt
    expect(todayKey(planned)).toBe(todayKey(fired))
    expect(quietAt(planned)).toBe(false)
    expect(quietAt(fired)).toBe(true)
    expect(canNotifyAt(planned, fired)).toBe(false)
    // день не «съеден»: следующее напоминание — завтра в 19:00
    expect(nextReminderAt(settings(), fired, { lastNotified: null })).toBe(at(3, 3, 19))
  })

  it('таймер, «проснувшийся» на следующий день днём, вчерашнее напоминание не показывает', () => {
    expect(canNotifyAt(at(3, 2, 19), at(3, 3, 9))).toBe(false)
    expect(canNotifyAt(at(3, 2, 19), at(3, 3, 19))).toBe(false)
    // следующее напоминание — вечером после пробуждения, а не сразу
    expect(nextReminderAt(settings(), at(3, 3, 9), { lastNotified: null })).toBe(at(3, 3, 19))
  })

  it('день недели разрешается по режиму', () => {
    expect(dayAllowed('daily', 0)).toBe(true)
    expect(dayAllowed('weekdays', 1)).toBe(true)
    expect(dayAllowed('weekdays', 5)).toBe(true)
    expect(dayAllowed('weekdays', 0)).toBe(false)
    expect(dayAllowed('weekdays', 6)).toBe(false)
    expect(dayAllowed('weekends', 0)).toBe(true)
    expect(dayAllowed('weekends', 6)).toBe(true)
    expect(dayAllowed('weekends', 3)).toBe(false)
  })
})
