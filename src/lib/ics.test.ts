import { describe, expect, it } from 'vitest'
import {
  ICS_ALARM_MINUTES,
  ICS_EVENT_MINUTES,
  ICS_FILE_NAME,
  ICS_UID,
  buildReminderIcs,
  escapeIcsText,
  foldIcsLine,
  formatIcsLocal,
  formatIcsUtc,
  rruleFor,
} from './ics'
import type { ReminderSettings } from './reminders'

function at(month: number, day: number, hours: number, minutes = 0): number {
  return new Date(2026, month - 1, day, hours, minutes, 0, 0).getTime()
}

const base: ReminderSettings = { enabled: true, time: '19:00', days: 'daily' }

function lines(ics: string): string[] {
  return ics.split('\r\n')
}

function unfold(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, '').split('\r\n')
}

describe('файл календаря .ics', () => {
  it('содержит обязательные блоки VCALENDAR, VEVENT, RRULE и VALARM', () => {
    const ics = buildReminderIcs(base, { title: 'Пора позаниматься', now: at(3, 2, 10) })
    expect(ics).not.toBeNull()
    const text = ics as string
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true)
    const rows = unfold(text)
    expect(rows).toContain('VERSION:2.0')
    expect(rows).toContain('BEGIN:VEVENT')
    expect(rows).toContain('END:VEVENT')
    expect(rows).toContain('RRULE:FREQ=DAILY')
    expect(rows).toContain('BEGIN:VALARM')
    expect(rows).toContain('END:VALARM')
    expect(rows).toContain('TRIGGER:-PT' + ICS_ALARM_MINUTES + 'M')
    expect(rows).toContain('TRIGGER:-PT10M')
    expect(rows).toContain('ACTION:DISPLAY')
    expect(rows).toContain('UID:' + ICS_UID)
    expect(rows).toContain('SUMMARY:Пора позаниматься')
    expect(ICS_FILE_NAME).toBe('kazakh-trainer-reminder.ics')
  })

  it('DTSTART в локальном времени без Z и равен ближайшему разрешённому времени', () => {
    const ics = buildReminderIcs(base, { title: 'Урок', now: at(3, 2, 10) }) as string
    const rows = unfold(ics)
    expect(rows).toContain('DTSTART:' + formatIcsLocal(at(3, 2, 19)))
    expect(formatIcsLocal(at(3, 2, 19))).toBe('20260302T190000')
    // локальное время без суффикса Z: календарь применит часовой пояс пользователя
    expect(rows.find((row) => row.startsWith('DTSTART:'))).not.toMatch(/Z$/)
    // конец события ровно через длительность
    expect(rows).toContain('DTEND:' + formatIcsLocal(at(3, 2, 19) + ICS_EVENT_MINUTES * 60_000))
    // DTSTAMP всегда в UTC
    expect(rows).toContain('DTSTAMP:' + formatIcsUtc(at(3, 2, 10)))
    expect(formatIcsUtc(at(3, 2, 10))).toMatch(/^\d{8}T\d{6}Z$/)
  })

  it('прошедшее время переносится на завтра, будни и выходные дают BYDAY', () => {
    const tomorrow = buildReminderIcs(base, { title: 'Урок', now: at(3, 2, 20) }) as string
    expect(unfold(tomorrow)).toContain('DTSTART:' + formatIcsLocal(at(3, 3, 19)))

    const weekdays = buildReminderIcs({ ...base, days: 'weekdays' }, { title: 'Урок', now: at(3, 6, 20) }) as string
    expect(unfold(weekdays)).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')
    expect(unfold(weekdays)).toContain('DTSTART:' + formatIcsLocal(at(3, 9, 19)))

    const weekends = buildReminderIcs({ ...base, days: 'weekends' }, { title: 'Урок', now: at(3, 6, 20) }) as string
    expect(unfold(weekends)).toContain('RRULE:FREQ=WEEKLY;BYDAY=SA,SU')
    expect(unfold(weekends)).toContain('DTSTART:' + formatIcsLocal(at(3, 7, 19)))
    expect(rruleFor('daily')).toBe('FREQ=DAILY')
  })

  it('ночное время не создаёт событие: напоминание в тихие часы не будит', () => {
    expect(buildReminderIcs({ ...base, time: '23:00' }, { title: 'Урок', now: at(3, 2, 10) })).toBeNull()
    expect(buildReminderIcs({ ...base, time: '07:00' }, { title: 'Урок', now: at(3, 2, 10) })).toBeNull()
    expect(buildReminderIcs({ ...base, time: 'не время' }, { title: 'Урок', now: at(3, 2, 10) })).toBeNull()
  })

  it('календарь создаётся и при выключенных уведомлениях в браузере', () => {
    const ics = buildReminderIcs({ ...base, enabled: false }, { title: 'Урок', now: at(3, 2, 10) })
    expect(ics).not.toBeNull()
    expect(unfold(ics as string)).toContain('RRULE:FREQ=DAILY')
  })

  it('экранирует обратный слэш, точку с запятой, запятую и перевод строки', () => {
    expect(escapeIcsText('a\\b; c, d\ne')).toBe('a\\\\b\\; c\\, d\\ne')
    const ics = buildReminderIcs(base, {
      title: 'Урок; повтор, важно',
      description: 'Строка 1\nСтрока 2, ещё\\текст',
      now: at(3, 2, 10),
    }) as string
    const rows = unfold(ics)
    expect(rows).toContain('SUMMARY:Урок\\; повтор\\, важно')
    expect(rows).toContain('DESCRIPTION:Строка 1\\nСтрока 2\\, ещё\\\\текст')
  })

  it('строки не длиннее 75 октетов UTF-8 и корректно разворачиваются', () => {
    const longTitle = 'Очень длинное напоминание о занятиях казахским языком '.repeat(4)
    const ics = buildReminderIcs(base, { title: longTitle, now: at(3, 2, 10) }) as string
    const encoder = new TextEncoder()
    for (const line of lines(ics)) {
      if (line === '') continue
      expect(encoder.encode(line).length, line).toBeLessThanOrEqual(75)
    }
    // развёрнутый текст совпадает с исходным
    const unfolded = unfold(ics).find((row) => row.startsWith('SUMMARY:'))
    expect(unfolded).toBe('SUMMARY:' + longTitle)
    // продолжение начинается с пробела
    expect(lines(ics).some((line) => line.startsWith(' '))).toBe(true)
  })

  it('свёртка не разрывает многобайтовые символы', () => {
    const text = 'SUMMARY:' + 'қ'.repeat(80)
    const folded = foldIcsLine(text)
    const encoder = new TextEncoder()
    for (const line of folded.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75)
    }
    expect(folded.replace(/\r\n /g, '')).toBe(text)
    // короткая строка не меняется
    expect(foldIcsLine('VERSION:2.0')).toBe('VERSION:2.0')
  })
})
