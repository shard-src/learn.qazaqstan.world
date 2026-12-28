import { createElement as h, isValidElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate, type Vars } from '@/app/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RadioGroup } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { settings as settingsMessages } from '@/i18n/settings'
import { REMINDERS_KEY, type ReminderSettings } from '@/lib/reminders'
import { blankState, todayKey } from '@/lib/store'
import type { AppState } from '@/lib/types'
import { InstallSection, RemindersSection, SettingsPage, type RemindersSectionProps } from './Settings'
import { remindersView } from './settings-state'

// Установка приложения и состояние PWA подменяются в тестах: проверяем разметку и обработчики
// страницы, не поднимая service worker и системный диалог установки.
const mocks = vi.hoisted(() => ({
  promptInstall: vi.fn(async () => {}),
  pwa: { updateReady: false, updating: false, installVisible: false, installAvailable: false },
  state: null as import('@/lib/types').AppState | null,
}))

vi.mock('@/pwa/controller', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pwa/controller')>()
  return {
    ...actual,
    promptInstall: mocks.promptInstall,
    subscribePwaState: () => () => {},
    getPwaState: () => mocks.pwa,
  }
})

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({
      state: mocks.state ?? blankState(),
      update: () => {},
      setLang: () => {},
      setTheme: () => {},
      reset: () => 'ok',
      importState: () => 'ok',
      restoreBackup: () => 'ok',
    }),
  }
})

vi.mock('@/lib/audio', () => ({
  useSoundPrefs: () => ({ enabled: true, rate: 1, setEnabled: () => {}, setRate: () => {} }),
}))

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'

const tFor = (lang: 'ru' | 'en') => (key: string, vars?: Vars) => translate(lang, key, vars)

/** Все элементы React-дерева компонента без хуков — чтобы найти кнопку/переключатель и вызвать их обработчик. */
function collect(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out)
    return out
  }
  if (!isValidElement(node)) return out
  out.push(node)
  const props = node.props as { children?: unknown } | null
  if (props && props.children !== undefined) collect(props.children, out)
  return out
}

/** Открывающий тег button, внутри которого есть подпись: проверка disabled без привязки к классам. */
function buttonOpeningTag(html: string, label: string): string {
  const at = html.indexOf(label)
  expect(at, 'подпись кнопки не найдена: ' + label).toBeGreaterThanOrEqual(0)
  const open = html.lastIndexOf('<button', at)
  expect(open, 'кнопка для подписи не найдена: ' + label).toBeGreaterThanOrEqual(0)
  return html.slice(open, html.indexOf('>', open) + 1)
}

/** Атрибут disabled у кнопки (не путать с классами disabled:pointer-events-none). */
function isButtonDisabled(openingTag: string): boolean {
  return /\sdisabled(?:=""|\s|>)/.test(openingTag)
}

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  mocks.pwa.installAvailable = false
  mocks.state = null
})

describe('настройки: блок установки приложения (рендер и обработчик)', () => {
  const t = tFor('ru')

  it('состояние «кнопка»: заголовок, описание и кнопка установки, без подсказки iOS', () => {
    const html = renderToStaticMarkup(h(InstallSection, { t, state: 'button' }))
    expect(html).toContain('id="settings-install-title"')
    expect(html).toContain(translate('ru', 'settings.install.title'))
    expect(html).toContain(translate('ru', 'settings.install.lead'))
    expect(html).toContain(translate('ru', 'settings.install.action'))
    expect(html).not.toContain(translate('ru', 'settings.install.iosHint'))
    expect(isButtonDisabled(buttonOpeningTag(html, translate('ru', 'settings.install.action')))).toBe(false)
  })

  it('состояние «ios-hint»: подсказка про меню Safari и ни одной кнопки установки', () => {
    const html = renderToStaticMarkup(h(InstallSection, { t, state: 'ios-hint' }))
    expect(html).toContain('id="settings-install-title"')
    expect(html).toContain(translate('ru', 'settings.install.iosHint'))
    expect(html).not.toContain(translate('ru', 'settings.install.action'))
    expect(html).not.toContain(translate('ru', 'settings.install.lead'))
    expect(html).not.toContain('<button')
  })

  it('состояние «hidden»: блок не рендерится вовсе', () => {
    expect(renderToStaticMarkup(h(InstallSection, { t, state: 'hidden' }))).toBe('')
  })

  it('кнопка установки вызывает promptInstall', () => {
    const buttons = collect(InstallSection({ t, state: 'button' })).filter((el) => el.type === Button)
    expect(buttons).toHaveLength(1)
    ;(buttons[0]?.props as { onClick: () => void }).onClick()
    expect(mocks.promptInstall).toHaveBeenCalledTimes(1)
  })

  it('английская разметка: подсказка и кнопка — на английском', () => {
    const ruHint = renderToStaticMarkup(h(InstallSection, { t, state: 'ios-hint' }))
    const enHint = renderToStaticMarkup(h(InstallSection, { t: tFor('en'), state: 'ios-hint' }))
    expect(enHint).toContain(settingsMessages['settings.install.iosHint'].en)
    expect(enHint).not.toContain(settingsMessages['settings.install.iosHint'].ru)
    expect(ruHint).toContain(settingsMessages['settings.install.iosHint'].ru)
    const enButton = renderToStaticMarkup(h(InstallSection, { t: tFor('en'), state: 'button' }))
    expect(enButton).toContain(settingsMessages['settings.install.action'].en)
    expect(enButton).not.toContain(settingsMessages['settings.install.action'].ru)
  })
})

