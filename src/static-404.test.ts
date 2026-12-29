// Стража статичной 404 (public/404.html): GitHub Pages отдаёт её для несуществующих путей.
// Редирект на корень с сохранением маршрута допустим только для хэша вида #/…; без него
// показывается самодостаточная страница (noindex, ссылки на /topics/, /grammar/, /,
// только встроенные стили и скрипт-условие, ни одного внешнего ресурса и приложения).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const html = readFileSync(fileURLToPath(new URL('../public/404.html', import.meta.url)), 'utf8')

type Call = { method: string; url: string }
type Redirect = { hash: string; calls: Call[] }

/** Встроенные скрипты документа (без src): только они могут исполняться на 404-странице. */
function inlineScripts(source: string): string[] {
  return [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => !/\bsrc\s*=/.test(match[1] as string))
    .map((match) => match[2] as string)
}

/** Прогон встроенных скриптов с подставным location: что страница делает при данном hash. */
function run404(source: string, hash: string): Redirect {
  const calls: Call[] = []
  const location = {
    hash,
    replace(url: string) {
      calls.push({ method: 'replace', url })
    },
    assign(url: string) {
      calls.push({ method: 'assign', url })
    },
    get href() {
      return 'https://learn.qazaqstan.world/no-such-page/' + hash
    },
    set href(url: string) {
      calls.push({ method: 'href', url })
    },
  }
  const context = { location, window: { location } }
  for (const script of inlineScripts(source)) runInNewContext(script, context)
  return { hash, calls }
}

const LINKS = ['/topics/', '/grammar/', '/'] as const
const REDIRECT_LINE = "if (location.hash.indexOf('#/') === 0) location.replace('/' + location.hash);"

// Тач-цели навигационных ссылок: кнопки в <nav> не ниже 44 px (на 360 px замер 312×44 px).
// Инлайновые ссылки в абзацах — исключение для встроенных ссылок (19 px), поэтому правило — только nav a.
const MIN_TOUCH_TARGET_PX = 44
const BLOCK_DISPLAYS = new Set(['block', 'flex', 'grid', 'inline-block', 'inline-flex', 'inline-grid', 'table'])

/** Содержимое встроенных <style> без комментариев. */
function styleSheet(source: string): string {
  return [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1] as string)
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

type CssDeclaration = { property: string; value: string; important: boolean }
type CssRule = { selector: string; declarations: CssDeclaration[]; context: string[] }

// Что охраняет стража (только встроенный <style> public/404.html):
// - ссылки <nav>: единственное каноническое верхнеуровневое правило nav a обязано иметь блочный display
//   и min-height ≥ 44 px; любые другие правила, чей селектор может адресовать <a> (включая @media/@supports,
//   :hover, более специфичные и глобальные селекторы), не могут задавать display, размеры блока/строки
//   (height/width/min-*/max-*), all, transform/zoom/scale/translate, visibility/pointer-events/clip-path/clip/
//   content-visibility; !important у тач-свойств запрещён;
// - цепочка навигации nav / nav ul / nav li: запрещены display: none/contents, visibility: hidden/collapse,
//   all, zoom, transform, scale, translate, content-visibility; обычная раскладка (display: flex/grid, gap,
//   margin) разрешена;
// - неоднозначные селекторы/at-rule и неразобранный CSS — fail-closed.
// Что НЕ охраняется (осознанные границы статической стражи):
// - предки выше nav (body, main, html) и обрезка/размеры на предках (overflow/height на nav и выше);
// - opacity, margin (включая отрицательные поля), font-size, line-height, padding при живом min-height,
//   каскадная специфичность вне перечисленных свойств и поведение вне Chromium/статического CSS.

// Свойства размера/display самой ссылки; каноническое nav a задаёт display и min-height.
const TOUCH_PROPERTIES = new Set([
  'display',
  'min-height',
  'min-block-size',
  'height',
  'block-size',
  'max-height',
  'max-block-size',
])

// Запрещённые свойства в любом правиле, чей селектор может адресовать <a> внутри nav:
// прежние тач-свойства + all, визуальное уменьшение/скрытие и размеры ширины/строки.
const ANCHOR_FORBIDDEN_PROPERTIES = new Set([
  ...TOUCH_PROPERTIES,
  'all',
  'transform',
  'zoom',
  'scale',
  'translate',
  'visibility',
  'pointer-events',
  'clip-path',
  'clip',
  'content-visibility',
  'width',
  'min-width',
  'max-width',
  'inline-size',
  'min-inline-size',
  'max-inline-size',
])

