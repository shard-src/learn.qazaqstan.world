import { describe, expect, it, vi } from 'vitest'
import { ICS_FILE_NAME, buildReminderIcs } from '@/lib/ics'
import { REMINDERS_KEY, type ReminderSettings } from '@/lib/reminders'
import {
  calendarReminderNotice,
  installBlockState,
  nextReminderHint,
  reminderTimeChange,
  remindersView,
  resolveNotificationToggle,
  type InstallBlockState,
} from './settings-state'

/** Локальный полдень понедельника 5 января 2026: стабильная дата для расчёта ближайшего напоминания. */
const MONDAY_NOON = new Date(2026, 0, 5, 12, 0, 0, 0).getTime()
const TUESDAY_NOON = new Date(2026, 0, 6, 12, 0, 0, 0).getTime()
const BASE_REMINDERS: ReminderSettings = { enabled: false, time: '19:00', days: 'daily' }

describe('installBlockState: полная таблица состояний блока установки', () => {
  const cases: Array<[string, boolean, boolean, boolean, InstallBlockState]> = [
    ['предложение браузера есть — кнопка установки', true, false, false, 'button'],
    // M8: если браузер умеет устанавливать приложение сам, кнопка важнее подсказки iOS.
    ['предложение браузера и iOS Safari одновременно — кнопка, не подсказка', true, false, true, 'button'],
    ['предложения нет, iOS Safari — подсказка про меню Safari', false, false, true, 'ios-hint'],
    ['ни предложения, ни iOS — блок скрыт', false, false, false, 'hidden'],
    ['установлено (standalone) — блок скрыт при любых флагах', true, true, false, 'hidden'],
    ['установлено и подсказка iOS — всё равно скрыт', false, true, true, 'hidden'],
    ['установлено, предложение и подсказка — скрыт', true, true, true, 'hidden'],
    ['установлено, только подсказка — скрыт', false, true, false, 'hidden'],
  ]
  for (const [label, installAvailable, standalone, iosSafari, expected] of cases) {
    it(label, () => {
      expect(installBlockState({ installAvailable, standalone, iosSafari })).toBe(expected)
    })
  }
})

describe('remindersView: что показать в разделе напоминаний', () => {
  const view = (overrides: Partial<Parameters<typeof remindersView>[0]>) =>
    remindersView({
      supported: true,
      permission: 'default',
      askResult: null,
      reminders: BASE_REMINDERS,
      ...overrides,
    })

  it('блок уведомления в браузере виден только при поддержке Notification', () => {
    expect(view({ supported: true }).browserVisible).toBe(true)
    expect(view({ supported: false }).browserVisible).toBe(false)
  })

  it('тихие часы 22:00–08:00 делают кнопку календаря недоступной, днём — нет', () => {
    for (const time of ['22:00', '23:30', '00:00', '07:59']) {
      const v = view({ reminders: { ...BASE_REMINDERS, time } })
      expect(v.quiet, time).toBe(true)
      expect(v.calendarDisabled, time).toBe(true)
    }
    for (const time of ['08:00', '12:00', '19:00', '21:59']) {
      const v = view({ reminders: { ...BASE_REMINDERS, time } })
      expect(v.quiet, time).toBe(false)
      expect(v.calendarDisabled, time).toBe(false)
    }
  })

  it('переключатель включён, только когда напоминание включено и разрешение выдано', () => {
    const enabled = { ...BASE_REMINDERS, enabled: true }
    expect(view({ reminders: enabled, permission: 'granted' }).notificationOn).toBe(true)
    expect(view({ reminders: enabled, permission: 'denied' }).notificationOn).toBe(false)
    expect(view({ reminders: enabled, permission: 'default' }).notificationOn).toBe(false)
    expect(view({ reminders: BASE_REMINDERS, permission: 'granted' }).notificationOn).toBe(false)
  })

  it('запрет браузера показывает предупреждение denied, отказ в запросе — dismissed', () => {
    expect(view({ permission: 'denied' }).alert).toBe('denied')
    expect(view({ permission: 'denied', askResult: 'dismissed' }).alert).toBe('denied')
    expect(view({ permission: 'default', askResult: 'dismissed' }).alert).toBe('dismissed')
    expect(view({ permission: 'default', reminders: { ...BASE_REMINDERS, enabled: true } }).alert).toBe('dismissed')
    expect(view({ permission: 'default', askResult: null }).alert).toBeNull()
    expect(view({ permission: 'granted', askResult: 'dismissed' }).alert).toBeNull()
    expect(view({ permission: 'granted', reminders: { ...BASE_REMINDERS, enabled: true } }).alert).toBeNull()
  })
})

