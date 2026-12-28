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

/**
 * Адрес SEO-страницы темы: <база>topics/<id>/ для ru, <база>en/topics/<id>/ для en.
 * База — siteUrl(window.location.href); слэш в конце добавляется, только если его нет,
 * поэтому сайт из подпапки не ломается. Без темы (catId === 'all' или категория не найдена —
 * catId не передан) возвращает базовый адрес.
 */
export function topicShareUrl(base: string, catId: string | null | undefined, lang: Lang): string {
  if (!catId || catId === 'all') return base
  const root = base.endsWith('/') ? base : base + '/'
  return root + (lang === 'en' ? 'en/' : '') + 'topics/' + catId + '/'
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

/** Плитка показателя на карточке результата: значение и подпись. */
export interface ShareCardStat {
  value: string
  label: string
}

/** Готовые данные карточки результата для отрисовки на Canvas. */
export interface ShareCardData {
  /** Бренд: «Қазақ тілі» (как в OG-картинке). */
  brand: string
  /** Подпись бренда: «Тренажёр казахского языка». */
  tagline: string
  /** Занятие: «Урок 3 · Город» или «Карточки · Все темы». */
  title: string
  /** Подпись над точностью: «Точность». */
  accuracyLabel: string
  /** Точность крупно: «92 %» / «92%». */
  accuracy: string
  /** Плитки итога: верные ответы, опыт за занятие, время. */
  stats: ShareCardStat[]
  /** Адрес сайта без хеша и query. */
  url: string
  /** Имя файла PNG: латиницей, без пробелов и спецсимволов. */
  fileName: string
}

/** Итог занятия, из которого собирается карточка. */
export interface ShareCardInput {
  kind: 'lesson' | 'practice'
  /** Номер урока в теме, с единицы (для урока). */
  number?: number
  /** Отображаемое имя режима тренировки: «Карточки». */
  mode?: string
  /** Машинный код режима для имени файла: cards, quick… */
  modeId?: string
  topic: string
  pct: number
  ok: number
  total: number
  xp: number
  /** Время занятия мм:сс. */
  time: string
  url: string
}

/** Безопасная часть имени файла: только строчная латиница, цифры и дефис. */
function fileSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'practice'
}

/** Имя файла карточки: qazaq-tili-lesson-3-92.png или qazaq-tili-practice-quick-92.png. */
export function shareCardFileName(input: {
  kind: 'lesson' | 'practice'
  number?: number
  modeId?: string
  mode?: string
  pct: number
}): string {
  const pct = Math.round(input.pct)
  if (input.kind === 'lesson') return `qazaq-tili-lesson-${input.number ?? 1}-${pct}.png`
  return `qazaq-tili-practice-${fileSlug(input.modeId ?? input.mode ?? '')}-${pct}.png`
}

/** Карточка итога занятия: бренд, занятие, точность, плитки и адрес сайта на языке интерфейса. */
export function sessionCard(lang: Lang, input: ShareCardInput): ShareCardData {
  const title =
    input.kind === 'lesson'
      ? translate(lang, 'share.card.lesson', { n: input.number ?? 1, topic: input.topic })
      : translate(lang, 'share.card.practice', { mode: input.mode ?? '', topic: input.topic })
  return {
    brand: translate(lang, 'app.name'),
    tagline: translate(lang, 'share.card.tagline'),
    title,
    accuracyLabel: translate(lang, 'lesson.summary.accuracy'),
    accuracy: translate(lang, 'share.card.pct', { pct: input.pct }),
    stats: [
      { value: `${input.ok} / ${input.total}`, label: translate(lang, 'lesson.summary.correct') },
      { value: `+${input.xp}`, label: translate(lang, 'lesson.summary.xp') },
      { value: input.time, label: translate(lang, 'lesson.summary.time') },
    ],
    url: siteUrl(input.url),
    fileName: shareCardFileName(input),
  }
}

/** Как отдать готовую картинку: системным окном с файлом или скачиванием. */
export type CardDelivery = 'share' | 'download'

/** Минимум полей navigator для выбора способа отдачи картинки. */
export interface ShareFileNavigatorLike {
  share?: (data: { files: File[] }) => Promise<void>
  canShare?: (data: { files: File[] }) => boolean
}

/**
 * Выбор способа отдачи: системное окно шаринга с файлом, если share и canShare
 * поддерживают файлы; иначе скачивание через <a download>. Ошибка canShare — скачивание.
 */
export function pickCardDelivery(nav: ShareFileNavigatorLike | null | undefined, file: File): CardDelivery {
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return 'download'
  try {
    return nav.canShare({ files: [file] }) ? 'share' : 'download'
  } catch {
    return 'download'
  }
}

/** Состояние кнопки сохранения картинки: обычное, подтверждение, ошибка. */
export type SaveImageState = 'idle' | 'saved' | 'failed'

/** Подписи кнопки сохранения картинки: видимый текст и доступное имя на узком и широком экране. */
export interface SaveImageLabels {
  /** Видимая подпись на узком экране (< 640 px). */
  short: string
  /** Видимая подпись на sm+ (в сохранённом состоянии — общая для всех ширин). */
  long: string
  /** Подсказка только для скринридера к короткой подписи; пустая, если она совпадает с полной. */
  hint: string
  /** Доступное имя на узком экране: содержимое кнопки (видимая подпись + sr-only подсказка). */
  narrowName: string
  /** Доступное имя на sm+: содержимое кнопки (видимая подпись). */
  wideName: string
}

/**
 * Подписи кнопки сохранения картинки. Доступное имя собирается из содержимого кнопки
 * (без aria-label), поэтому всегда содержит видимую подпись — WCAG 2.5.3 Label in Name:
 * — обычное состояние и ошибка: «Картинка» + sr-only подсказка на узком экране,
 *   «Сохранить картинку» на sm+; в EN короткая и полная подписи совпадают — «Save image»;
 * — сохранено: видимое «Сохранено» и имя «Сохранено» на всех ширинах; полный текст
 *   «Картинка сохранена» сообщает живой статус role="status".
 */
export function saveImageLabels(lang: Lang, state: SaveImageState): SaveImageLabels {
  if (state === 'saved') {
    const saved = translate(lang, 'share.card.savedShort')
    return { short: saved, long: saved, hint: '', narrowName: saved, wideName: saved }
  }
  const short = translate(lang, 'share.card.buttonShort')
  const long = translate(lang, 'share.card.button')
  const hint = short !== long ? translate(lang, 'share.card.buttonHint') : ''
  return {
    short,
    long,
    hint,
    narrowName: hint ? short + hint : short,
    wideName: long,
  }
}
