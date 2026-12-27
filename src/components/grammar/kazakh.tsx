import type { ReactNode } from 'react'

/** Казахские буквы, по которым слово опознаётся как казахское (ә і ң ғ ү ұ қ ө һ и заглавные). */
export const KAZAKH_LETTER = /[әіңғүұқөһӘІҢҒҮҰҚӨҺ]/

export interface KazakhFragment {
  text: string
  /** true — слово содержит казахские буквы и помечается lang="kk". */
  kk: boolean
}

/**
 * Разбивает текст на фрагменты: слова с казахскими буквами получают kk=true, остальное — kk=false.
 * Эвристика по буквам: казахские слова без особых букв (бала, мектеп, жол) не помечаются,
 * а русский и английский текст не содержит букв ә і ң ғ ү ұ қ ө һ и не задевается.
 */
export function splitKazakh(text: string): KazakhFragment[] {
  const out: KazakhFragment[] = []
  const word = /[\p{L}\p{M}]+/gu
  let last = 0
  let match: RegExpExecArray | null
  while ((match = word.exec(text))) {
    const part = match[0]
    if (!KAZAKH_LETTER.test(part)) continue
    if (match.index > last) out.push({ text: text.slice(last, match.index), kk: false })
    out.push({ text: part, kk: true })
    last = match.index + part.length
  }
  if (last < text.length) out.push({ text: text.slice(last), kk: false })
  return out
}

/** Текст с казахскими словами, обёрнутыми в <span lang="kk">; русский и английский текст не меняется. */
export function KazakhText({ text }: { text: string }): ReactNode {
  const parts = splitKazakh(text)
  if (!parts.some((part) => part.kk)) return text
  return (
    <>
      {parts.map((part, i) =>
        part.kk ? (
          <span key={i} lang="kk">
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  )
}
