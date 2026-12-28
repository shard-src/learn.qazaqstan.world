// Карточка результата 1080×1350 (4:5) на Canvas: бренд, занятие, точность, плитки и адрес сайта.
// Палитра читается из CSS-переменных src/index.css (светлая тема, фиксированная) и не дублирует числа;
// шрифт — тот же стек, что у сайта. Рисование проверяется в браузере, не юнит-тестами.
import type { ShareCardData } from '@/lib/share'

/** Ширина карточки, px. */
export const SHARE_CARD_WIDTH = 1080
/** Высота карточки, px (4:5). */
export const SHARE_CARD_HEIGHT = 1350

/** Роли палитры карточки — только токены src/index.css (светлая тема). */
export interface ShareCardPalette {
  /** Светлый край бирюзового фона и цвет крупной точности — --primary. */
  brand: string
  /** Тёмный край бирюзового фона — --primary-deep. */
  brandDeep: string
  /** Текст на брендовом фоне — --primary-foreground. */
  onBrand: string
  /** Подпись бренда на бирюзовом фоне — --accent (светло-бирюзовый, контраст ≥ 4.5:1). */
  onBrandSoft: string
  /** Акцентная полоска — --gold-soft. */
  accent: string
  /** Поверхность панели — --card. */
  surface: string
  /** Основной текст на поверхности и плитках — --foreground. */
  ink: string
  /** Подписи на поверхности и плитках — --muted-foreground. */
  mutedInk: string
  /** Фон плиток — --secondary. */
  tile: string
  /** Крупная точность на поверхности — --primary (5.8:1 на --card). */
  accuracy: string
  /** Шрифт сайта — --font-sans. */
  font: string
}

/** Системный стек сайта: запасной вариант, если --font-sans не прочитался. */
const FALLBACK_FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif"

/** Веса шрифта, которыми нарисована карточка. */
const CARD_FONT_WEIGHTS = [500, 600, 700] as const

/** Сколько максимум ждать подгрузку подмножеств шрифта карточки на клик, мс. */
export const CARD_FONT_WAIT_MS = 900

/** Семейство шрифта из стека --font-sans (первое имя без кавычек). */
function firstFamily(font: string): string {
  return (font.split(',')[0] ?? '').trim().replace(/^['"]+|['"]+$/g, '')
}

/** Весь текст карточки: по нему проверяем и догружаем нужные подмножества шрифта. */
export function shareCardText(data: ShareCardData): string {
  return [
    data.brand,
    data.tagline,
    data.title,
    data.accuracyLabel,
    data.accuracy,
    data.url,
    ...data.stats.flatMap((stat) => [stat.value, stat.label]),
  ].join(' ')
}

/**
 * Загружен ли шрифт карточки для всех её весов и символов.
 * Без FontFaceSet (Node, старые браузеры) считаем, что загружен, — ждать нечего.
 */
export function isCardFontLoaded(palette: ShareCardPalette, data: ShareCardData, doc?: Document): boolean {
  const target = doc ?? (typeof document !== 'undefined' ? document : undefined)
  const fonts = target?.fonts
  const family = firstFamily(palette.font)
  if (!fonts || !family || typeof fonts.check !== 'function') return true
  const text = shareCardText(data)
  try {
    return CARD_FONT_WEIGHTS.every((weight) => fonts.check(weight + ' 32px "' + family + '"', text))
  } catch {
    return true
  }
}

/** Шрифт не дождались (офлайн, файл недоступен) — больше не ждём его на каждый клик. */
let cardFontWaitFailed = false

/**
 * Догружает подмножества шрифта карточки, только если их ещё нет, и не дольше timeoutMs.
 * Если шрифт уже загружен, вызывающий не должен ждать вовсе (проверяет isCardFontLoaded).
 * По истечении предела или при ошибке загрузки рисуем как есть — карточка создаётся и без шрифта.
 */
export function ensureCardFont(
  palette: ShareCardPalette,
  data: ShareCardData,
  timeoutMs: number = CARD_FONT_WAIT_MS,
  doc?: Document,
): Promise<void> {
  const target = doc ?? (typeof document !== 'undefined' ? document : undefined)
  const fonts = target?.fonts
  const family = firstFamily(palette.font)
  if (!fonts || !family || typeof fonts.load !== 'function') return Promise.resolve()
  if (isCardFontLoaded(palette, data, target)) return Promise.resolve()
  if (cardFontWaitFailed) return Promise.resolve()
  const text = shareCardText(data)
  const specs = CARD_FONT_WEIGHTS.map((weight) => weight + ' 32px "' + family + '"')
  const loading = Promise.all(specs.map((spec) => fonts.load(spec, text))).then(
    () => undefined,
    () => undefined,
  )
  const timerHost = typeof window !== 'undefined' ? window : undefined
  if (!timerHost) return loading
  let timer: number | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = timerHost.setTimeout(resolve, timeoutMs)
  })
  return Promise.race([loading, timeout]).then(() => {
    if (timer !== undefined) timerHost.clearTimeout(timer)
    if (!isCardFontLoaded(palette, data, target)) cardFontWaitFailed = true
  })
}

