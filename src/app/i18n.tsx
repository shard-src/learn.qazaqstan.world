import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { messages } from '@/i18n'
import type { Lang } from '@/lib/types'

export type Vars = Record<string, string | number>

/** Перевод строки по ключу. Если ключа нет в выбранном языке, берём русский, затем сам ключ. */
export function translate(lang: Lang, key: string, vars?: Vars): string {
  const raw = messages[key]?.[lang] ?? messages[key]?.ru ?? key
  if (!vars) return raw
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

/**
 * Строка с числом: ключи `key.one`, `key.few`, `key.many`.
 * В русском три формы, в английском две (one — для 1).
 */
export function plural(lang: Lang, n: number, key: string, vars?: Vars): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  let form: 'one' | 'few' | 'many'
  if (lang === 'en') form = Math.abs(n) === 1 ? 'one' : 'many'
  else if (abs > 10 && abs < 20) form = 'many'
  else if (last > 1 && last < 5) form = 'few'
  else if (last === 1) form = 'one'
  else form = 'many'
  return translate(lang, `${key}.${form}`, { n, ...vars })
}

export interface I18n {
  lang: Lang
  t: (key: string, vars?: Vars) => string
  plural: (n: number, key: string, vars?: Vars) => string
}

const I18nContext = createContext<I18n | null>(null)

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo<I18n>(
    () => ({
      lang,
      t: (key, vars) => translate(lang, key, vars),
      plural: (n, key, vars) => plural(lang, n, key, vars),
    }),
    [lang],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n вызван вне I18nProvider')
  return ctx
}