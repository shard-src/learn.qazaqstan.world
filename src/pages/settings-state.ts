// Чистые решения страницы «Настройки»: что показать в блоке установки и в разделе
// напоминаний, что сохранить и скачать по действию пользователя. Без React и DOM:
// время, тексты и скачивание передаются явно — поведение проверяется тестами.

import { downloadText } from '@/components/download'
import { ICS_FILE_NAME, buildReminderIcs } from '@/lib/ics'
import { isQuietTime, nextReminderAt, type ReminderSettings } from '@/lib/reminders'

export interface Notice {
  kind: 'ok' | 'error'
  text: string
}

export type InstallBlockState = 'button' | 'ios-hint' | 'hidden'

/**
 * Что показать в блоке «Приложение на устройстве»: кнопку при отложенном предложении
 * браузера, подсказку про меню Safari на iOS или ничего. Установленное приложение (standalone)
 * и браузеры без предложения блок не показывают — не обещаем того, что браузер не умеет.
 * Отложенное предложение браузера приоритетнее подсказки iOS: если браузер умеет
 * устанавливать приложение сам, показываем кнопку.
 */
export function installBlockState(input: {
  installAvailable: boolean
  standalone: boolean
  iosSafari: boolean
}): InstallBlockState {
  if (input.standalone) return 'hidden'
  if (input.installAvailable) return 'button'
  if (input.iosSafari) return 'ios-hint'
  return 'hidden'
}

export type AskResult = 'denied' | 'dismissed' | null

export interface RemindersViewInput {
  supported: boolean
  permission: NotificationPermission | 'unsupported'
  askResult: AskResult
  reminders: ReminderSettings
}

export interface RemindersView {
  /** Время в тихом окне 22:00–08:00. */
  quiet: boolean
  /** Кнопка календаря недоступна в тихие часы. */
  calendarDisabled: boolean
  /** Блок уведомления в браузере виден, только если Notification поддерживается. */
  browserVisible: boolean
  /** Переключатель включён, только если напоминание включено и разрешение выдано. */
  notificationOn: boolean
  /** Предупреждение под переключателем: запрет браузера или отказ в запросе. */
  alert: 'denied' | 'dismissed' | null
}

/** Состояние раздела напоминаний: тихие часы, доступность переключателя и предупреждения. */
export function remindersView(input: RemindersViewInput): RemindersView {
  const quiet = isQuietTime(input.reminders.time)
  const notificationOn = input.reminders.enabled && input.permission === 'granted'
  const blocked =
    input.permission === 'denied' ||
    (input.permission !== 'granted' && (input.askResult === 'dismissed' || input.reminders.enabled))
  const alert = blocked ? (input.permission === 'denied' ? 'denied' : 'dismissed') : null
  return {
    quiet,
    calendarDisabled: quiet,
    browserVisible: input.supported,
    notificationOn,
    alert,
  }
}

/** Ближайшее уведомление для подсказки: учитывает цель дня, тихие часы и сегодняшнюю отметку. */
export function nextReminderHint(input: {
  reminders: ReminderSettings
  notificationOn: boolean
  quiet: boolean
  now: number
  today: string
  lastNotified: string | null
  goalDone: boolean
}): number | null {
  if (!input.notificationOn || input.quiet) return null
  return nextReminderAt(input.reminders, input.now, {
    lastNotified: input.lastNotified,
    goalMet: (key) => key === input.today && input.goalDone,
  })
}

/** Изменение времени: пустое или недописанное время не сохраняем — поле вернётся к прежнему. */
export function reminderTimeChange(reminders: ReminderSettings, value: string): ReminderSettings | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null
  return { ...reminders, time: value }
}

export interface NotificationToggleInput {
  supported: boolean
  checked: boolean
  readPermission: () => NotificationPermission
  requestPermission: () => Promise<NotificationPermission>
}

export interface NotificationToggleOutcome {
  enabled: boolean
  askResult: AskResult
  /** Новое разрешение; undefined — разрешение не менялось (выключение). */
  permission?: NotificationPermission
}

/**
 * Решение по переключателю уведомлений: при включении спрашивает разрешение, только
 * если оно ещё не выдано; без разрешения напоминание не включаем и показываем причину.
 */
export async function resolveNotificationToggle(
  input: NotificationToggleInput,
): Promise<NotificationToggleOutcome | null> {
  if (!input.supported) return null
  if (!input.checked) return { enabled: false, askResult: null }
  let result = input.readPermission()
  if (result === 'default') {
    try {
      result = await input.requestPermission()
    } catch {
      result = input.readPermission()
    }
  }
  if (result === 'granted') return { enabled: true, askResult: null, permission: 'granted' }
  return {
    enabled: false,
    askResult: result === 'denied' ? 'denied' : 'dismissed',
    permission: result,
  }
}

export type CalendarBuild = typeof buildReminderIcs
export type CalendarDownload = typeof downloadText

export interface CalendarReminderInput {
  reminders: ReminderSettings
  now: number
  title: string
  description: string
  failedText: string
  downloadedText: string
}

export interface CalendarReminderDeps {
  buildIcs?: CalendarBuild
  download?: CalendarDownload
}

/**
 * Сборка и скачивание файла календаря с напоминанием за 10 минут. В тихие часы
 * и при невалидном времени файл не собирается: показываем ошибку, download не вызываем.
 */
export function calendarReminderNotice(
  input: CalendarReminderInput,
  deps: CalendarReminderDeps = {},
): Notice {
  const buildIcs = deps.buildIcs ?? buildReminderIcs
  const download = deps.download ?? downloadText
  const ics = buildIcs(
    { ...input.reminders, enabled: true },
    { title: input.title, description: input.description, now: input.now },
  )
  if (!ics) return { kind: 'error', text: input.failedText }
  download(ics, ICS_FILE_NAME, 'text/calendar;charset=utf-8')
  return { kind: 'ok', text: input.downloadedText }
}
