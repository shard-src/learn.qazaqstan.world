import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  STORE_KEY,
  applyChange,
  blankState,
  loadForBoot,
  loadSnapshot,
  parseImport,
  preserveUnrecognized,
  readRawState,
  restoreBackup as restoreProgress,
  type ActionStatus,
  type BootResult,
  type ChangeInput,
  type ChangeOutcome,
  type RestoreStatus,
} from '@/lib/store'
import type { AppState, Lang, ThemeMode } from '@/lib/types'

/** Язык из параметра адреса ?lang=: принимаются только ru и en (нижний регистр), иначе null. */
export function langFromSearch(search: string): Lang | null {
  const value = new URLSearchParams(search).get('lang')
  return value === 'ru' || value === 'en' ? value : null
}

/** Язык при первом визите: русский для русско- и казахскоязычных браузеров, иначе английский. */
export function detectLang(): Lang {
  if (typeof navigator === 'undefined') return 'ru'
  return /^(ru|kk)\b/i.test(navigator.language || 'ru') ? 'ru' : 'en'
}

const THEME_COLORS = { light: '#f4f7f9', dark: '#0a1016' } as const

/** Ставит тему на <html> и обновляет цвет панели браузера. */
export function applyTheme(mode: ThemeMode): void {
  const dark = mode === 'dark' || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.setAttribute('data-theme', dark ? 'dark' : 'light')
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? THEME_COLORS.dark : THEME_COLORS.light)
}

/** Состояние баннеров сохранения: нераспознанное сохранение, его сырьё и сохранность копии. */
interface LoadNotice {
  unrecognized: boolean
  backupText: string | null
  rawSaved: boolean
}

const EMPTY_NOTICE: LoadNotice = { unrecognized: false, backupText: null, rawSaved: false }

/** Итог действия в статус для интерфейса. */
function statusOf(outcome: ChangeOutcome): ActionStatus {
  if (outcome.backupFailed === true) return 'backup-failed'
  if (outcome.saved) return 'ok'
  return 'save-failed'
}

export interface StoreValue {
  state: AppState
  /** Обновить состояние чистой функцией. */
  update: (fn: (state: AppState) => AppState) => void
  setLang: (lang: Lang) => void
  setTheme: (theme: ThemeMode) => void
  /** Сбросить прогресс; язык и тема остаются. Текущее состояние кладётся в резервную копию. */
  reset: () => ActionStatus
  /** Заменить прогресс из файла экспорта. Бросает Error, если файл не подходит. */
  importState: (text: string) => ActionStatus
  /** Сохранение не распознано: STORE_KEY не перезаписывается до явного startOver. */
  unrecognized: boolean
  /** Сырая строка нераспознанного сохранения для скачивания; иначе null. */
  backupText: string | null
  /** Копия сырья нераспознанного сохранения лежит в отдельном ключе. */
  rawSaved: boolean
  /** Последняя запись прогресса не удалась. */
  saveFailed: boolean
  /** Резервная копия перед импортом/сбросом не создана, действие отменено. */
  backupFailed: boolean
  /** Начать заново поверх нераспознанного сохранения; вызывать только после подтверждения. */
  startOver: () => ActionStatus
  /** Восстановить прогресс из резервной копии (перед импортом или сбросом). */
  restoreBackup: () => RestoreStatus
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  // Старт: читаем сохранение один раз; нераспознанное копируем в отдельный ключ и не трогаем STORE_KEY.
  const [boot] = useState<BootResult>(() => loadForBoot())
  // Первый запуск: язык из ?lang= (ссылки с английских SEO-страниц), иначе из браузера.
  // Сохранённый язык вернувшихся пользователей не перетирается.
  const initialLang: Lang =
    boot.status === 'empty' || boot.status === 'unrecognized'
      ? (langFromSearch(window.location.search) ?? detectLang())
      : boot.state.lang
  const [state, setState] = useState<AppState>(() => ({ ...boot.state, lang: initialLang }))
  const [notice, setNotice] = useState<LoadNotice>({
    unrecognized: boot.status === 'unrecognized',
    backupText: boot.status === 'unrecognized' ? boot.raw : null,
    rawSaved: boot.status === 'unrecognized' ? boot.rawSaved : false,
  })
  const [saveFailed, setSaveFailed] = useState(false)
  const [backupFailed, setBackupFailed] = useState(false)

  // Актуальные значения для действий и слушателя storage: все изменения идут через refs.
  const stateRef = useRef(state)
  const noticeRef = useRef(notice)
  // Ревизия STORE_KEY, которую эта вкладка прочитала или записала последней.
  const [bootRaw] = useState<string | null>(() => readRawState())
  const lastRawRef = useRef<string | null>(bootRaw)