// Свойства, скрывающие/уменьшающие цепочку навигации (nav / nav ul / nav li).
const NAV_CHAIN_PROPERTIES = new Set(['all', 'zoom', 'transform', 'scale', 'translate', 'content-visibility']);

/** Индекс первой открывающей скобки вне строк; -1, если её нет. */
function nextOpenBrace(css: string, from: number): number {
  let quote: string | null = null
  for (let index = from; index < css.length; index += 1) {
    const char = css[index] as string
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '{') return index
  }
  return -1
}

/** Индекс парной закрывающей скобки блока; -1 при незакрытом блоке. */
function closingBrace(css: string, open: number): number {
  let depth = 0
  let quote: string | null = null
  for (let index = open; index < css.length; index += 1) {
    const char = css[index] as string
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
    } else if (char === '{') {
      depth += 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

/** Разбор объявлений CSS-блока (значения и !important); ошибки — fail-closed. */
function parseDeclarations(body: string, where: string, errors: string[]): CssDeclaration[] {
  const chunks: string[] = []
  let start = 0
  let depth = 0
  let quote: string | null = null
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] as string
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(') {
      depth += 1
    } else if (char === ')') {
      depth = Math.max(0, depth - 1)
    } else if (char === ';' && depth === 0) {
      chunks.push(body.slice(start, index))
      start = index + 1
    }
  }
  chunks.push(body.slice(start))

  const declarations: CssDeclaration[] = []
  for (const chunk of chunks) {
    const part = chunk.trim()
    if (!part) continue
    const colon = part.indexOf(':')
    if (colon <= 0) {
      errors.push('CSS: не разобрано объявление «' + part.slice(0, 60) + '» в правиле «' + where + '»')
      continue
    }
    const property = part.slice(0, colon).trim().toLowerCase()
    const raw = part.slice(colon + 1).replace(/\s+/g, ' ').trim()
    const important = /\s*!important$/i.test(raw)
    const value = raw.replace(/\s*!important$/i, '').trim()
    if (!property || !value) {
      errors.push('CSS: пустое объявление в правиле «' + where + '»')
      continue
    }
    declarations.push({ property, value, important })
  }
  return declarations
}

/** Сбор всех правил таблицы, включая вложенные @media/@supports/@layer/@container/@scope. */
function collectRules(css: string, context: string[], rules: CssRule[], errors: string[]): void {
  let index = 0
  while (index < css.length) {
    while (index < css.length && /[\s;]/.test(css[index] as string)) index += 1
    if (index >= css.length) break
    const open = nextOpenBrace(css, index)
    if (open === -1) {
      errors.push('CSS: не разобран фрагмент «' + css.slice(index).trim().slice(0, 60) + '»')
      break
    }
    const prelude = css.slice(index, open).replace(/\s+/g, ' ').trim()
    const close = closingBrace(css, open)
    if (close === -1) {
      errors.push('CSS: незакрытый блок «' + prelude.slice(0, 60) + '»')
      break
    }
    const body = css.slice(open + 1, close)
    if (prelude.startsWith('@')) {
      if (!/^@(media|supports|layer|container|scope)\b/i.test(prelude)) {
        errors.push('CSS: неоднозначный at-rule «' + prelude.slice(0, 60) + '»')
      } else if (!body.includes('{')) {
        errors.push('CSS: неоднозначный at-rule без вложенных правил «' + prelude.slice(0, 60) + '»')
      } else {
        collectRules(body, [...context, prelude], rules, errors)
      }
    } else if (/[{}]/.test(body)) {
      errors.push('CSS: вложенный блок в правиле «' + prelude.slice(0, 60) + '»')
    } else {
      rules.push({ selector: prelude, declarations: parseDeclarations(body, prelude.slice(0, 60), errors), context })
    }
    index = close + 1
  }
}

function parseStyleRules(source: string): { rules: CssRule[]; errors: string[] } {
  const rules: CssRule[] = []
  const errors: string[] = []
  collectRules(styleSheet(source), [], rules, errors)
  return { rules, errors }
}

