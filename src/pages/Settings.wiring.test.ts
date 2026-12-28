import { isValidElement, type ChangeEvent, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ICS_FILE_NAME } from '@/lib/ics'
import { REMINDERS_CHANGED_EVENT, REMINDERS_KEY } from '@/lib/reminders'
import { blankState } from '@/lib/store'
import type { AppState } from '@/lib/types'
import {
  InstallSection,
  RemindersSection,
  SettingsPage,
  type InstallSectionProps,
  type RemindersSectionProps,
} from './Settings'

// Установка приложения, PWA, скачивание и хранилище подменяются: проверяем, что страница
// передаёт разделам живые обработчики, а не no-op, и что эти обработчики доходят до store.
const mocks = vi.hoisted(() => ({
  downloadText: vi.fn(),
  promptInstall: vi.fn(async () => {}),
  pwa: { updateReady: false, updating: false, installVisible: false, installAvailable: false },
  state: null as import('@/lib/types').AppState | null,
}))

// Страница использует хуки; подменяем их заглушками и вызываем SettingsPage как обычную
// функцию, чтобы получить дерево элементов и её props-обработчики без DOM и без разбора
// текста исходника (устойчиво к переносу строк и переформатированию JSX).
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) => [
      typeof initial === 'function' ? (initial as () => unknown)() : initial,
      vi.fn(),
    ],
    useEffect: () => {},
    useRef: (initial: unknown) => ({ current: initial }),
    useSyncExternalStore: (
      _subscribe: unknown,
      getSnapshot: () => unknown,
      getServerSnapshot?: () => unknown,
    ) => (getServerSnapshot ?? getSnapshot)(),
  }
})

vi.mock('@/app/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      lang: 'ru' as const,
      t: (key: string, vars?: Record<string, string | number>) => actual.translate('ru', key, vars),
      plural: (n: number, key: string, vars?: Record<string, string | number>) =>
        actual.plural('ru', n, key, vars),
    }),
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

vi.mock('@/components/download', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/download')>()
  return { ...actual, downloadText: mocks.downloadText }
})

vi.mock('@/pwa/controller', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pwa/controller')>()
  return {
    ...actual,
    promptInstall: mocks.promptInstall,
    subscribePwaState: () => () => {},
    getPwaState: () => mocks.pwa,
  }
})

vi.mock('@/lib/audio', () => ({
  useSoundPrefs: () => ({ enabled: true, rate: 1, setEnabled: () => {}, setRate: () => {} }),
}))

const DEFAULT_REMINDERS = { enabled: false, time: '19:00', days: 'daily' }

/** Все элементы React-дерева страницы: позволяет найти разделы и их props. */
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

function memoryStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

interface TreeOptions {
  reminders?: Partial<typeof DEFAULT_REMINDERS>
  pwa?: Partial<typeof mocks.pwa>
  state?: AppState
  /** Разрешение уведомлений на момент открытия страницы (по умолчанию granted). */
  notificationPermission?: NotificationPermission
  /** Ответ браузера на запрос разрешения (по умолчанию granted). */
  requestPermission?: () => Promise<NotificationPermission>
}

