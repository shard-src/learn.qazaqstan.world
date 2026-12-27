// Напоминания о занятиях: настройки в отдельном ключе localStorage и чистый расчёт
// ближайшего срабатывания. Без DOM: уведомления и таймеры живут в оболочке приложения.

import { todayKey } from './store'

/** Ключ настроек напоминаний в localStorage: отдельно от прогресса (kazakh-trainer-v1). */
export const REMINDERS_KEY = 'kazakh-trainer-reminders-v1'

/** Событие окна: настройки напоминаний изменились, таймер пора перезапустить. */
export const REMINDERS_CHANGED_EVENT = 'kazakh-trainer:reminders-changed'

/** Дни напоминаний: каждый день, только по будням или только по выходным. */
export type ReminderDays = 'daily' | 'weekdays' | 'weekends'

export interface ReminderSettings {
  enabled: boolean
  /** Время по местным часам в формате ЧЧ:ММ. */
  time: string
  days: ReminderDays
}

/** По умолчанию напоминание выключено: без явного согласия уведомления не показываются. */
export const DEFAULT_REMINDERS: ReminderSettings = { enabled: false, time: '19:00', days: 'daily' }

/** Тихие часы: с 22:00 до 08:00 напоминания не показываются. */
export const QUIET_FROM_HOUR = 22
export const QUIET_TO_HOUR = 8

/** Хранилище в объёме localStorage; в тестах подставляется заглушка. */
export interface RemindersStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface ReminderTime {
  hours: number
  minutes: number
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export function isReminderDays(value: unknown): value is ReminderDays {
  return value === 'daily' || value === 'weekdays' || value === 'weekends'
}

/** Разбор времени ЧЧ:ММ; null — строка не является допустимым временем суток. */
export function parseReminderTime(value: unknown): ReminderTime | null {
  if (typeof value !== 'string') return null
  const match = TIME_RE.exec(value)
  if (!match) return null
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

/** Валидная строка времени ЧЧ:ММ. */
export function isReminderTime(value: unknown): value is string {
  return parseReminderTime(value) !== null
}

/** Час местного времени попадает в тихое окно 22:00–08:00. */
function isQuietHour(hours: number): boolean {
  return hours >= QUIET_FROM_HOUR || hours < QUIET_TO_HOUR
}

/** Тихие часы (22:00–08:00): время напоминания ЧЧ:ММ в этом окне не назначаем. */
export function isQuietTime(time: string): boolean {
  const parsed = parseReminderTime(time)
  if (!parsed) return false
  return isQuietHour(parsed.hours)
}

/**
 * Тихие часы (22:00–08:00) в момент времени ms по местным часам. Нужны не только при
 * назначении, но и в момент срабатывания: таймер мог «проснуться» позже (сон ноутбука,
 * троттлинг фоновой вкладки) — тогда уведомление показывать нельзя.
 */
export function quietAt(ms: number): boolean {
  return isQuietHour(new Date(ms).getHours())
}

/**
 * Можно ли показать уведомление в момент firedAt, если оно было назначено на plannedAt:
 * не в тихие часы и не в другие местные сутки. Таймер, сработавший на следующий день
 * (утром после пробуждения), не показывает «вчерашнее» напоминание, а переназначается.
 */
export function canNotifyAt(plannedAt: number, firedAt: number): boolean {
  if (quietAt(firedAt)) return false
  return todayKey(firedAt) === todayKey(plannedAt)
}

/**
 * Приводит произвольное значение к настройкам напоминаний: битые поля заменяются
 * значениями по умолчанию, включённым считается только явное enabled === true.
 */
export function normalizeReminders(value: unknown): ReminderSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_REMINDERS }
  const raw = value as Record<string, unknown>
  return {
    enabled: raw.enabled === true,
    time: isReminderTime(raw.time) ? raw.time : DEFAULT_REMINDERS.time,
    days: isReminderDays(raw.days) ? raw.days : DEFAULT_REMINDERS.days,
  }
}

interface StoredReminders extends ReminderSettings {
  /** День последнего показанного уведомления: не больше одного в день. */
  lastNotified?: string
}

function isDayKey(value: unknown): value is string {
  return typeof value === 'string' && DAY_KEY_RE.test(value)
}