describe('настройки: раздел напоминаний (рендер и обработчики)', () => {
  const reminders: ReminderSettings = { enabled: false, time: '19:00', days: 'daily' }

  function props(overrides: Partial<RemindersSectionProps> = {}): RemindersSectionProps {
    const current = overrides.reminders ?? reminders
    const base: RemindersSectionProps = {
      t: tFor('ru'),
      reminders: current,
      view: remindersView({ supported: true, permission: 'default', askResult: null, reminders: current }),
      nextText: null,
      notice: null,
      onTimeChange: vi.fn(),
      onDaysChange: vi.fn(),
      onCalendar: vi.fn(),
      onToggle: vi.fn(),
    }
    return { ...base, ...overrides }
  }

  const render = (p: RemindersSectionProps) => renderToStaticMarkup(h(RemindersSection, p))
  const calendarLabel = translate('ru', 'settings.reminders.calendar.add')
  const browserTitle = translate('ru', 'settings.reminders.browser.title')

  it('поддержка Notification: переключатель виден, кнопка календаря активна днём', () => {
    const html = render(props())
    expect(html).toContain('id="settings-reminders-title"')
    expect(html).toContain('id="settings-reminders-enabled"')
    expect(html).toContain(browserTitle)
    expect(html).toContain(calendarLabel)
    expect(isButtonDisabled(buttonOpeningTag(html, calendarLabel))).toBe(false)
    expect(html).not.toContain('id="settings-reminders-quiet"')
  })

  it('без поддержки Notification: блока уведомления в браузере и переключателя нет, календарь остаётся', () => {
    const p = props({
      view: remindersView({ supported: false, permission: 'unsupported', askResult: null, reminders }),
    })
    const html = render(p)
    expect(html).not.toContain('id="settings-reminders-enabled"')
    expect(html).not.toContain(browserTitle)
    expect(html).toContain(calendarLabel)
    expect(collect(RemindersSection(p)).filter((el) => el.type === Switch)).toHaveLength(0)
  })

  it('тихие часы 23:00: плашка, кнопка календаря disabled и связана с плашкой', () => {
    const p = props({ reminders: { ...reminders, time: '23:00' } })
    const html = render(p)
    expect(html).toContain('id="settings-reminders-quiet"')
    expect(html).toContain(translate('ru', 'settings.reminders.quiet'))
    expect(html).toContain('aria-describedby="settings-reminders-quiet"')
    expect(isButtonDisabled(buttonOpeningTag(html, calendarLabel))).toBe(true)
    const buttons = collect(RemindersSection(p)).filter((el) => el.type === Button)
    expect((buttons[0]?.props as { disabled?: boolean }).disabled).toBe(true)
  })

  it('дневное время 09:30: плашки нет, кнопка календаря активна', () => {
    const p = props({ reminders: { ...reminders, time: '09:30' } })
    const html = render(p)
    expect(html).not.toContain('id="settings-reminders-quiet"')
    expect(html).not.toContain(translate('ru', 'settings.reminders.quiet'))
    expect(isButtonDisabled(buttonOpeningTag(html, calendarLabel))).toBe(false)
  })

  it('запрет уведомлений: предупреждение denied и переключатель выключен', () => {
    const enabled = { ...reminders, enabled: true }
    const p = props({
      reminders: enabled,
      view: remindersView({ supported: true, permission: 'denied', askResult: null, reminders: enabled }),
    })
    const html = render(p)
    expect(html).toContain('role="alert"')
    expect(html).toContain(translate('ru', 'settings.reminders.browser.denied'))
    expect(html).not.toContain(translate('ru', 'settings.reminders.browser.dismissed'))
    const toggle = collect(RemindersSection(p)).find((el) => el.type === Switch)
    expect((toggle?.props as { checked?: boolean }).checked).toBe(false)
  })

  it('отказ в запросе разрешения: предупреждение dismissed', () => {
    const p = props({
      view: remindersView({ supported: true, permission: 'default', askResult: 'dismissed', reminders }),
    })
    const html = render(p)
    expect(html).toContain('role="alert"')
    expect(html).toContain(translate('ru', 'settings.reminders.browser.dismissed'))
    expect(html).not.toContain(translate('ru', 'settings.reminders.browser.denied'))
  })

  it('переключатель включён только при включённом напоминании и разрешении granted', () => {
    const enabled = { ...reminders, enabled: true }
    const on = props({
      reminders: enabled,
      view: remindersView({ supported: true, permission: 'granted', askResult: null, reminders: enabled }),
    })
    const off = props()
    const toggleOn = collect(RemindersSection(on)).find((el) => el.type === Switch)
    const toggleOff = collect(RemindersSection(off)).find((el) => el.type === Switch)
    expect((toggleOn?.props as { checked?: boolean }).checked).toBe(true)
    expect((toggleOff?.props as { checked?: boolean }).checked).toBe(false)
    expect(render(on)).not.toContain('role="alert"')
  })

  it('строка «Следующее напоминание» показывается только при готовом тексте', () => {
    const withNext = 'Следующее напоминание — пн, 5 янв., 19:00.'
    expect(render(props({ nextText: withNext }))).toContain(withNext)
    expect(render(props({ nextText: null }))).not.toContain('Следующее напоминание')
  })

  it('результат действия (ok/error) показывается в статусной области', () => {
    const ok = render(props({ notice: { kind: 'ok', text: 'Файл напоминания скачан.' } }))
    expect(ok).toContain('role="status"')
    expect(ok).toContain('Файл напоминания скачан.')
    const failed = render(props({ notice: { kind: 'error', text: 'Не удалось собрать файл напоминания.' } }))
    expect(failed).toContain('Не удалось собрать файл напоминания.')
    expect(render(props({ notice: null }))).not.toContain('Файл напоминания скачан.')
  })

  it('обработчики элементов передают действия наружу: календарь, переключатель, время, дни', () => {
    const p = props()
    const elements = collect(RemindersSection(p))
    const calendarButton = elements.find((el) => el.type === Button)
    expect(calendarButton, 'кнопка календаря').toBeDefined()
    ;(calendarButton?.props as { onClick: () => void }).onClick()
    expect(p.onCalendar).toHaveBeenCalledTimes(1)

    const toggle = elements.find((el) => el.type === Switch)
    expect(toggle, 'переключатель уведомлений').toBeDefined()
    ;(toggle?.props as { onCheckedChange: (checked: boolean) => void }).onCheckedChange(true)
    expect(p.onToggle).toHaveBeenCalledWith(true)

    const timeInput = elements.find((el) => el.type === Input)
    expect(timeInput, 'поле времени').toBeDefined()
    const event = { target: { value: '09:30' } }
    ;(timeInput?.props as { onChange: (e: unknown) => void }).onChange(event)
    expect(p.onTimeChange).toHaveBeenCalledWith(event)

    const days = elements.find((el) => el.type === RadioGroup)
    expect(days, 'группа дней').toBeDefined()
    ;(days?.props as { onValueChange: (value: string) => void }).onValueChange('weekdays')
    expect(p.onDaysChange).toHaveBeenCalledWith('weekdays')
  })

  it('английская разметка раздела: те же элементы с английскими текстами', () => {
    const p = props({ t: tFor('en') })
    const html = render(p)
    expect(html).toContain(settingsMessages['settings.reminders.title'].en)
    expect(html).toContain(settingsMessages['settings.reminders.calendar.add'].en)
    expect(html).toContain(settingsMessages['settings.reminders.browser.title'].en)
    expect(html).not.toContain(settingsMessages['settings.reminders.title'].ru)
    expect(html).not.toContain(settingsMessages['settings.reminders.calendar.add'].ru)
  })
})

