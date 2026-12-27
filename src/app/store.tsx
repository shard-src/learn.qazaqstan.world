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
  backupState,
  blankState,
  loadForBoot,
  loadSnapshot,
  parseImport,
  preserveRaw,
  saveState,
  type LoadResult,
} from '@/lib/store'
import type { AppState, Lang, ThemeMode } from '@/lib/types'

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

/** Состояние баннеров сохранения: нераспознанное сохранение и его сырая строка. */
interface LoadNotice {
  unrecognized: boolean
  backupText: string | null
}

export interface StoreValue {
  state: AppState
  /** Обновить состояние чистой функцией. */
  update: (fn: (state: AppState) => AppState) => void
  setLang: (lang: Lang) => void
  setTheme: (theme: ThemeMode) => void
  /** Сбросить прогресс; язык и тема остаются. Текущее состояние кладётся в резервную копию. */
  reset: () => void
  /** Заменить прогресс из файла экспорта. Бросает Error, если файл не подходит. */
  importState: (text: string) => void
  /** Сохранение не распознано: исходная строка не перезаписана. */
  unrecognized: boolean
  /** Сырая строка нераспознанного сохранения для скачивания; иначе null. */
  backupText: string | null
  /** Последняя запись прогресса не удалась. */
  saveFailed: boolean
  /** Начать заново поверх нераспознанного сохранения; вызывать только после подтверждения. */
  startOver: () => void
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  // Старт: читаем сохранение один раз; нераспознанное копируем в резервный ключ и не трогаем.
  const [boot] = useState<LoadResult>(() => loadForBoot())
  const [state, setState] = useState<AppState>(() =>
    boot.status === 'empty' ? { ...boot.state, lang: detectLang() } : boot.state,
  )
  const [notice, setNotice] = useState<LoadNotice>({
    unrecognized: boot.status === 'unrecognized',
    backupText: boot.status === 'unrecognized' ? boot.raw : null,
  })
  const [saveFailed, setSaveFailed] = useState(false)

  // Актуальные значения для действий и слушателя storage: все изменения идут через refs.
  const stateRef = useRef(state)
  const noticeRef = useRef(notice)

  const changeNotice = useCallback((next: LoadNotice) => {
    noticeRef.current = next
    setNotice(next)
  }, [])

  /**
   * Применяет изменение прогресса и сразу пишет его в хранилище.
   * Сохраняем только здесь: при первом рендере и для состояния из другой вкладки записи нет.
   */
  const commit = useCallback((fn: (state: AppState) => AppState) => {
    const next = fn(stateRef.current)
    stateRef.current = next
    setState(next)
    setSaveFailed(!saveState(next))
  }, [])

  /** Перед заменой прогресса текущее состояние кладём в резервную копию. */
  const keepBackup = useCallback(() => {
    // Нераспознанное сохранение уже лежит в резервной копии: пустым состоянием его не затираем.
    if (noticeRef.current.unrecognized) return
    backupState(stateRef.current)
  }, [])

  // Другая вкладка изменила сохранение: перечитываем его и не сохраняем обратно.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== STORE_KEY) return
      const snapshot = loadSnapshot()
      if (snapshot.status === 'ok') {
        stateRef.current = snapshot.state
        setState(snapshot.state)
        changeNotice({ unrecognized: false, backupText: null })
        return
      }
      if (snapshot.status === 'unrecognized' && snapshot.raw !== null) preserveRaw(snapshot.raw)
      // Пустое или нераспознанное сохранение: начинаем с пустого состояния, язык и тема остаются.
      const blank: AppState = { ...blankState(), lang: stateRef.current.lang, theme: stateRef.current.theme }
      stateRef.current = blank
      setState(blank)
      changeNotice(
        snapshot.status === 'unrecognized'
          ? { unrecognized: true, backupText: snapshot.raw }
          : { unrecognized: false, backupText: null },
      )
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [changeNotice])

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

  const update = useCallback((fn: (s: AppState) => AppState) => commit(fn), [commit])
  const setLang = useCallback((lang: Lang) => commit((s) => ({ ...s, lang })), [commit])
  const setTheme = useCallback((theme: ThemeMode) => commit((s) => ({ ...s, theme })), [commit])
  const reset = useCallback(() => {
    keepBackup()
    commit((s) => ({ ...blankState(), lang: s.lang, theme: s.theme }))
  }, [commit, keepBackup])
  const importState = useCallback(
    (text: string) => {
      const next = parseImport(text)
      keepBackup()
      // Язык и тема — настройки этого устройства, из файла их не берём.
      commit((s) => ({ ...next, lang: s.lang, theme: s.theme }))
    },
    [commit, keepBackup],
  )
  const startOver = useCallback(() => {
    changeNotice({ unrecognized: false, backupText: null })
    commit((s) => ({ ...blankState(), lang: s.lang, theme: s.theme }))
  }, [changeNotice, commit])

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
      saveFailed,
      startOver,
    }),
    [state, update, setLang, setTheme, reset, importState, notice, saveFailed, startOver],
  )
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore вызван вне StoreProvider')
  return ctx
}
