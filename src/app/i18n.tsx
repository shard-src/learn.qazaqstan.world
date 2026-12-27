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

/** Форма существительного после числа: в русском три формы, в английском две (one — для 1). */
export function pluralForm(lang: Lang, n: number): 'one' | 'few' | 'many' {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (lang === 'en') return Math.abs(n) === 1 ? 'one' : 'many'
  if (abs > 10 && abs < 20) return 'many'
  if (last > 1 && last < 5) return 'few'
  if (last === 1) return 'one'
  return 'many'
}

/**
 * Строка с числом: ключи `key.one`, `key.few`, `key.many`.
 * В русском три формы, в английском две (one — для 1).
 */
export function plural(lang: Lang, n: number, key: string, vars?: Vars): string {
  return translate(lang, `${key}.${pluralForm(lang, n)}`, { n, ...vars })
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