/** Значение CSS-переменной с раскрытием цепочки var(--…). */
function readToken(style: CSSStyleDeclaration, name: string): string {
  let value = style.getPropertyValue(name).trim()
  for (let guard = 0; guard < 8 && value.startsWith('var('); guard += 1) {
    const ref = value.slice(4, -1).split(',')[0].trim()
    if (!ref) break
    const next = style.getPropertyValue(ref).trim()
    if (!next || next === value) break
    value = next
  }
  return value
}

/**
 * Палитра карточки из токенов страницы. Карточка всегда светлая: на время чтения
 * класс .dark с <html> снимается и сразу возвращается — палитра не зависит от темы пользователя.
 */
export function readCardPalette(doc?: Document): ShareCardPalette {
  const target = doc ?? (typeof document !== 'undefined' ? document : undefined)
  const root = target?.documentElement
  if (!root) {
    return {
      brand: '',
      brandDeep: '',
      onBrand: '',
      onBrandSoft: '',
      accent: '',
      surface: '',
      ink: '',
      mutedInk: '',
      tile: '',
      accuracy: '',
      font: FALLBACK_FONT,
    }
  }
  const hadDark = root.classList.contains('dark')
  if (hadDark) root.classList.remove('dark')
  try {
    const style = getComputedStyle(root)
    const token = (name: string) => readToken(style, name)
    const primary = token('--primary')
    return {
      brand: primary,
      brandDeep: token('--primary-deep'),
      onBrand: token('--primary-foreground'),
      onBrandSoft: token('--accent'),
      accent: token('--gold-soft'),
      surface: token('--card'),
      ink: token('--foreground'),
      mutedInk: token('--muted-foreground'),
      tile: token('--secondary'),
      accuracy: primary,
      font: token('--font-sans') || FALLBACK_FONT,
    }
  } finally {
    if (hadDark) root.classList.add('dark')
  }
}