/** Селекторы правила без запятых внутри :is()/:not()/[]; пробелы нормализованы. */
function splitSelectors(selector: string): string[] {
  const parts: string[] = []
  let start = 0
  let paren = 0
  let bracket = 0
  let quote: string | null = null
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index] as string
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(') {
      paren += 1
    } else if (char === ')') {
      paren = Math.max(0, paren - 1)
    } else if (char === '[') {
      bracket += 1
    } else if (char === ']') {
      bracket = Math.max(0, bracket - 1)
    } else if (char === ',' && paren === 0 && bracket === 0) {
      parts.push(selector.slice(start, index))
      start = index + 1
    }
  }
  parts.push(selector.slice(start))
  return parts.map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

/** Правый составной селектор (subject) без учёта вложенных скобок. */
function subjectCompound(selector: string): string {
  let paren = 0
  let bracket = 0
  let quote: string | null = null
  let lastCombinator = -1
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index] as string
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(') {
      paren += 1
    } else if (char === ')') {
      paren = Math.max(0, paren - 1)
    } else if (char === '[') {
      bracket += 1
    } else if (char === ']') {
      bracket = Math.max(0, bracket - 1)
    } else if (paren === 0 && bracket === 0 && /[\s>+~]/.test(char)) {
      lastCombinator = index
    }
  }
  return selector.slice(lastCombinator + 1).trim()
}

/** Может ли селектор адресовать ссылку <a> (в т. ч. внутри <nav>); неоднозначные — true (fail-closed). */
function selectorMayMatchAnchor(selector: string): boolean {
  const subject = subjectCompound(selector)
  if (!subject) return true
  if (subject.startsWith('*')) return true
  if (!/^[a-zA-Z]/.test(subject)) return true
  const type = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(subject)?.[1]?.toLowerCase()
  return type === 'a'
}