/** Дерево элементов SettingsPage в подменённом окружении браузера. */
function renderPageTree(options: TreeOptions = {}) {
  const reminders = { ...DEFAULT_REMINDERS, ...(options.reminders ?? {}) }
  const storage = memoryStorage({ [REMINDERS_KEY]: JSON.stringify(reminders) })
  const dispatchEvent = vi.fn()
  const requestPermission = vi.fn(options.requestPermission ?? (async () => 'granted'))
  const notification = {
    permission: options.notificationPermission ?? 'granted',
    requestPermission,
  }
  vi.stubGlobal('window', {
    localStorage: storage,
    Notification: notification,
    matchMedia: () => ({ matches: false }),
    dispatchEvent,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('navigator', {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    maxTouchPoints: 0,
  })
  mocks.state = options.state ?? blankState()
  Object.assign(
    mocks.pwa,
    { updateReady: false, updating: false, installVisible: false, installAvailable: false },
    options.pwa,
  )
  const elements = collect(SettingsPage())
  return {
    storage,
    dispatchEvent,
    requestPermission,
    remindersSection: elements.find((el) => el.type === RemindersSection),
    installSection: elements.find((el) => el.type === InstallSection),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  mocks.state = null
})

describe('настройки: проводка обработчиков страницы к разделам (дерево элементов)', () => {
  it('RemindersSection получает живой обработчик смены дней: настройки пишутся в хранилище', () => {
    const { remindersSection, storage, dispatchEvent } = renderPageTree()
    expect(remindersSection, 'RemindersSection на странице').toBeDefined()
    const props = remindersSection!.props as RemindersSectionProps
    expect(props.reminders).toEqual(DEFAULT_REMINDERS)
    expect(typeof props.onDaysChange).toBe('function')

    props.onDaysChange('weekdays')

    expect(JSON.parse(storage.getItem(REMINDERS_KEY) ?? 'null')).toEqual({
      ...DEFAULT_REMINDERS,
      days: 'weekdays',
    })
    expect(dispatchEvent.mock.calls.some(([event]) => (event as Event).type === REMINDERS_CHANGED_EVENT)).toBe(
      true,
    )
  })

  it('RemindersSection получает живой обработчик времени: новое время напоминания сохраняется и шлёт событие', () => {
    const { remindersSection, storage, dispatchEvent } = renderPageTree()
    const props = remindersSection!.props as RemindersSectionProps
    expect(typeof props.onTimeChange).toBe('function')

    props.onTimeChange({ target: { value: '08:30' } } as ChangeEvent<HTMLInputElement>)

    expect(JSON.parse(storage.getItem(REMINDERS_KEY) ?? 'null')).toEqual({
      ...DEFAULT_REMINDERS,
      time: '08:30',
    })
    expect(dispatchEvent.mock.calls.some(([event]) => (event as Event).type === REMINDERS_CHANGED_EVENT)).toBe(
      true,
    )
  })

  it('RemindersSection получает живой обработчик календаря: файл .ics собирается и скачивается', () => {
    const { remindersSection } = renderPageTree()
    const props = remindersSection!.props as RemindersSectionProps
    expect(typeof props.onCalendar).toBe('function')

    props.onCalendar()

    expect(mocks.downloadText).toHaveBeenCalledTimes(1)
    const [ics, fileName, mime] = mocks.downloadText.mock.calls[0] as [string, string, string]
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('FREQ=DAILY')
    expect(fileName).toBe(ICS_FILE_NAME)
    expect(mime).toBe('text/calendar;charset=utf-8')
  })

  it('RemindersSection: при уже выданном разрешении включает напоминание без запроса и сохраняет его', async () => {
    const { remindersSection, storage, dispatchEvent, requestPermission } = renderPageTree()
    const props = remindersSection!.props as RemindersSectionProps
    expect(typeof props.onToggle).toBe('function')

    props.onToggle(true)

    await vi.waitFor(() => {
      expect(JSON.parse(storage.getItem(REMINDERS_KEY) ?? 'null')).toEqual({
        ...DEFAULT_REMINDERS,
        enabled: true,
      })
    })
    expect(requestPermission).not.toHaveBeenCalled()
    expect(dispatchEvent.mock.calls.some(([event]) => (event as Event).type === REMINDERS_CHANGED_EVENT)).toBe(
      true,
    )
  })

  it('RemindersSection: при разрешении default запрашивает его и сохраняет напоминание по результату запроса', async () => {
    const { remindersSection, storage, dispatchEvent, requestPermission } = renderPageTree({
      notificationPermission: 'default',
    })
    const props = remindersSection!.props as RemindersSectionProps

    props.onToggle(true)

    await vi.waitFor(() => {
      expect(JSON.parse(storage.getItem(REMINDERS_KEY) ?? 'null')).toEqual({
        ...DEFAULT_REMINDERS,
        enabled: true,
      })
    })
    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(dispatchEvent.mock.calls.some(([event]) => (event as Event).type === REMINDERS_CHANGED_EVENT)).toBe(
      true,
    )
  })

  it('InstallSection получает вычисленное состояние установки: кнопка при предложении браузера, скрыт без него', () => {
    const withPrompt = renderPageTree({ pwa: { installAvailable: true } })
    expect(withPrompt.installSection, 'InstallSection при предложении браузера').toBeDefined()
    expect((withPrompt.installSection!.props as InstallSectionProps).state).toBe('button')

    const withoutPrompt = renderPageTree()
    expect(withoutPrompt.installSection, 'InstallSection без предложения').toBeDefined()
    expect((withoutPrompt.installSection!.props as InstallSectionProps).state).toBe('hidden')
  })
})