interface PageOptions {
  lang?: 'ru' | 'en'
  userAgent?: string
  maxTouchPoints?: number
  installAvailable?: boolean
  standalone?: boolean
  /** null — Notification API не поддерживается. */
  notifications?: NotificationPermission | null
  reminders?: Partial<ReminderSettings>
  /** Состояние прогресса страницы; по умолчанию пустое (blankState). */
  state?: AppState
}

/** Рендер всей страницы настроек на сервере: реальные решения и JSX, подменены только окружение и хранилище. */
function renderSettingsPage(options: PageOptions = {}): string {
  const reminders: ReminderSettings = { enabled: false, time: '19:00', days: 'daily', ...options.reminders }
  const storage = memoryStorage({ [REMINDERS_KEY]: JSON.stringify(reminders) })
  const permission = options.notifications === undefined ? 'granted' : options.notifications
  const notification = permission === null ? null : { permission }
  const win: Record<string, unknown> = {
    localStorage: storage,
    matchMedia: (query: string) => ({
      matches: options.standalone === true && query === '(display-mode: standalone)',
    }),
  }
  if (notification) win.Notification = notification
  vi.stubGlobal('window', win)
  vi.stubGlobal('Notification', notification ?? undefined)
  vi.stubGlobal('navigator', {
    userAgent: options.userAgent ?? ANDROID_CHROME,
    maxTouchPoints: options.maxTouchPoints ?? 0,
  })
  mocks.pwa.installAvailable = options.installAvailable ?? false
  mocks.state = options.state ?? null
  return renderToStaticMarkup(
    h(I18nProvider, { lang: options.lang ?? 'ru', children: h(SettingsPage) }),
  )
}