const NAV_MENTION = /(^|[\s>+~,(])nav(?=$|[\s>+~,.#:[)])/i

/** Может ли селектор адресовать элемент цепочки навигации (nav / nav ul / nav li) при упоминании nav. */
function selectorMayMatchNavChain(selector: string): boolean {
  if (!NAV_MENTION.test(selector)) return false
  const subject = subjectCompound(selector)
  if (!subject) return true
  if (subject.startsWith('*') || !/^[a-zA-Z]/.test(subject)) return true
  const type = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(subject)?.[1]?.toLowerCase()
  return type === 'nav' || type === 'ul' || type === 'li'
}

/** Объявления, скрывающие/уменьшающие цепочку навигации (display: none/contents, visibility: hidden/collapse и т. п.). */
function navChainViolations(declarations: CssDeclaration[]): CssDeclaration[] {
  return declarations.filter((declaration) => {
    if (NAV_CHAIN_PROPERTIES.has(declaration.property)) return true
    const first = declaration.value.split(' ')[0]?.toLowerCase() ?? ''
    if (declaration.property === 'display') return first === 'none' || first === 'contents'
    if (declaration.property === 'visibility') return first === 'hidden' || first === 'collapse'
    return false
  })
}

/** CSS-длина в px: только px и rem (1rem = 16px); неизвестные единицы — null (fail-closed). */
function lengthInPx(value: string): number | null {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem)$/i.exec(value.trim())
  if (!match) return null
  const number = Number(match[1])
  return (match[2] as string).toLowerCase() === 'rem' ? number * 16 : number
}

/** Правка тела правила nav a без привязки к отступам и комментариям. */
function mutateNavRule(source: string, edit: (body: string) => string): string {
  const navRule = /(nav\s+a\s*\{)([^}]*)(\})/
  if (!navRule.test(source)) return source
  return source.replace(navRule, (_match, open: string, body: string, close: string) => open + edit(body) + close)
}

/** Вставка дополнительного CSS-правила в конец встроенного <style>. */
function insertCss(source: string, css: string): string {
  if (!source.includes('</style>')) return source
  return source.replace('</style>', css + '\n    </style>')
}

/** Контракт 404.html: список нарушений (пусто — страница соответствует). */
function violations(source: string): string[] {
  const errors: string[] = []

  // 1. Редирект: только для hash вида #/…, иначе — статичная страница без единого перехода.
  for (const hash of ['', '#dict', '#foo', '#?x=1']) {
    const { calls } = run404(source, hash)
    if (calls.length > 0) errors.push('при hash «' + hash + '» страница уводит с 404: ' + JSON.stringify(calls))
  }
  for (const hash of ['#/dict', '#/', '#/lesson/greetings/1']) {
    const { calls } = run404(source, hash)
    const expected = '/' + hash
    if (calls.length !== 1 || calls[0]?.url !== expected) {
      errors.push('при hash «' + hash + '» ожидается один переход на ' + expected + ', получено ' + JSON.stringify(calls))
    }
  }

  // 2. noindex на месте.
  if (!/<meta\s+name="robots"\s+content="noindex"\s*\/?>/i.test(source)) errors.push('нет meta robots noindex')

  // 3. Ссылки на разделы и главную.
  const hrefs = [...source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((match) => match[1])
  for (const link of LINKS) {
    if (!hrefs.includes(link)) errors.push('нет ссылки на ' + link)
  }

  // 4. Самодостаточность: только встроенные стили и скрипт-условие; ни внешних ресурсов, ни приложения.
  if (!/<style>[\s\S]*<\/style>/i.test(source)) errors.push('нет встроенного <style>')
  if (/<script\b[^>]*\bsrc\s*=/i.test(source)) errors.push('внешний <script src>')
  if (/<link\b/i.test(source)) errors.push('есть <link> (внешний ресурс)')
  if (/<(img|iframe|video|audio|source)\b/i.test(source)) errors.push('встроенный медиа-элемент')
  if (/@import\b/i.test(source)) errors.push('CSS @import')
  if (/url\(\s*['"]?(?!#)/i.test(source)) errors.push('CSS url() на ресурс')
  if (/https?:\/\//i.test(source)) errors.push('внешний URL')
  if (/<script\b[^>]*type="module"/i.test(source)) errors.push('module-скрипт приложения')

  // 5. Обе темы и фолбэки цветов из #141: hex-база + oklch под @supports (полную сверку цветов ведёт
  //    src/static-color-fallbacks.test.ts, контраст — src/public-404.test.ts).
  if (!/color-scheme:\s*light dark/.test(source)) errors.push('нет color-scheme: light dark')
  if (!/@media\s*\(prefers-color-scheme:\s*dark\)/.test(source)) errors.push('нет тёмной темы')
  if (!/@supports\s*\(color:\s*oklch\(0% 0 0\)\)/.test(source)) errors.push('нет @supports для oklch')
  if (!/--background:\s*#f4f7f9/.test(source) || !/--background:\s*#0a1016/.test(source)) {
    errors.push('нет hex-фолбэка фона из #141 (светлая/тёмная)')
  }
  if (!/--foreground:\s*#141d25/.test(source)) errors.push('нет hex-фолбэка текста из #141')

  // 6. Человекочитаемый ответ на 404 на обоих языках.
  if (!/<main>/i.test(source) || !/<h1>/i.test(source)) errors.push('нет <main> с <h1>')
  if (!/Страница не найдена/.test(source) || !/Page not found/.test(source)) errors.push('нет текста 404 на ru/en')

  // 7. Тач-цели навигационных ссылок: в <nav> три ссылки, у канонического nav a блочный display и min-height ≥ 44 px.
  //    Любое другое правило, чей селектор может адресовать <a> (включая @media/@supports и :hover), не может задавать
  //    тач-свойства, all, transform/zoom/scale/translate, visibility/pointer-events/clip-path/clip/content-visibility
  //    и ширины (width/min-width/max-width/inline-size/min-inline-size/max-inline-size); каноническое nav a не может
  //    задавать эти сверх тач-свойств. Правила цепочки nav/nav ul/nav li не могут скрывать или уменьшать её
  //    (display: none/contents, visibility: hidden/collapse, all, zoom, transform, scale, translate, content-visibility).
  //    Неоднозначные правила и !important у тач-свойств — fail-closed.
  let navLinks = 0
  for (const match of source.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/gi)) {
    navLinks += [...(match[1] as string).matchAll(/<a\b[^>]*\bhref="[^"]+"/gi)].length
  }
  if (navLinks < LINKS.length) errors.push('в навигации меньше ' + LINKS.length + ' ссылок: ' + navLinks)
  const parsed = parseStyleRules(source)
  for (const error of parsed.errors) errors.push(error)
  const navStyle = new Map<string, string>()
  let canonicalNavRule = false
  for (const rule of parsed.rules) {
    const selectors = splitSelectors(rule.selector)
    const touchesAnchor = selectors.some(selectorMayMatchAnchor)
    const touchesChain = selectors.some(selectorMayMatchNavChain)
    const where = (rule.context.length > 0 ? rule.context.join(' > ') + ' > ' : '') + rule.selector
    const exactTopNavA = rule.context.length === 0 && selectors.length === 1 && selectors[0] === 'nav a'
    if (exactTopNavA) {
      for (const declaration of rule.declarations) navStyle.set(declaration.property, declaration.value)
    }
    const forbiddenAnchor = touchesAnchor
      ? rule.declarations.filter((declaration) => ANCHOR_FORBIDDEN_PROPERTIES.has(declaration.property))
      : []
    if (forbiddenAnchor.length > 0) {
      const isCanonical = exactTopNavA && !canonicalNavRule
      if (isCanonical) canonicalNavRule = true
      const reported = isCanonical
        ? forbiddenAnchor.filter((declaration) => !TOUCH_PROPERTIES.has(declaration.property))
        : forbiddenAnchor
      if (reported.length > 0) {
        errors.push(
          (isCanonical ? 'CSS: каноническое правило «' : 'CSS: правило «') +
            where +
            (isCanonical ? '» задаёт запрещённые свойства тач-цели ссылок nav (' : '» переопределяет тач-цель ссылок nav (') +
            reported.map((declaration) => declaration.property).join(', ') +
            ')',
        )
      }
      for (const declaration of forbiddenAnchor) {
        if (declaration.important) {
          errors.push('CSS: !important у ' + declaration.property + ' в правиле «' + where + '» — тач-цель nav не гарантирована')
        }
      }
    }
    if (touchesChain) {
      const chain = navChainViolations(rule.declarations)
      if (chain.length > 0) {
        errors.push(
          'CSS: правило «' + where + '» скрывает или уменьшает цепочку навигации nav (' +
            chain.map((declaration) => declaration.property + ': ' + declaration.value).join('; ') + ')',
        )
      }
    }
  }
  if (navStyle.size === 0) errors.push('нет CSS-правила nav a')
  const display = (navStyle.get('display') ?? '').split(' ')[0]?.toLowerCase() ?? ''
  if (!display) errors.push('nav a без display: ссылка остаётся inline, min-height не действует')
  else if (!BLOCK_DISPLAYS.has(display)) errors.push('nav a с display: ' + display + ' — тач-цель не гарантирована')
  const minProperties = ['min-height', 'min-block-size'].filter((property) => navStyle.has(property))
  if (minProperties.length === 0) errors.push('nav a без min-height: тач-цель меньше ' + MIN_TOUCH_TARGET_PX + ' px')
  for (const property of minProperties) {
    const raw = navStyle.get(property) as string
    const px = lengthInPx(raw)
    if (px === null || px < MIN_TOUCH_TARGET_PX) {
      errors.push('nav a ' + property + ': ' + raw + ' — меньше ' + MIN_TOUCH_TARGET_PX + ' px или не в px/rem')
    }
  }
  for (const property of ['max-height', 'max-block-size'].filter((name) => navStyle.has(name))) {
    const raw = navStyle.get(property) as string
    const px = lengthInPx(raw)
    if (px === null || px < MIN_TOUCH_TARGET_PX) {
      errors.push('nav a ' + property + ': ' + raw + ' — ограничивает тач-цель меньше ' + MIN_TOUCH_TARGET_PX + ' px или не в px/rem')
    }
  }

  return errors
}

describe('public/404.html: статичная страница и условный редирект', () => {
  it('страница соответствует контракту', () => {
    expect(violations(html)).toEqual([])
  })

  it('пустой hash и hash не вида #/… остаются на статичной 404', () => {
    for (const hash of ['', '#dict', '#foo', '#?x=1']) {
      expect(run404(html, hash).calls, 'hash «' + hash + '»').toEqual([])
    }
  })

  it('hash вида #/… по-прежнему открывает приложение на том же маршруте', () => {
    expect(run404(html, '#/dict').calls).toEqual([{ method: 'replace', url: '/#/dict' }])
    expect(run404(html, '#/').calls).toEqual([{ method: 'replace', url: '/#/' }])
  })
})

describe('public/404.html: мутации ловятся, безобидные правки проходят', () => {
  it('безусловный редирект — красный', () => {
    const mutated = html.replace(REDIRECT_LINE, "location.replace('/' + location.hash);")
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('редирект при любом непустом hash — красный', () => {
    const mutated = html.replace("location.hash.indexOf('#/') === 0", "location.hash !== ''")
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('#dict'))).toBe(true)
  })

  it('редирект отключён для #/… — красный', () => {
    const mutated = html.replace(REDIRECT_LINE, '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('пропал noindex — красный', () => {
    const mutated = html.replace('<meta name="robots" content="noindex" />', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('пропала ссылка на грамматику — красный', () => {
    const mutated = html.replace('<li><a href="/grammar/">Грамматика / Grammar</a></li>', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('внешний stylesheet — красный', () => {
    const mutated = html.replace('</head>', '<link rel="stylesheet" href="https://cdn.example.com/x.css" /></head>')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('скрипт приложения — красный', () => {
    const mutated = html.replace('</body>', '<script type="module" src="/assets/index-abc.js"></script></body>')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('удалён hex-фолбэк фона в тёмной теме — красный', () => {
    const mutated = html.replace('          --background: #0a1016;\n', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('удалён min-height у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) => body.replace(/\s*(?:min-height|min-block-size)\s*:[^;]*;?/, ''))
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('min-height'))).toBe(true)
  })

  it('display: inline у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) =>
      body.replace(/(\bdisplay\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + 'inline'),
    )
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('display: inline'))).toBe(true)
  })

  it('min-height меньше 44 px (2rem) у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '2rem'),
    )
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('min-height'))).toBe(true)
  })

  it('убран display у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) => body.replace(/\s*display\s*:[^;]*;?/, ''))
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('без display'))).toBe(true)
  })

  it('безобидные правки CSS навигации (комментарий, форматирование, 44px) — зелёные', () => {
    const commented = mutateNavRule(
      html,
      (body) => '\n        /* тач-цель 44px */' + body.replace(/\n/g, '\n  ') + '  ',
    )
    expect(commented).not.toBe(html)
    expect(violations(commented)).toEqual([])

    const narrowed = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '2rem'),
    )
    expect(narrowed).not.toBe(html)
    expect(violations(narrowed).some((error) => error.includes('min-height'))).toBe(true)
    const inPx = mutateNavRule(narrowed, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '44px'),
    )
    expect(inPx).not.toBe(narrowed)
    expect(violations(inPx)).toEqual([])
  })

  it('другое правило nav ul a с display: inline и min-height: 0 — красный', () => {
    const mutated = insertCss(html, '      nav ul a { display: inline; min-height: 0; }')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('nav ul a'))).toBe(true)
  })

  it('@media с nav a { min-height: 2rem } — красный', () => {
    const mutated = insertCss(html, '      @media (max-width: 480px) { nav a { min-height: 2rem; } }')
    expect(mutated).not.toBe(html)
    expect(
      violations(mutated).some((error) => error.includes('@media') && error.includes('min-height')),
    ).toBe(true)
  })

  it('@supports с nav a { display: inline } — красный', () => {
    const mutated = insertCss(html, '      @supports (display: grid) { nav a { display: inline; } }')
    expect(mutated).not.toBe(html)
    expect(
      violations(mutated).some((error) => error.includes('@supports') && error.includes('display')),
    ).toBe(true)
  })

  it('nav a:hover с min-height: 1rem — красный', () => {
    const mutated = insertCss(html, '      nav a:hover { min-height: 1rem; }')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('nav a:hover') && error.includes('min-height'))).toBe(true)
  })

  it('глобальный селектор a[href] с min-height — красный', () => {
    const mutated = insertCss(html, '      a[href] { min-height: 1rem; }')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('a[href]'))).toBe(true)
  })

  it('!important у тач-свойств nav a — красный', () => {
    const baseImportant = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*[^;]+)/, (_match, declaration: string) => declaration + ' !important'),
    )
    expect(baseImportant).not.toBe(html)
    expect(violations(baseImportant).some((error) => error.includes('!important'))).toBe(true)

    const mediaImportant = insertCss(
      baseImportant,
      '      @media (max-width: 480px) { nav a { min-height: 2rem !important; } }',
    )
    expect(mediaImportant).not.toBe(baseImportant)
    expect(violations(mediaImportant).some((error) => error.includes('@media'))).toBe(true)
    expect(violations(mediaImportant).some((error) => error.includes('!important'))).toBe(true)
  })

  it('безобидные значения (3rem, display: inline-flex) — зелёные', () => {
    const narrowed = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '2rem'),
    )
    expect(narrowed).not.toBe(html)
    expect(violations(narrowed).some((error) => error.includes('min-height'))).toBe(true)
    const taller = mutateNavRule(narrowed, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '3rem'),
    )
    expect(taller).not.toBe(narrowed)
    expect(violations(taller)).toEqual([])

    const inline = mutateNavRule(html, (body) =>
      body.replace(/(\bdisplay\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + 'inline'),
    )
    expect(inline).not.toBe(html)
    expect(violations(inline).some((error) => error.includes('display: inline'))).toBe(true)
    const inlineFlex = mutateNavRule(inline, (body) =>
      body.replace(/(\bdisplay\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + 'inline-flex'),
    )
    expect(inlineFlex).not.toBe(inline)
    expect(violations(inlineFlex)).toEqual([])
  })

  it('правила nav без размеров и display (hover color, focus outline, @media color) — зелёные', () => {
    const hover = insertCss(html, '      nav a:hover { color: var(--primary); }')
    expect(hover).not.toBe(html)
    expect(violations(hover)).toEqual([])

    const focus = insertCss(html, '      nav a:focus-visible { outline: 2px solid var(--primary); }')
    expect(focus).not.toBe(html)
    expect(violations(focus)).toEqual([])

    const mediaColor = insertCss(html, '      @media (max-width: 480px) { nav a { color: var(--primary); } }')
    expect(mediaColor).not.toBe(html)
    expect(violations(mediaColor)).toEqual([])
  })

  it('обходы тач-целей nav (all, transform, pointer-events, visibility, width, clip-path, zoom, display: none) — красные', () => {
    const cases: Array<{ css: string; property: string }> = [
      { css: 'nav a { all: unset; }', property: 'all' },
      { css: 'nav a { transform: scale(0.5); }', property: 'transform' },
      { css: 'nav a { pointer-events: none; }', property: 'pointer-events' },
      { css: 'nav a { visibility: hidden; }', property: 'visibility' },
      { css: 'nav a { width: 2rem; }', property: 'width' },
      { css: 'nav a { clip-path: inset(100%); }', property: 'clip-path' },
      { css: 'nav ul { zoom: 0.5; }', property: 'zoom' },
      { css: 'nav { display: none; }', property: 'display' },
      { css: 'nav ul { display: none; }', property: 'display' },
      { css: 'nav li { visibility: hidden; }', property: 'visibility' },
    ]
    for (const { css, property } of cases) {
      const mutated = insertCss(html, '      ' + css)
      expect(mutated, css).not.toBe(html)
      expect(violations(mutated).some((error) => error.includes(property)), css).toBe(true)
    }
  })

  it('безобидная раскладка цепочки nav (nav ul display: flex, nav li margin) — зелёная', () => {
    const navUl = insertCss(html, '      nav ul { display: flex; gap: 0.5rem; }')
    expect(navUl).not.toBe(html)
    expect(violations(navUl)).toEqual([])

    const navLi = insertCss(html, '      nav li { margin: 0; }')
    expect(navLi).not.toBe(html)
    expect(violations(navLi)).toEqual([])
  })

  it('безобидные правки (комментарий в скрипте, перестановка ссылок) — зелёные', () => {
    const commented = html.replace(
      "if (location.hash.indexOf('#/') === 0)",
      "// старые ссылки с хэш-маршрутом\n      if (location.hash.indexOf('#/') === 0)",
    )
    expect(commented).not.toBe(html)
    expect(violations(commented)).toEqual([])

    const navItems = html.match(/<li><a href="[^"]+">[^<]*<\/a><\/li>/g) ?? []
    expect(navItems).toHaveLength(3)
    const reordered = html.replace(navItems.join('\n          '), [...navItems].reverse().join('\n          '))
    expect(reordered).not.toBe(html)
    expect(violations(reordered)).toEqual([])
  })
})
