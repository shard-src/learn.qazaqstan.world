import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { STORE_KEY, blankState, loadState, parseImport, saveState } from '@/lib/store'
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

function readInitial(): AppState {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORE_KEY)
  } catch {
    raw = null
  }
  const state = loadState(localStorage)
  if (!raw) state.lang = detectLang()
  return state
}

export interface StoreValue {
  state: AppState
  /** Обновить состояние чистой функцией. */
  update: (fn: (state: AppState) => AppState) => void
  setLang: (lang: Lang) => void
  setTheme: (theme: ThemeMode) => void
  /** Сбросить прогресс; язык и тема остаются. */
  reset: () => void
  /** Заменить прогресс из файла экспорта. Бросает Error, если файл не подходит. */
  importState: (text: string) => void
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(readInitial)

  useEffect(() => {
    saveState(state, localStorage)
  }, [state])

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

  const update = useCallback((fn: (s: AppState) => AppState) => setState(fn), [])
  const setLang = useCallback((lang: Lang) => setState((s) => ({ ...s, lang })), [])
  const setTheme = useCallback((theme: ThemeMode) => setState((s) => ({ ...s, theme })), [])
  const reset = useCallback(() => setState((s) => ({ ...blankState(), lang: s.lang, theme: s.theme })), [])
  const importState = useCallback((text: string) => {
    const next = parseImport(text)
    // Язык и тема — настройки этого устройства, из файла их не берём.
    setState((s) => ({ ...next, lang: s.lang, theme: s.theme }))
  }, [])

  const value = useMemo<StoreValue>(
    () => ({ state, update, setLang, setTheme, reset, importState }),
    [state, update, setLang, setTheme, reset, importState],
  )
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore вызван вне StoreProvider')
  return ctx
}