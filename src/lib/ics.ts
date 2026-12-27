// Файл календаря (.ics, RFC 5545) с повторяющимся напоминанием о занятии.
// Чистые функции без DOM: содержимое собирается из настроек напоминаний и текущего времени.

import { nextReminderAt, parseReminderTime, type ReminderDays, type ReminderSettings } from './reminders'

/** Длительность события в календаре, минут. */
export const ICS_EVENT_MINUTES = 5
/** За сколько минут до события срабатывает напоминание календаря. */
export const ICS_ALARM_MINUTES = 10
/** Стабильный UID: повторная загрузка файла обновляет то же событие в календаре. */
export const ICS_UID = 'kazakh-trainer-reminder@learn.qazaqstan.world'
/** Имя файла для скачивания. */
export const ICS_FILE_NAME = 'kazakh-trainer-reminder.ics'

export interface ReminderIcsOptions {
  /** Заголовок события. */
  title: string
  /** Описание события; необязательно. */
  description?: string
  /** Момент создания файла; по умолчанию Date.now(). */
  now?: number
  uid?: string
}

const BYDAY: Record<ReminderDays, string> = {
  daily: '',
  weekdays: 'MO,TU,WE,TH,FR',
  weekends: 'SA,SU',
}

/** Правило повторения: каждый день или по выбранным дням недели. */
export function rruleFor(days: ReminderDays): string {
  return days === 'daily' ? 'FREQ=DAILY' : 'FREQ=WEEKLY;BYDAY=' + BYDAY[days]
}

/** Экранирование текста значения по RFC 5545: обратный слэш, «;», «,» и переводы строк. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Локальное время без Z (floating time): календарь трактует его в часовом поясе пользователя. */
export function formatIcsLocal(ms: number): string {
  const d = new Date(ms)
  return (
    String(d.getFullYear()) +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    'T' +
    pad2(d.getHours()) +
    pad2(d.getMinutes()) +
    pad2(d.getSeconds())
  )
}

/** Время в UTC для DTSTAMP. */
export function formatIcsUtc(ms: number): string {
  const d = new Date(ms)
  return (
    String(d.getUTCFullYear()) +
    pad2(d.getUTCMonth() + 1) +
    pad2(d.getUTCDate()) +
    'T' +
    pad2(d.getUTCHours()) +
    pad2(d.getUTCMinutes()) +
    pad2(d.getUTCSeconds()) +
    'Z'
  )
}

/**
 * Свёртка длинной строки по RFC 5545: не больше 75 октетов UTF-8 в строке,
 * продолжение начинается с одного пробела. Кириллическая буква занимает два октета,
 * суррогатная пара не разрывается — идём по кодовым точкам.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder()
  const parts: string[] = []
  let current = ''
  let size = 0
  // В первой строке 75 октетов, в продолжениях один октет занимает ведущий пробел.
  let limit = 75
  for (const ch of line) {
    const octets = encoder.encode(ch).length
    if (size + octets > limit && current !== '') {
      parts.push(current)
      current = ch
      size = octets
      limit = 74
    } else {
      current += ch
      size += octets
    }
  }
  parts.push(current)
  return parts.map((part, index) => (index === 0 ? part : ' ' + part)).join('\r\n')
}

/**
 * Собирает .ics с повторяющимся событием и напоминанием за 10 минут до него.
 * Первое событие — ближайшее разрешённое время после now по местным часам (DTSTART без Z).
 * null — время не задано или попадает в тихие часы (22:00–08:00): ночью напоминания не создаём.
 * Настройка enabled не важна: календарное напоминание работает и без уведомлений в браузере.
 */
export function buildReminderIcs(settings: ReminderSettings, opts: ReminderIcsOptions): string | null {
  if (!parseReminderTime(settings.time)) return null
  const now = opts.now ?? Date.now()
  const start = nextReminderAt({ ...settings, enabled: true }, now)
  if (start === null) return null
  const end = start + ICS_EVENT_MINUTES * 60_000
  const title = opts.title
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//kazakh-trainer//Reminders//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:' + (opts.uid ?? ICS_UID),
    'DTSTAMP:' + formatIcsUtc(now),
    'DTSTART:' + formatIcsLocal(start),
    'DTEND:' + formatIcsLocal(end),
    'RRULE:' + rruleFor(settings.days),
    'SUMMARY:' + escapeIcsText(title),
  ]
  if (opts.description) lines.push('DESCRIPTION:' + escapeIcsText(opts.description))
  lines.push(
    'BEGIN:VALARM',
    'TRIGGER:-PT' + ICS_ALARM_MINUTES + 'M',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + escapeIcsText(title),
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  )
  return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}