describe('настройки: порядок разделов и ключи i18n', () => {
  it('отрендеренная страница: Напоминания → Приложение → Основное → Звук → Данные → Восстановление', () => {
    const html = renderSettingsPage({ installAvailable: true, notifications: 'granted' })
    const ids = [
      'settings-reminders-title',
      'settings-install-title',
      'settings-general-title',
      'settings-sound-title',
      'settings-data-title',
      'settings-backup-title',
    ]
    const positions = ids.map((id) => html.indexOf('id="' + id + '"'))
    expect(positions.every((pos) => pos >= 0), 'не найден заголовок раздела настроек').toBe(true)
    for (let i = 0; i < positions.length - 1; i++) {
      expect(positions[i], ids[i] + ' должен идти раньше ' + ids[i + 1]).toBeLessThan(positions[i + 1])
    }
    // Кнопка календаря — выше блока уведомления в браузере.
    const calendar = html.indexOf(translate('ru', 'settings.reminders.calendar.add'))
    const browser = html.indexOf(translate('ru', 'settings.reminders.browser.title'))
    expect(calendar).toBeGreaterThan(0)
    expect(browser).toBeGreaterThan(calendar)
  })

  it('ключи установки, календаря и уведомлений есть на ru и en', () => {
    for (const key of [
      'settings.install.title',
      'settings.install.lead',
      'settings.install.action',
      'settings.install.iosHint',
      'settings.reminders.calendar.add',
      'settings.reminders.calendar.downloaded',
      'settings.reminders.calendar.failed',
      'settings.reminders.browser.title',
      'settings.reminders.browser.denied',
      'settings.reminders.browser.dismissed',
      'settings.reminders.browser.next',
      'settings.reminders.quiet',
    ] as const) {
      expect(settingsMessages[key].ru.length, key + ' (ru)').toBeGreaterThan(0)
      expect(settingsMessages[key].en.length, key + ' (en)').toBeGreaterThan(0)
    }
  })
})

describe('настройки: страница целиком — блок установки', () => {
  it('предложение браузера на iOS Safari: приоритет у кнопки установки, подсказки iOS нет', () => {
    const html = renderSettingsPage({ userAgent: IPHONE_SAFARI, installAvailable: true })
    expect(html).toContain('id="settings-install-title"')
    expect(html).toContain(translate('ru', 'settings.install.action'))
    expect(html).not.toContain(translate('ru', 'settings.install.iosHint'))
  })

  it('iOS Safari без предложения браузера: подсказка про меню Safari, кнопки установки нет', () => {
    const html = renderSettingsPage({ userAgent: IPHONE_SAFARI })
    expect(html).toContain('id="settings-install-title"')
    expect(html).toContain(translate('ru', 'settings.install.iosHint'))
    expect(html).not.toContain(translate('ru', 'settings.install.action'))
  })

  it('Android без предложения и iOS без предложения: блока установки нет', () => {
    expect(renderSettingsPage({ userAgent: ANDROID_CHROME })).not.toContain('id="settings-install-title"')
    expect(renderSettingsPage({ userAgent: ANDROID_CHROME, installAvailable: true })).toContain(
      'id="settings-install-title"',
    )
  })

  it('приложение уже установлено (standalone): блока установки нет даже при предложении браузера', () => {
    const html = renderSettingsPage({ userAgent: ANDROID_CHROME, installAvailable: true, standalone: true })
    expect(html).not.toContain('id="settings-install-title"')
    expect(html).not.toContain(translate('ru', 'settings.install.action'))
  })
})