describe('nextReminderHint: строка «Следующее напоминание»', () => {
  const input = (overrides: Partial<Parameters<typeof nextReminderHint>[0]> = {}) => ({
    reminders: { ...BASE_REMINDERS, enabled: true },
    notificationOn: true,
    quiet: false,
    now: MONDAY_NOON,
    today: '2026-01-05',
    lastNotified: null as string | null,
    goalDone: false,
    ...overrides,
  })

  it('выключенное уведомление или тихие часы — подсказки нет', () => {
    expect(nextReminderHint(input({ notificationOn: false }))).toBeNull()
    expect(nextReminderHint(input({ quiet: true }))).toBeNull()
  })

  it('валидное время — ближайшее срабатывание сегодня', () => {
    expect(nextReminderHint(input())).toBe(new Date(2026, 0, 5, 19, 0, 0, 0).getTime())
  })

  it('цель дня выполнена — сегодня пропускаем, переносим на завтра', () => {
    expect(nextReminderHint(input({ goalDone: true }))).toBe(new Date(2026, 0, 6, 19, 0, 0, 0).getTime())
  })

  it('сегодняшняя отметка о показе — тоже перенос на завтра', () => {
    expect(nextReminderHint(input({ lastNotified: '2026-01-05' }))).toBe(
      new Date(2026, 0, 6, 19, 0, 0, 0).getTime(),
    )
    // Чужая отметка (вчера) сегодняшнее напоминание не отменяет.
    expect(nextReminderHint(input({ lastNotified: '2026-01-04' }))).toBe(
      new Date(2026, 0, 5, 19, 0, 0, 0).getTime(),
    )
  })

  it('напоминание выключено — nextReminderAt не назначает время', () => {
    expect(nextReminderHint(input({ reminders: { ...BASE_REMINDERS, enabled: false } }))).toBeNull()
  })

  it('полдень до вечернего времени — сегодня, после 19:00 — завтра', () => {
    expect(nextReminderHint(input({ now: TUESDAY_NOON, today: '2026-01-06' }))).toBe(
      new Date(2026, 0, 6, 19, 0, 0, 0).getTime(),
    )
    expect(nextReminderHint(input({ now: new Date(2026, 0, 5, 21, 0).getTime() }))).toBe(
      new Date(2026, 0, 6, 19, 0, 0, 0).getTime(),
    )
  })
})

describe('reminderTimeChange: сохранение времени напоминания', () => {
  it('валидное ЧЧ:ММ обновляет только время, не меняя остальные поля', () => {
    const source: ReminderSettings = { enabled: true, time: '19:00', days: 'weekdays' }
    expect(reminderTimeChange(source, '09:30')).toEqual({ enabled: true, time: '09:30', days: 'weekdays' })
    expect(source.time).toBe('19:00')
    expect(reminderTimeChange(source, '23:59')?.time).toBe('23:59')
    expect(reminderTimeChange(source, '00:00')?.time).toBe('00:00')
  })

  it('пустое, недописанное или невозможное время не сохраняется', () => {
    for (const value of ['', '9:30', '24:00', '23:60', '12:5', 'abc', '19:00:00']) {
      expect(reminderTimeChange(BASE_REMINDERS, value), value).toBeNull()
    }
  })
})

describe('resolveNotificationToggle: переключатель уведомлений', () => {
  it('без поддержки Notification переключатель ничего не делает', async () => {
    const readPermission = vi.fn(() => 'default' as NotificationPermission)
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission)
    await expect(
      resolveNotificationToggle({ supported: false, checked: true, readPermission, requestPermission }),
    ).resolves.toBeNull()
    expect(readPermission).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('выключение снимает enabled, не спрашивая разрешение и не меняя его', async () => {
    const readPermission = vi.fn(() => 'granted' as NotificationPermission)
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission)
    await expect(
      resolveNotificationToggle({ supported: true, checked: false, readPermission, requestPermission }),
    ).resolves.toEqual({ enabled: false, askResult: null })
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('разрешение уже выдано — включает без запроса', async () => {
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission)
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission: () => 'granted',
        requestPermission,
      }),
    ).resolves.toEqual({ enabled: true, askResult: null, permission: 'granted' })
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('разрешение запрещено — не включает и показывает причину denied', async () => {
    const requestPermission = vi.fn(async () => 'denied' as NotificationPermission)
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission: () => 'denied',
        requestPermission,
      }),
    ).resolves.toEqual({ enabled: false, askResult: 'denied', permission: 'denied' })
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('разрешение default — запрашивает; согласие включает уведомление', async () => {
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission)
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission: () => 'default',
        requestPermission,
      }),
    ).resolves.toEqual({ enabled: true, askResult: null, permission: 'granted' })
    expect(requestPermission).toHaveBeenCalledTimes(1)
  })

  it('в запросе отказали или закрыли его — не включает, причина denied или dismissed', async () => {
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission: () => 'default',
        requestPermission: async () => 'denied',
      }),
    ).resolves.toEqual({ enabled: false, askResult: 'denied', permission: 'denied' })
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission: () => 'default',
        requestPermission: async () => 'default',
      }),
    ).resolves.toEqual({ enabled: false, askResult: 'dismissed', permission: 'default' })
  })

  it('ошибка запроса разрешения не включает уведомление и перечитывает разрешение', async () => {
    const readPermission = vi
      .fn<() => NotificationPermission>()
      .mockReturnValueOnce('default')
      .mockReturnValueOnce('denied')
    await expect(
      resolveNotificationToggle({
        supported: true,
        checked: true,
        readPermission,
        requestPermission: async () => {
          throw new Error('no prompt')
        },
      }),
    ).resolves.toEqual({ enabled: false, askResult: 'denied', permission: 'denied' })
    expect(readPermission).toHaveBeenCalledTimes(2)
  })
})