function readStored(storage: Pick<RemindersStorage, 'getItem'> | null | undefined): StoredReminders {
  if (!storage) return { ...DEFAULT_REMINDERS }
  try {
    const raw = storage.getItem(REMINDERS_KEY)
    if (!raw) return { ...DEFAULT_REMINDERS }
    const parsed: unknown = JSON.parse(raw)
    const settings = normalizeReminders(parsed)
    const last =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>).lastNotified
        : undefined
    return isDayKey(last) ? { ...settings, lastNotified: last } : settings
  } catch {
    return { ...DEFAULT_REMINDERS }
  }
}

/** Читает настройки напоминаний; битые данные и недоступное хранилище дают значения по умолчанию. */
export function readReminders(storage: Pick<RemindersStorage, 'getItem'> | null | undefined): ReminderSettings {
  const stored = readStored(storage)
  return { enabled: stored.enabled, time: stored.time, days: stored.days }
}

/**
 * Записывает настройки напоминаний. Отметка о последнем уведомлении сохраняется:
 * отметка о дне не сбрасывается от смены времени или дней.
 * Ошибки хранилища (приватный режим, переполнение) не бросает.
 */
export function writeReminders(storage: RemindersStorage | null | undefined, settings: ReminderSettings): void {
  if (!storage) return
  try {
    const clean = normalizeReminders(settings)
    const stored: StoredReminders = { ...clean }
    const prev = readStored(storage)
    if (prev.lastNotified) stored.lastNotified = prev.lastNotified
    storage.setItem(REMINDERS_KEY, JSON.stringify(stored))
  } catch {
    // хранилище недоступно — настройки остаются в памяти страницы
  }
}

/** День последнего показанного уведомления (YYYY-MM-DD) или null. */
export function readLastNotified(storage: Pick<RemindersStorage, 'getItem'> | null | undefined): string | null {
  return readStored(storage).lastNotified ?? null
}

/** Отмечает день, за который уведомление уже показано: второго за тот же день не будет. */
export function markNotified(storage: RemindersStorage | null | undefined, dayKey: string): void {
  if (!storage || !isDayKey(dayKey)) return
  try {
    const stored = readStored(storage)
    storage.setItem(REMINDERS_KEY, JSON.stringify({ ...stored, lastNotified: dayKey }))
  } catch {
    // хранилище недоступно — отметка останется только в памяти
  }
}

/** Разрешён ли день недели (0 — воскресенье, 6 — суббота) выбранным режимом. */
export function dayAllowed(days: ReminderDays, weekday: number): boolean {
  if (days === 'weekdays') return weekday >= 1 && weekday <= 5
  if (days === 'weekends') return weekday === 0 || weekday === 6
  return true
}

export interface NextReminderOptions {
  /** День последнего показанного уведомления: второе за тот же день не назначаем. */
  lastNotified?: string | null
  /** Выполнена ли дневная цель на указанный день: тогда напоминание за этот день пропускаем. */
  goalMet?: (dayKey: string) => boolean
  /** Сколько дней вперёд искать (по умолчанию 7 — хватает на любой набор дней недели). */
  horizonDays?: number
}

/**
 * Ближайшее время напоминания строго после now по местным часам.
 * null — напоминания выключены, время в тихом окне (22:00–08:00), нет подходящего дня
 * или на все найденные дни цель уже выполнена либо уведомление уже показано.
 * Переход через полночь и смену дня считается календарным сдвигом даты: в дни перевода
 * часов сутки длятся 23 или 25 часов, поэтому миллисекунды не прибавляем.
 */
export function nextReminderAt(
  settings: ReminderSettings,
  now: number = Date.now(),
  opts: NextReminderOptions = {},
): number | null {
  if (!settings.enabled) return null
  const time = parseReminderTime(settings.time)
  if (!time) return null
  if (isQuietTime(settings.time)) return null
  const days = isReminderDays(settings.days) ? settings.days : DEFAULT_REMINDERS.days
  const horizon = Math.max(1, Math.min(14, Math.trunc(opts.horizonDays ?? 7)))
  const base = new Date(now)
  const last = opts.lastNotified ?? null
  for (let offset = 0; offset <= horizon; offset += 1) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, time.hours, time.minutes, 0, 0)
    const at = day.getTime()
    if (at <= now) continue
    if (!dayAllowed(days, day.getDay())) continue
    const key = todayKey(at)
    if (last === key) continue
    if (opts.goalMet?.(key)) continue
    return at
  }
  return null
}
