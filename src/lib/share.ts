import { plural, translate } from '@/app/i18n'
import type { Lang } from '@/lib/types'

/** Готовый текст для шаринга: заголовок, текст без адреса и адрес отдельно. */
export interface ShareText {
  title: string
  /** Текст без адреса — для системного окна шаринга, где адрес передаётся полем url. */
  text: string
  /** Полный текст с адресом — для буфера обмена и ручного поля, где поля url нет. */
  fullText: string
  url: string
}

/** Адрес сайта без хеша и query: то же, что location.origin + location.pathname. */
export function siteUrl(href: string): string {
  const cut = href.search(/[?#]/)
  return cut === -1 ? href : href.slice(0, cut)
}

/** Итог урока: «Казахский язык: урок 3 темы «Город» — 92 % верных ответов. Тренажёр: <адрес>». */
export function lessonShare(
  lang: Lang,
  input: { number: number; topic: string; pct: number; url: string },
): ShareText {
  const text = translate(lang, 'lesson.share.lesson', {
    n: input.number,
    topic: input.topic,
    pct: input.pct,
  })
  return {
    title: translate(lang, 'lesson.intro.title', { n: input.number, topic: input.topic }),
    text,
    fullText: `${text} ${translate(lang, 'lesson.share.link', { url: input.url })}`,
    url: input.url,
  }
}

/** Итог тренировки: режим, тема и процент верных ответов. */
export function practiceShare(
  lang: Lang,
  input: { mode: string; topic: string; pct: number; url: string },
): ShareText {
  const text = translate(lang, 'lesson.share.practice', {
    mode: input.mode,
    topic: input.topic,
    pct: input.pct,
  })
  return {
    title: translate(lang, 'lesson.share.practiceTitle', { mode: input.mode, topic: input.topic }),
    text,
    fullText: `${text} ${translate(lang, 'lesson.share.link', { url: input.url })}`,
    url: input.url,
  }
}

/** Итог теста уровня: сданный уровень или только процент, если порог не взят. */
export function levelTestShare(
  lang: Lang,
  input: { level: string; pct: number; passed: boolean; url: string },
): ShareText {
  const text = translate(lang, input.passed ? 'levels.share.text' : 'levels.share.failed', {
    level: input.level,
    pct: input.pct,
  })
  return {
    title: translate(lang, 'levels.share.title', { level: input.level }),
    text,
    fullText: `${text} ${translate(lang, 'levels.share.link', { url: input.url })}`,
    url: input.url,
  }
}

/** Итог игры: счёт в единицах игры и рекорд. */
export function gameShare(
  lang: Lang,
  input: { game: string; score: number; best: number; unitKey: string; url: string },
): ShareText {
  const text = translate(lang, 'games.share.text', {
    game: input.game,
    score: input.score,
    unit: plural(lang, input.score, input.unitKey),
    best: input.best,
  })
  return {
    title: translate(lang, 'games.share.title', { game: input.game }),
    text,
    fullText: `${text} ${input.url}`,
    url: input.url,
  }
}

/** Способ поделиться, доступный в окружении. */
export type ShareMethod = 'share' | 'clipboard' | 'manual'

/** Данные для системного окна шаринга. */
export interface ShareDataLike {
  title?: string
  text?: string
  url?: string
}

/** Минимум полей navigator, нужный для выбора способа шаринга. */
export interface ShareNavigatorLike {
  share?: (data?: ShareDataLike) => Promise<void>
  canShare?: (data?: ShareDataLike) => boolean
  clipboard?: { writeText?: (text: string) => Promise<void> }
}

/**
 * Выбор способа: системное окно «Поделиться», если оно есть и canShare не возражает;
 * иначе буфер обмена; если недоступно и оно — ручное копирование.
 */
export function pickShareMethod(nav: ShareNavigatorLike, data?: ShareDataLike): ShareMethod {
  if (typeof nav.share === 'function') {
    let allowed = true
    if (typeof nav.canShare === 'function') {
      try {
        allowed = !!nav.canShare(data)
      } catch {
        allowed = false
      }
    }
    if (allowed) return 'share'
  }
  if (typeof nav.clipboard?.writeText === 'function') return 'clipboard'
  return 'manual'
}

/** Отмена системного окна шаринга пользователем — не ошибка. */
export function isShareCancel(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'
}