describe('calendarReminderNotice: сборка и скачивание файла календаря', () => {
  const baseInput = {
    reminders: BASE_REMINDERS,
    now: MONDAY_NOON,
    title: 'Казахский: позаниматься',
    description: 'Описание события',
    failedText: 'Не удалось собрать файл',
    downloadedText: 'Файл скачан',
  }

  it('валидное время днём: файл собирается и скачивается с RRULE и VALARM -PT10M, показывается успех', () => {
    const download = vi.fn()
    const notice = calendarReminderNotice(baseInput, { download })
    expect(notice).toEqual({ kind: 'ok', text: 'Файл скачан' })
    expect(download).toHaveBeenCalledTimes(1)
    const [text, fileName, mime] = download.mock.calls[0] as [string, string, string]
    expect(fileName).toBe(ICS_FILE_NAME)
    expect(mime).toBe('text/calendar;charset=utf-8')
    expect(text).toContain('BEGIN:VCALENDAR')
    expect(text).toContain('RRULE:FREQ=DAILY')
    expect(text).toContain('TRIGGER:-PT10M')
    expect(text).toContain('BEGIN:VALARM')
    expect(text).toContain('SUMMARY:Казахский: позаниматься')
    // Календарное напоминание не зависит от enabled: в buildReminderIcs уходит enabled: true.
    expect(text).toContain('DTSTART:20260105T190000')
  })

  it('выбранные дни недели попадают в RRULE', () => {
    const download = vi.fn()
    const notice = calendarReminderNotice(
      { ...baseInput, reminders: { ...BASE_REMINDERS, days: 'weekdays' } },
      { download },
    )
    expect(notice.kind).toBe('ok')
    expect(download.mock.calls[0]?.[0]).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')
    expect(download.mock.calls[0]?.[0]).toContain('TRIGGER:-PT10M')
  })

  it('тихие часы: файл не собирается и не скачивается, показывается ошибка', () => {
    const download = vi.fn()
    const buildIcs = vi.fn(buildReminderIcs)
    const notice = calendarReminderNotice(
      { ...baseInput, reminders: { ...BASE_REMINDERS, time: '23:00' } },
      { download, buildIcs },
    )
    expect(notice).toEqual({ kind: 'error', text: 'Не удалось собрать файл' })
    expect(buildIcs).toHaveBeenCalledTimes(1)
    expect(buildIcs.mock.results[0]?.value).toBeNull()
    expect(download).not.toHaveBeenCalled()
  })

  it('невалидное или пустое время: файла нет, показывается ошибка', () => {
    for (const time of ['', '25:00']) {
      const download = vi.fn()
      const notice = calendarReminderNotice({ ...baseInput, reminders: { ...BASE_REMINDERS, time } }, { download })
      expect(notice, time).toEqual({ kind: 'error', text: 'Не удалось собрать файл' })
      expect(download, time).not.toHaveBeenCalled()
    }
  })

  it('в сборщик уходит enabled: true и переданные тексты, время и uid не подменяются', () => {
    const buildIcs = vi.fn(() => null)
    const download = vi.fn()
    calendarReminderNotice(
      { ...baseInput, reminders: { enabled: false, time: '09:30', days: 'weekends' } },
      { buildIcs, download },
    )
    expect(buildIcs).toHaveBeenCalledTimes(1)
    expect(buildIcs).toHaveBeenCalledWith(
      { enabled: true, time: '09:30', days: 'weekends' },
      { title: baseInput.title, description: baseInput.description, now: MONDAY_NOON },
    )
    expect(download).not.toHaveBeenCalled()
  })
})

// Ключ напоминаний берём из настоящего модуля: настройки хранятся отдельно от прогресса.
it('настройки напоминаний хранятся в отдельном ключе localStorage', () => {
  expect(REMINDERS_KEY).not.toBe('kazakh-trainer-v1')
})