describe('настройки: страница целиком — напоминания', () => {
  it('Notification поддерживается: переключатель уведомлений и подсказка о следующем напоминании на месте', () => {
    const html = renderSettingsPage({
      notifications: 'granted',
      reminders: { enabled: true, time: '09:30', days: 'daily' },
    })
    expect(html).toContain('id="settings-reminders-enabled"')
    expect(html).toContain(translate('ru', 'settings.reminders.browser.title'))
    expect(html).toContain(translate('ru', 'settings.reminders.browser.label'))
    expect(html).toContain('Следующее напоминание — ')
  })

  it('Notification не поддерживается: переключатель и блок уведомления в браузере не рендерятся', () => {
    const html = renderSettingsPage({ notifications: null, reminders: { enabled: true, time: '09:30' } })
    expect(html).not.toContain('id="settings-reminders-enabled"')
    expect(html).not.toContain(translate('ru', 'settings.reminders.browser.title'))
    expect(html).not.toContain('Следующее напоминание')
    expect(html).toContain(translate('ru', 'settings.reminders.calendar.add'))
  })

  it('уведомления запрещены: страница показывает предупреждение denied, строка «следующее» не выводится', () => {
    const html = renderSettingsPage({
      notifications: 'denied',
      reminders: { enabled: true, time: '09:30' },
    })
    expect(html).toContain('role="alert"')
    expect(html).toContain(translate('ru', 'settings.reminders.browser.denied'))
    expect(html).not.toContain('Следующее напоминание')
  })

  it('тихие часы: плашка, кнопка календаря disabled и строка «следующее» скрыта', () => {
    const html = renderSettingsPage({
      notifications: 'granted',
      reminders: { enabled: true, time: '23:00' },
    })
    expect(html).toContain('id="settings-reminders-quiet"')
    expect(html).toContain(translate('ru', 'settings.reminders.quiet'))
    expect(html).not.toContain('Следующее напоминание')
    expect(
      isButtonDisabled(buttonOpeningTag(html, translate('ru', 'settings.reminders.calendar.add'))),
    ).toBe(true)
  })

  it('дневное время: плашки нет, кнопка календаря активна', () => {
    const html = renderSettingsPage({ reminders: { time: '09:30' } })
    expect(html).not.toContain('id="settings-reminders-quiet"')
    expect(
      isButtonDisabled(buttonOpeningTag(html, translate('ru', 'settings.reminders.calendar.add'))),
    ).toBe(false)
  })

  it('цель дня выполнена: следующее напоминание переносится на завтра', () => {
    // Фиксируем «сейчас» днём: сегодняшнее напоминание ещё впереди, но цель дня уже закрыта.
    const now = new Date(2026, 0, 14, 10, 0, 0).getTime()
    const state = blankState({ goal: 20, days: { [todayKey(now)]: 20 } })
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      const html = renderSettingsPage({
        state,
        notifications: 'granted',
        reminders: { enabled: true, time: '12:00', days: 'daily' },
      })
      const formatNext = (ms: number) =>
        new Intl.DateTimeFormat('ru-RU', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(ms))
      const todayAt = new Date(2026, 0, 14, 12, 0, 0).getTime()
      const tomorrowAt = new Date(2026, 0, 15, 12, 0, 0).getTime()
      expect(html).toContain(
        translate('ru', 'settings.reminders.browser.next', { when: formatNext(tomorrowAt) }),
      )
      expect(html).not.toContain(
        translate('ru', 'settings.reminders.browser.next', { when: formatNext(todayAt) }),
      )
    } finally {
      nowSpy.mockRestore()
    }
  })

  it('английская страница: разделы и кнопки на английском', () => {
    const html = renderSettingsPage({ lang: 'en', userAgent: IPHONE_SAFARI, notifications: 'granted' })
    expect(html).toContain(settingsMessages['settings.reminders.title'].en)
    expect(html).toContain(settingsMessages['settings.reminders.calendar.add'].en)
    expect(html).toContain(settingsMessages['settings.install.iosHint'].en)
    expect(html).not.toContain(settingsMessages['settings.reminders.calendar.add'].ru)
    expect(html).not.toContain(settingsMessages['settings.install.iosHint'].ru)
  })
})