function fontOf(weight: number, size: number, palette: ShareCardPalette): string {
  return weight + ' ' + size + 'px ' + palette.font
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/** Длинное слово шире строки режем по символам, чтобы текст не вылезал за поля. */
function splitLongWord(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const chunks: string[] = []
  let chunk = ''
  for (const char of word) {
    if (chunk && ctx.measureText(chunk + char).width > maxWidth) {
      chunks.push(chunk)
      chunk = char
    } else {
      chunk += char
    }
  }
  if (chunk) chunks.push(chunk)
  return chunks
}

/** Перенос текста по словам в пределах maxWidth; ничего не обрезает. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const parts = text
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => (ctx.measureText(word).width > maxWidth ? splitLongWord(ctx, word, maxWidth) : [word]))
  const lines: string[] = []
  let current = ''
  for (const part of parts) {
    const candidate = current ? current + ' ' + part : part
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current)
      current = part
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

/** Рисует карточку результата в переданном контексте 1080×1350. */
export function paintShareCard(ctx: CanvasRenderingContext2D, data: ShareCardData, palette: ShareCardPalette): void {
  const W = SHARE_CARD_WIDTH
  const H = SHARE_CARD_HEIGHT
  const PAD = 72
  const maxW = W - PAD * 2

  // Фон: бирюзовый градиент OG-картинки (от тёмного к светлому) и мягкие блики.
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, palette.brandDeep)
  bg.addColorStop(1, palette.brand)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  ctx.save()
  ctx.fillStyle = palette.onBrand
  ctx.globalAlpha = 0.08
  ctx.beginPath()
  ctx.arc(940, 110, 270, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.06
  ctx.beginPath()
  ctx.arc(1030, 1280, 210, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Шапка: знак «Қ» в белом квадрате, бренд и подпись.
  const markTop = 88
  const markSize = 96
  roundRect(ctx, PAD, markTop, markSize, markSize, 24)
  ctx.fillStyle = palette.onBrand
  ctx.fill()
  ctx.fillStyle = palette.brandDeep
  ctx.font = fontOf(700, 58, palette)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('Қ', PAD + markSize / 2, markTop + markSize / 2 + 2)

  ctx.textAlign = 'left'
  ctx.fillStyle = palette.onBrand
  ctx.font = fontOf(700, 64, palette)
  ctx.fillText(data.brand, PAD + markSize + 24, markTop + 32)
  ctx.fillStyle = palette.onBrandSoft
  ctx.font = fontOf(500, 28, palette)
  ctx.fillText(data.tagline, PAD + markSize + 24, markTop + 78)

  // Акцентная полоска под шапкой.
  roundRect(ctx, PAD, 210, 120, 8, 4)
  ctx.fillStyle = palette.accent
  ctx.fill()

  // Занятие: «Урок 3 · Город» или «Карточки · Все темы»; длинные темы переносятся.
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = palette.onBrand
  let titleSize = 46
  ctx.font = fontOf(600, titleSize, palette)
  let lines = wrapLines(ctx, data.title, maxW)
  while (lines.length > 4 && titleSize > 30) {
    titleSize -= 2
    ctx.font = fontOf(600, titleSize, palette)
    lines = wrapLines(ctx, data.title, maxW)
  }
  const lineHeight = Math.round(titleSize * 1.24)
  const titleTop = 252
  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i] ?? '', PAD, titleTop + i * lineHeight)
  }
  const titleBottom = titleTop + lines.length * lineHeight

  // Светлая панель: точность и плитки итога.
  const panelX = 56
  const panelW = W - panelX * 2
  const panelTop = titleBottom + 36
  const panelBottom = 1180
  const panelH = Math.max(360, panelBottom - panelTop)
  roundRect(ctx, panelX, panelTop, panelW, panelH, 44)
  ctx.fillStyle = palette.surface
  ctx.fill()

  const center = W / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.fillStyle = palette.mutedInk
  ctx.font = fontOf(600, 30, palette)
  ctx.fillText(data.accuracyLabel, center, panelTop + panelH * 0.14)

  const accuracyMaxW = panelW - 96
  let accuracySize = 184
  ctx.font = fontOf(700, accuracySize, palette)
  while (accuracySize > 96 && ctx.measureText(data.accuracy).width > accuracyMaxW) {
    accuracySize -= 8
    ctx.font = fontOf(700, accuracySize, palette)
  }
  ctx.fillStyle = palette.accuracy
  ctx.fillText(data.accuracy, center, panelTop + panelH * 0.36)

  // Три плитки: верные ответы, опыт за занятие, время.
  const innerPad = 56
  const gap = 24
  const tileW = (panelW - innerPad * 2 - gap * 2) / 3
  const tileH = 196
  const tileTop = panelTop + panelH * 0.58
  const stats = data.stats.slice(0, 3)
  for (let i = 0; i < stats.length; i += 1) {
    const stat = stats[i]
    if (!stat) continue
    const tileX = panelX + innerPad + i * (tileW + gap)
    roundRect(ctx, tileX, tileTop, tileW, tileH, 28)
    ctx.fillStyle = palette.tile
    ctx.fill()

    ctx.fillStyle = palette.ink
    let valueSize = 52
    ctx.font = fontOf(700, valueSize, palette)
    while (valueSize > 22 && ctx.measureText(stat.value).width > tileW - 28) {
      valueSize -= 2
      ctx.font = fontOf(700, valueSize, palette)
    }
    ctx.fillText(stat.value, tileX + tileW / 2, tileTop + tileH * 0.4)

    ctx.fillStyle = palette.mutedInk
    let labelSize = 28
    ctx.font = fontOf(500, labelSize, palette)
    while (labelSize > 14 && ctx.measureText(stat.label).width > tileW - 28) {
      labelSize -= 1
      ctx.font = fontOf(500, labelSize, palette)
    }
    ctx.fillText(stat.label, tileX + tileW / 2, tileTop + tileH * 0.74)
  }

  // Адрес сайта без хеша и query.
  ctx.fillStyle = palette.onBrand
  let urlSize = 36
  ctx.font = fontOf(600, urlSize, palette)
  while (urlSize > 20 && ctx.measureText(data.url).width > maxW) {
    urlSize -= 2
    ctx.font = fontOf(600, urlSize, palette)
  }
  ctx.fillText(data.url, center, panelBottom + (H - panelBottom) / 2)
}

/**
 * Готовит canvas 1080×1350, читает палитру и рисует карточку.
 * Возвращает контекст или null, если Canvas 2D недоступен.
 */
export function drawShareCard(
  canvas: HTMLCanvasElement,
  data: ShareCardData,
  palette?: ShareCardPalette,
): CanvasRenderingContext2D | null {
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    ctx = null
  }
  if (!ctx) return null
  canvas.width = SHARE_CARD_WIDTH
  canvas.height = SHARE_CARD_HEIGHT
  const doc = canvas.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined)
  paintShareCard(ctx, data, palette ?? readCardPalette(doc))
  return ctx
}

/** PNG-блоб карточки; null, если toBlob недоступен, упал или вернул null. */
export function shareCardBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null)
      return
    }
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    } catch {
      resolve(null)
    }
  })
}