  /** Выполняет действие через чистый планировщик и переносит итог в состояние провайдера. */
  const runChange = useCallback(
    (input: Omit<ChangeInput, 'current' | 'lastRaw' | 'unrecognized' | 'raw' | 'rawSaved'>): ChangeOutcome => {
      const outcome = applyChange({
        ...input,
        current: stateRef.current,
        lastRaw: lastRawRef.current,
        unrecognized: noticeRef.current.unrecognized,
        raw: noticeRef.current.backupText,
        rawSaved: noticeRef.current.rawSaved,
      })
      stateRef.current = outcome.state
      lastRawRef.current = outcome.lastRaw
      setState(outcome.state)
      const nextNotice: LoadNotice = {
        unrecognized: outcome.unrecognized,
        backupText: outcome.unrecognized ? outcome.raw : null,
        rawSaved: outcome.unrecognized ? outcome.rawSaved : false,
      }
      noticeRef.current = nextNotice
      setNotice(nextNotice)
      if (outcome.saved) setSaveFailed(false)
      else if (outcome.saveFailed) setSaveFailed(true)
      if (outcome.backupFailed !== null) setBackupFailed(outcome.backupFailed)
      return outcome
    },
    [],
  )

  // Другая вкладка изменила сохранение: перечитываем его и не сохраняем обратно.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== STORE_KEY) return
      const snapshot = loadSnapshot()
      if (snapshot.status === 'ok') {
        stateRef.current = snapshot.state
        lastRawRef.current = snapshot.raw
        setState(snapshot.state)
        noticeRef.current = EMPTY_NOTICE
        setNotice(EMPTY_NOTICE)
        // Запись другой вкладки удалась — хранилище снова работает.
        setSaveFailed(false)
        return
      }
      if (snapshot.status === 'empty') {
        const blank: AppState = { ...blankState(), lang: stateRef.current.lang, theme: stateRef.current.theme }
        stateRef.current = blank
        lastRawRef.current = readRawState()
        setState(blank)
        noticeRef.current = EMPTY_NOTICE
        setNotice(EMPTY_NOTICE)
        setSaveFailed(false)
        return
      }
      // Другая вкладка записала нераспознанное сохранение: копируем сырьё и показываем баннер.
      const saved = snapshot.raw !== null ? preserveUnrecognized(snapshot.raw) : false
      const blank: AppState = { ...blankState(), lang: detectLang(), theme: stateRef.current.theme }
      stateRef.current = blank
      lastRawRef.current = snapshot.raw
      setState(blank)
      const next: LoadNotice = { unrecognized: true, backupText: snapshot.raw, rawSaved: saved }
      noticeRef.current = next
      setNotice(next)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    applyTheme(state.theme)
    if (state.theme !== 'auto') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('auto')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [state.theme])

  useEffect(() => {
    document.documentElement.setAttribute('lang', state.lang)
  }, [state.lang])

  const update = useCallback(
    (fn: (s: AppState) => AppState) => {
      runChange({ kind: 'edit', edit: fn })
    },
    [runChange],
  )
  const setLang = useCallback(
    (lang: Lang) => {
      runChange({ kind: 'edit', edit: (s) => ({ ...s, lang }) })
    },
    [runChange],
  )
  const setTheme = useCallback(
    (theme: ThemeMode) => {
      runChange({ kind: 'edit', edit: (s) => ({ ...s, theme }) })
    },
    [runChange],
  )
  const reset = useCallback(() => statusOf(runChange({ kind: 'reset' })), [runChange])
  const importState = useCallback(
    (text: string) => {
      const next = parseImport(text)
      // Язык и тема — настройки этого устройства, из файла их не берём.
      return statusOf(runChange({ kind: 'import', imported: next }))
    },
    [runChange],
  )
  const startOver = useCallback(() => statusOf(runChange({ kind: 'startOver' })), [runChange])
  const restoreBackup = useCallback(() => {
    const result = restoreProgress()
    if (result.status === 'ok') {
      const snapshot = loadSnapshot()
      const nextState = snapshot.status === 'ok' ? snapshot.state : result.state
      if (nextState) {
        stateRef.current = nextState
        lastRawRef.current = snapshot.raw
        setState(nextState)
      }
      noticeRef.current = EMPTY_NOTICE
      setNotice(EMPTY_NOTICE)
      setSaveFailed(false)
      setBackupFailed(false)
    }
    return result.status
  }, [])

  const value = useMemo<StoreValue>(
    () => ({
      state,
      update,
      setLang,
      setTheme,
      reset,
      importState,
      unrecognized: notice.unrecognized,
      backupText: notice.backupText,
      rawSaved: notice.rawSaved,
      saveFailed,
      backupFailed,
      startOver,
      restoreBackup,
    }),
    [state, update, setLang, setTheme, reset, importState, notice, saveFailed, backupFailed, startOver, restoreBackup],
  )
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore вызван вне StoreProvider')
  return ctx
}
