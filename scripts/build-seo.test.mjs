// Тесты генератора статических SEO-страниц: scripts/build-seo.mjs.
// Работают в чистом клоне без dist: собирают модель из data/ и пишут во временный каталог.

import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Resvg } from '@resvg/resvg-js'
import {
  CSS_FILE,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  LANGS,
  LEVELS,
  OG_IMAGE,
  OG_TOPIC_HEIGHT,
  OG_TOPIC_MARGIN,
  OG_TOPIC_MIN_TEXT_PIXELS,
  OG_TOPIC_MIN_TITLE_PIXELS,
  OG_TOPIC_SAFE_BORDER,
  OG_TOPIC_SAFE_X,
  OG_TOPIC_TEXT_RATIO,
  OG_TOPIC_WIDTH,
  OG_TOPICS_DIR,
  SEO_CSS,
  SHELL_WARM_ATTR,
  SITE_NAME,
  SITE_ORIGIN,
  TITLE_PAGE_MAX,
  appHref,
  buildOgBackgroundSvg,
  buildSite,
  buildTopicOgSvg,
  buildWordEntries,
  checkTopicOgImagePixels,
  compareKazakhWords,
  coursePath,
  defaultOgImageAlt,
  discoverShellAssets,
  estimateOgTextWidth,
  parseShellAssets,
  escapeHtml,
  escapeXml,
  generateSite,
  grammarIdsOf,
  grammarListPath,
  grammarTitleSource,
  injectShellWarm,
  cheatListPath,
  cheatPath,
  makeDescription,
  ogTitleFontSize,
  ogTitleLayout,
  pageTitleText,
  parseFrontMatter,
  renderCheatBlock,
  renderMarkdown,
  renderSitemap,
  selectTopicOgExamples,
  siteStats,
  stripFrontMatter,
  topicOgBadgeText,
  topicOgImageFiles,
  topicOgImageUrl,
  topicPath,
  topicsListPath,
  truncateText,
  TITLE_MAX,
  WORDS_IN_SITEMAP,
  wordPath,
  wordSlug,
  wordTitleText,
  wordsHubPath,
  wrapOgTitle,
} from './build-seo.mjs'

const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(scriptsDir, '..')
const dataDir = path.join(rootDir, 'data')

const course = JSON.parse(readFileSync(path.join(dataDir, 'course.json'), 'utf8'))
const cheatIndex = JSON.parse(readFileSync(path.join(dataDir, 'cheatsheets', 'index.json'), 'utf8'))
const grammarIds = new Set(course.grammar.map((section) => section.id))
const categoryIds = new Set(course.categories.map((category) => category.id))
const cheatIds = new Set(cheatIndex.items.map((item) => item.id))

const sheetsById = new Map(
  cheatIndex.items.map((item) => [
    item.id,
    JSON.parse(readFileSync(path.join(dataDir, 'cheatsheets', item.id + '.json'), 'utf8')),
  ]),
)

const readGrammar = (id, lang) =>
  readFileSync(path.join(dataDir, 'grammar', id + '.' + lang + '.md'), 'utf8')

const wordsByTopic = new Map(
  course.categories.map((category) => [
    category.id,
    JSON.parse(readFileSync(path.join(dataDir, 'words', category.id + '.json'), 'utf8')).words,
  ]),
)
const totalWords = [...wordsByTopic.values()].reduce((sum, list) => sum + list.length, 0)

// Фикстура имён ассетов оболочки: тесты не зависят от dist/ и проверяют подстановку из сборки.
const SHELL_ASSETS = { script: 'assets/index-TESTmain.js', style: 'assets/index-TEST.css' }
const DIST_INDEX_FIXTURE = [
  '<!doctype html><html lang="ru"><head>',
  '  <script type="module" crossorigin src="./assets/index-TESTmain.js"></script>',
  `  <link rel="preload" as="style" crossorigin href="./assets/index-TEST.css" onload="this.rel='stylesheet'">`,
  '</head><body></body></html>',
].join('\n')

const site = buildSite({ dataDir, shellAssets: SHELL_ASSETS })
const pagesByPath = new Map(site.pages.map((page) => [page.urlPath, page]))
const pagePaths = new Set(site.pages.map((page) => page.urlPath))
const OLD_KINDS = ['grammar-list', 'cheat-list', 'grammar', 'cheat']
const ARTICLE_KINDS = ['grammar', 'cheat', 'topic', 'word']
const oldPages = site.pages.filter((page) => OLD_KINDS.includes(page.kind))
const newPages = site.pages.filter((page) => !OLD_KINDS.includes(page.kind))
const pagesOfKind = (kind) => site.pages.filter((page) => page.kind === kind)

// --- Вспомогательные проверки HTML и XML ---

function extractAnchors(html) {
  return [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => ({
    href: match[1],
    text: match[2].replace(/<[^>]+>/g, ''),
  }))
}

/** Ссылки с набором классов: разметка атрибутов разбирается, классы сравниваются как множество. */
function anchorRecords(html) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((match) => {
    const className = /\bclass="([^"]*)"/.exec(match[1])?.[1] ?? ''
    return {
      href: /\bhref="([^"]*)"/.exec(match[1])?.[1] ?? null,
      text: match[2].replace(/<[^>]+>/g, ''),
      classes: className.split(/\s+/).filter(Boolean),
      index: match.index,
    }
  })
}

/** Классы как множество: порядок токенов не важен, состав (лишний или пропавший класс) — важен. */
function sameClassSet(actualClasses, expectedClasses) {
  const actual = new Set(actualClasses)
  const expected = new Set(expectedClasses)
  return actual.size === expected.size && [...expected].every((token) => actual.has(token))
}

/** Первая ссылка с ровно ожидаемым набором классов (порядок классов в атрибуте не важен). */
function anchorByClassSet(html, expectedClasses) {
  return anchorRecords(html).find((anchor) => sameClassSet(anchor.classes, expectedClasses)) ?? null
}

/** Токены class из строки атрибутов: порядок атрибутов и пробелы/переносы не важны. */
function classTokens(attrs) {
  const className = /(?:^|\s)class="([^"]*)"/.exec(attrs)?.[1] ?? ''
  return className.split(/\s+/).filter(Boolean)
}

/** Абзацы фрагмента: классы как множество и внутренний HTML. */
function paragraphRecords(html) {
  return [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)].map((match) => ({
    classes: classTokens(match[1]),
    inner: match[2],
  }))
}

/** Наборы классов всех открывающих тегов фрагмента. */
function elementClasses(html) {
  return [...html.matchAll(/<[a-z][\w-]*\b([^>]*)>/gi)].map((match) => classTokens(match[1]))
}

function extractLinks(html) {
  return [...html.matchAll(/<link\b[^>]*>/g)].map((match) => match[0])
}

function findLink(html, rel, hreflang) {
  const pattern = new RegExp(
    '<link rel="' + rel + '"' + (hreflang ? ' hreflang="' + hreflang + '"' : '') + ' href="([^"]*)">',
  )
  return pattern.exec(html)?.[1] ?? null
}

function meta(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp('<meta\\s+(?:property|name)="' + escaped + '"\\s+content="([^"]*)"')
  return pattern.exec(html)?.[1] ?? null
}

function extractJsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) =>
    JSON.parse(match[1]),
  )
}

function anchorByClass(html, cls) {
  const pattern = new RegExp('<a class="[^"]*\\b' + cls + '\\b[^"]*" href="([^"]*)"')
  return pattern.exec(html)?.[1] ?? null
}

function warmScriptOf(html) {
  return new RegExp('<script ' + SHELL_WARM_ATTR + '>([\\s\\S]*?)<\\/script>').exec(html)?.[1] ?? null
}

function warmDataOf(html) {
  const script = warmScriptOf(html)
  expect(script, 'нет инлайн-скрипта прогрева').toBeTruthy()
  // Данные прогрева — JSON-объект в первом присваивании var/let/const:
  // не зависим от имени переменной и от однострочного форматирования.
  const assignment = /\b(?:var|let|const)\s+[A-Za-z_$][\w$]*\s*=\s*(?=\{)/.exec(script)
  expect(assignment, 'нет данных прогрева в скрипте').toBeTruthy()
  const start = assignment.index + assignment[0].length
  let depth = 0
  let inString = false
  let escaped = false
  let end = -1
  for (let i = start; i < script.length; i++) {
    const ch = script[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  expect(end, 'JSON данных прогрева не закрыт').toBeGreaterThan(-1)
  return JSON.parse(script.slice(start, end + 1))
}

function makeAnchor(href) {
  return {
    nodeType: 1,
    tagName: 'A',
    href,
    getAttribute(name) {
      return name === 'href' ? this.href : null
    },
    parentNode: { nodeType: 1, tagName: 'BODY', parentNode: null },
  }
}

/** Мини-окружение для инлайн-скрипта прогрева: документ, ссылки, события и Network Information API. */
function makeWarmHarness(
  html,
  {
    saveData = false,
    hoverNone = false,
    matchMedia = true,
    connection = true,
    appendChildThrows = false,
    matchMediaThrows = false,
    connectionThrows = false,
  } = {},
) {
  const script = warmScriptOf(html)
  if (!script) throw new Error('нет скрипта прогрева')
  const links = []
  const rootAttrs = {}
  const documentListeners = []
  const windowListeners = []
  let appendCalls = 0
  const root = {
    nodeType: 1,
    tagName: 'HTML',
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(rootAttrs, name) ? rootAttrs[name] : null
    },
    setAttribute(name, value) {
      rootAttrs[name] = String(value)
    },
    removeAttribute(name) {
      delete rootAttrs[name]
    },
    appendChild() {},
  }
  const head = {
    appendChild(node) {
      appendCalls += 1
      const fail =
        appendChildThrows === true ||
        (typeof appendChildThrows === 'number' && appendCalls <= appendChildThrows) ||
        (Array.isArray(appendChildThrows) && appendChildThrows.includes(appendCalls))
      if (fail) throw new Error('appendChild failed')
      links.push(node)
    },
    removeChild(node) {
      const index = links.indexOf(node)
      if (index !== -1) links.splice(index, 1)
    },
  }
  const document = {
    documentElement: root,
    head,
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        attrs: {},
        setAttribute(name, value) {
          this.attrs[name] = String(value)
        },
        getAttribute(name) {
          return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null
        },
      }
    },
    addEventListener(type, fn, capture) {
      documentListeners.push({ type, fn, capture })
    },
  }
  let matchMediaImpl
  if (matchMedia) {
    matchMediaImpl = matchMediaThrows
      ? () => {
          throw new Error('matchMedia failed')
        }
      : (query) => ({ matches: query === '(hover: none)' ? hoverNone : false })
  }
  const windowObj = {
    matchMedia: matchMediaImpl,
    addEventListener(type, fn, options) {
      windowListeners.push({ type, fn, options })
    },
  }
  const navigatorObj = connectionThrows
    ? {
        get connection() {
          throw new Error('connection denied')
        },
      }
    : connection
      ? { connection: { saveData } }
      : {}
  runInNewContext(script, { document, window: windowObj, navigator: navigatorObj })
  const fireDocument = (type, event) => {
    for (const listener of documentListeners) if (listener.type === type) listener.fn(event)
  }
  const fireWindow = (type, event) => {
    for (const listener of windowListeners) if (listener.type === type) listener.fn(event)
  }
  return { links, rootAttrs, documentListeners, windowListeners, fireDocument, fireWindow }
}

function resolveHref(pageUrlPath, href) {
  expect(href.startsWith('/'), 'ссылка не должна быть от корня: ' + href).toBe(false)
  expect(href.startsWith('//'), 'ссылка не должна быть протокол-относительной: ' + href).toBe(false)
  expect(/^[a-z]+:/i.test(href), 'ссылка не должна быть абсолютной: ' + href).toBe(false)
  return new URL(href, 'https://example.test' + pageUrlPath)
}

/** Почему маршрут приложения не принимается, или null, если маршрут корректен. */
function appRouteProblem(route) {
  if (!route.startsWith('#/')) return 'маршрут приложения должен начинаться с #/: ' + route
  const segments = route.slice(2).split('/').filter(Boolean)
  if (segments.length === 0) return null
  const [first, second, third] = segments
  if (first === 'grammar') {
    return second === undefined || grammarIds.has(second) ? null : 'неизвестный раздел грамматики: ' + second
  }
  if (first === 'cheats') {
    return second === undefined || cheatIds.has(second) ? null : 'неизвестная шпаргалка: ' + second
  }
  if (first === 'levels') {
    return segments.length === 1 ? null : 'лишние сегменты в #/levels'
  }
  if (first === 'lesson') {
    if (!categoryIds.has(second)) return 'неизвестная тема урока: ' + second
    if (!/^\d+$/.test(third ?? '')) return 'номер урока должен быть числом: ' + third
    if (Number(third) <= 0) return 'номер урока должен быть больше нуля: ' + third
    if (Number(third) > course.lessonsPerCategory) return 'номер урока больше ' + course.lessonsPerCategory + ': ' + third
    return null
  }
  if (first === 'test') {
    return second === undefined || LEVELS.includes(second) ? null : 'неизвестный уровень теста: ' + second
  }
  if (first === 'dict') {
    return second === undefined || second === 'all' || LEVELS.includes(second) || categoryIds.has(second)
      ? null
      : 'неизвестный фильтр словаря: ' + second
  }
  return 'Неизвестный маршрут приложения: ' + route
}

/**
 * Проблемы со ссылками страницы: каждая <a href> должна вести на существующую статическую
 * страницу или маршрут приложения. Возвращает список описаний; пустой список — всё в порядке.
 * Нарушения собираются, а не проверяются через expect на каждой ссылке: так обход 5558 страниц
 * с сотнями тысяч ссылок укладывается в секунды и не зависит от скорости раннера.
 */
function linkProblems(page) {
  const anchors = extractAnchors(page.html)
  const problems = []
  if (anchors.length <= 5) problems.push('мало ссылок на странице: ' + anchors.length + ' (' + page.urlPath + ')')
  for (const anchor of anchors) {
    const href = anchor.href
    if (href.startsWith('#')) {
      // Якорь на этой же странице (навигация по буквам хаба): цель должна существовать в разметке.
      const id = decodeURIComponent(href.slice(1))
      if (!id || !page.html.includes('id="' + id + '"')) {
        problems.push('якорь ведёт в никуда: ' + href + ' (' + page.urlPath + ')')
      }
      continue
    }
    if (href.startsWith('/')) {
      problems.push('ссылка не должна быть от корня или протокол-относительной: ' + href + ' (' + page.urlPath + ')')
      continue
    }
    if (/^[a-z]+:/i.test(href)) {
      problems.push('ссылка не должна быть абсолютной: ' + href + ' (' + page.urlPath + ')')
      continue
    }
    const url = new URL(href, 'https://example.test' + page.urlPath)
    if (url.pathname === '/' && url.hash.startsWith('#/')) {
      const problem = appRouteProblem(url.hash)
      if (problem) problems.push(problem + ' (' + page.urlPath + ')')
      continue
    }
    if (url.hash !== '') {
      problems.push('у статической ссылки не должно быть хеша: ' + anchor.href + ' (' + page.urlPath + ')')
    } else if (url.search !== '') {
      problems.push('у статической ссылки не должно быть query: ' + anchor.href + ' (' + page.urlPath + ')')
    } else if (url.pathname !== '/' && !pagePaths.has(url.pathname)) {
      problems.push('ссылка ' + anchor.href + ' со страницы ' + page.urlPath + ' ведёт на ' + url.pathname)
    }
  }
  return problems
}

function assertWellFormedXml(xml) {
  const text = String(xml)
  let i = 0
  const stack = []
  let roots = 0
  const checkText = (chunk, where) => {
    if (chunk.includes('<')) throw new Error('Неэкранированный < в тексте (' + where + ')')
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(chunk)) {
      throw new Error('Неэкранированный & в тексте (' + where + ')')
    }
  }
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    const chunk = lt === -1 ? text.slice(i) : text.slice(i, lt)
    if (stack.length > 0) {
      checkText(chunk, 'внутри корня')
    } else if (chunk.replace(/^\uFEFF/, '').trim()) {
      throw new Error('Текст вне корневого элемента XML: ' + JSON.stringify(chunk.slice(0, 40)))
    }
    if (lt === -1) break
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2)
      if (end === -1) throw new Error('Незакрытая инструкция обработки')
      i = end + 2
      continue
    }
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4)
      if (end === -1) throw new Error('Незакрытый комментарий')
      i = end + 3
      continue
    }
    const gt = text.indexOf('>', lt)
    if (gt === -1) throw new Error('Незакрытый тег')
    const raw = text.slice(lt + 1, gt)
    if (raw.startsWith('/')) {
      const name = raw.slice(1).trim()
      const open = stack.pop()
      if (open !== name) throw new Error('Несовпадающий закрывающий тег </' + name + '>, ожидался </' + open + '>')
      if (stack.length === 0) roots++
    } else {
      const selfClosing = raw.endsWith('/')
      const body = selfClosing ? raw.slice(0, -1) : raw
      const match = /^([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*"[^"<]*")*)\s*$/.exec(body)
      if (!match) throw new Error('Некорректный тег: <' + raw + '>')
      const name = match[1]
      const attrs = [...match[2].matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*"([^"<]*)"/g)]
      const seen = new Set()
      for (const attrMatch of attrs) {
        const attrName = attrMatch[1]
        if (seen.has(attrName)) throw new Error('Повтор атрибута ' + attrName)
        seen.add(attrName)
        if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(attrMatch[2])) {
          throw new Error('Неэкранированный & в атрибуте ' + attrName)
        }
      }
      if (stack.length === 0 && roots > 0) throw new Error('Второй корневой элемент')
      if (!selfClosing) stack.push(name)
      else if (stack.length === 0) roots++
    }
    i = gt + 1
  }
  if (stack.length) throw new Error('Незакрытые теги: ' + stack.join(', '))
  if (roots !== 1) throw new Error('Ожидался ровно один корневой элемент, найдено ' + roots)
}

function walkFiles(dir, base = dir) {
  const result = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) result.push(...walkFiles(full, base))
    else result.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return result
}

// --- Разбор CSS для проверок seo.css ---

/** Тело блока с указанным заголовком (@media …) с учётом вложенных фигурных скобок. */
function cssBlock(css, prelude) {
  const start = css.indexOf(prelude)
  if (start === -1) return ''
  const open = css.indexOf('{', start + prelude.length)
  if (open === -1) return ''
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return css.slice(open + 1, i)
    }
  }
  return ''
}

/** Правила CSS из фрагмента: селекторы и объявления; комментарии отбрасываются. */
function cssRules(fragment) {
  const rules = []
  const clean = fragment.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]
      .split(',')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    if (selectors.some((selector) => selector.startsWith('@'))) continue
    const declarations = {}
    for (const part of match[2].split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      declarations[part.slice(0, colon).trim()] = part.slice(colon + 1).replace(/\s+/g, ' ').trim()
    }
    rules.push({ selectors, declarations })
  }
  return rules
}

/** Объявления правил с точным набором селекторов: порядок свойств и пробелы не важны. */
function declarationsOf(fragment, selectors) {
  const wanted = selectors.slice().sort().join(',')
  const merged = {}
  for (const rule of cssRules(fragment)) {
    if (rule.selectors.slice().sort().join(',') === wanted) Object.assign(merged, rule.declarations)
  }
  return merged
}

/** Правила селектора в CSS вне мобильного блока @media (max-width: 719px). */
function baseCss(css) {
  const start = css.indexOf('@media (max-width: 719px)')
  return start === -1 ? css : css.slice(0, start)
}

// --- Обёртки прокручиваемых таблиц ---

/** Атрибуты открывающих тегов обёрток таблиц: проверка не зависит от порядка атрибутов. */
function tableWrapAttrs(html) {
  return [...String(html).matchAll(/<div\b[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => /class="[^"]*\btable-wrap\b[^"]*"/.test(tag))
    .map((tag) => {
      const attrs = {}
      for (const attr of tag.matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2]
      return attrs
    })
}

/** Декодирует сущности атрибута, закодированные escapeHtml (для сверки с исходным текстом). */
function decodeAttr(value) {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

// --- Тесты ---

describe('вспомогательные функции', () => {
  it('экранирует HTML и XML', () => {
    const raw = '<a href="x">&' + "'" + '</a>'
    expect(escapeHtml(raw)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;')
    expect(escapeXml(raw)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;')
  })

  it('разбирает YAML-шапку и убирает её из тела', () => {
    const raw = '---\r\nid: accusative\r\nkk: Табыс септігі\r\n---\r\n\r\nТекст статьи.\r\n'
    const parsed = parseFrontMatter(raw)
    expect(parsed.data).toEqual({ id: 'accusative', kk: 'Табыс септігі' })
    expect(parsed.body.trim()).toBe('Текст статьи.')
    expect(stripFrontMatter(raw)).toBe(parsed.body)
    expect(stripFrontMatter('Без шапки').trim()).toBe('Без шапки')
  })

  it('рендерит markdown: таблицы с thead/th, цитаты, списки и жирный', () => {
    const html = renderMarkdown(
      'Абзац с **жирным**.\n\n| Слово | Перевод |\n| --- | --- |\n| нан | хлеб |\n\n- один\n- два\n\n> цитата\n\n### Подзаголовок\n',
    )
    expect(tableWrapAttrs(html)).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Таблица: Слово, Перевод' },
    ])
    expect(html).toContain('<thead>')
    expect(html).toContain('<th>Слово</th>')
    expect(html).toContain('<td>нан</td>')
    expect(html).toContain('<strong>жирным</strong>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<blockquote>')
    expect(html).toContain('<h3>Подзаголовок</h3>')
    expect(html).not.toContain('| --- |')
  })

  it('каждая markdown-таблица получает фокусируемую обёртку с ролью и непустым именем на языке страницы', () => {
    const md =
      '| Слово | Перевод |\n| --- | --- |\n| нан | хлеб |\n\n| Слово | Пример |\n| --- | --- |\n| су | Мен су ішемін. |\n'
    const ru = renderMarkdown(md, 'ru')
    expect(tableWrapAttrs(ru)).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Таблица: Слово, Перевод' },
      { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Таблица: Слово, Пример' },
    ])
    for (const wrap of tableWrapAttrs(ru)) expect(wrap['aria-label']).not.toBe('')
    const en = renderMarkdown('| Word | "Meaning" & more |\n| --- | --- |\n| nan | bread |\n', 'en')
    expect(tableWrapAttrs(en)).toEqual([
      {
        class: 'table-wrap',
        tabindex: '0',
        role: 'group',
        'aria-label': 'Table: Word, &quot;Meaning&quot; &amp; more',
      },
    ])
  })

  it('таблица шпаргалки: обёртка фокусируется и названа подписью на языке страницы, без подписи — шапкой', () => {
    const block = {
      type: 'table',
      caption: { ru: 'Семь падежей', en: 'Seven cases' },
      head: { ru: ['Падеж', 'Вопрос'], en: ['Case', 'Question'] },
      rows: [['Атау', 'кім?']],
    }
    expect(tableWrapAttrs(renderCheatBlock(block, 'ru'))).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Семь падежей' },
    ])
    expect(tableWrapAttrs(renderCheatBlock(block, 'en'))).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Seven cases' },
    ])
    const noCaption = { ...block, caption: undefined }
    expect(tableWrapAttrs(renderCheatBlock(noCaption, 'ru'))).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Таблица: Падеж, Вопрос' },
    ])
    expect(tableWrapAttrs(renderCheatBlock(noCaption, 'en'))).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Table: Case, Question' },
    ])
    expect(renderCheatBlock({ type: 'note', text: { ru: 'Заметка', en: 'Note' } }, 'ru')).not.toContain('tabindex')
  })

  it('таблица шпаргалки: спецсимволы подписи и шапки экранируются в aria-label, инъекции нет', () => {
    const caption = '"><img src=x onerror=alert(1)> & \'кавычки\''
    const attackHead = ['" onmouseover="alert(1)', 'A & B < C']
    const block = {
      type: 'table',
      caption: { ru: caption, en: caption },
      head: { ru: attackHead, en: attackHead },
      rows: [['Атау', 'кім?']],
    }
    const html = renderCheatBlock(block, 'ru')
    // Сырой HTML из подписи и шапки не попадает в разметку.
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
    // Открывающий тег обёртки разбирается целиком и содержит ровно 4 атрибута: кавычки,
    // угловые скобки и амперсанд внутри имени экранированы (иначе тег оборвался бы или
    // в нём появились бы лишние атрибуты вроде onmouseover).
    expect(tableWrapAttrs(html)).toEqual([
      {
        class: 'table-wrap',
        tabindex: '0',
        role: 'region',
        'aria-label': '&quot;&gt;&lt;img src=x onerror=alert(1)&gt; &amp; &#39;кавычки&#39;',
      },
    ])
    const [wrap] = tableWrapAttrs(html)
    expect(wrap['aria-label']).not.toMatch(/[<>"]/)
    expect(decodeAttr(wrap['aria-label'])).toBe(caption)
    // Без подписи имя собирается из шапки: её спецсимволы тоже экранируются.
    const noCaption = renderCheatBlock({ ...block, caption: undefined }, 'en')
    expect(noCaption).not.toContain('<img')
    const [headWrap] = tableWrapAttrs(noCaption)
    expect(headWrap).toEqual({
      class: 'table-wrap',
      tabindex: '0',
      role: 'region',
      'aria-label': 'Table: &quot; onmouseover=&quot;alert(1), A &amp; B &lt; C',
    })
    expect(headWrap['aria-label']).not.toMatch(/[<>"]/)
    expect(decodeAttr(headWrap['aria-label'])).toBe('Table: " onmouseover="alert(1), A & B < C')
  })

  it('страницы грамматики: имена markdown-обёрток на языке страницы (en — «Table: …» без русского)', () => {
    const grammarPages = site.pages.filter((page) => page.kind === 'grammar')
    expect(grammarPages.length).toBeGreaterThan(0)
    expect(new Set(grammarPages.map((page) => page.lang))).toEqual(new Set(LANGS))
    for (const page of grammarPages) {
      const wraps = tableWrapAttrs(page.html)
      expect(wraps.length, page.urlPath + ': нет обёрток таблиц').toBeGreaterThan(0)
      const prefix = page.lang === 'en' ? 'Table: ' : 'Таблица: '
      for (const wrap of wraps) {
        expect(wrap.role, page.urlPath).toBe('group')
        expect(wrap.tabindex, page.urlPath).toBe('0')
        expect(wrap['aria-label'].startsWith(prefix), page.urlPath + ': ' + wrap['aria-label']).toBe(true)
        // На английской странице не должно быть русского шаблона (регресс: lang не передан в renderMarkdown);
        // казахские слова в заголовках столбцов (оқу, келу) при этом допустимы.
        if (page.lang === 'en') expect(wrap['aria-label'], page.urlPath).not.toContain('Таблица')
      }
    }
    const enAccusative = pagesByPath.get('/en/grammar/accusative/')
    expect(enAccusative, 'нет /en/grammar/accusative/').toBeTruthy()
    expect(tableWrapAttrs(enAccusative.html).map((wrap) => wrap['aria-label'])).toContain(
      'Table: Word, Whom? What?, Example',
    )
  })

  it('экранирует сырой HTML из markdown, включая таблицы и скрипты', () => {
    const html = renderMarkdown(
      'Текст <script>alert(1)</script> и <b>тег</b>\n\n<div onclick="x">блок</div>\n\n| a | b |\n| --- | --- |\n| <img src=x onerror=1> | 2 |\n',
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<div onclick')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=1&gt;')
  })

  it('делает описание из первого абзаца без разметки и укладывается в лимит', () => {
    const md = '---\nid: x\nkk: X\n---\n\n# Заголовок\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n> Цитата не абзац.\n\nПервый абзац с **жирным** и [ссылкой](https://example.com). Второе предложение.\n\nВторой абзац.\n'
    expect(makeDescription(md)).toBe('Первый абзац с жирным и ссылкой. Второе предложение.')
    expect(truncateText('коротко', 160)).toBe('коротко')
    const long = truncateText('слово '.repeat(80).trim(), 160)
    expect(long.length).toBeLessThanOrEqual(160)
    expect(long.endsWith('…')).toBe(true)
    const described = makeDescription(readGrammar('accusative', 'ru'))
    expect(described).not.toContain('**')
    expect(described.length).toBeGreaterThan(40)
    expect(described.length).toBeLessThanOrEqual(160)
  })
})

describe('ссылки на приложение: язык страницы', () => {
  it('appHref с русских страниц идёт без параметра, с английских — с ?lang=en', () => {
    expect(appHref('/grammar/accusative/', '/lesson/greetings/1')).toBe('../../#/lesson/greetings/1')
    expect(appHref('/course/', '/test/a1')).toBe('../#/test/a1')
    expect(appHref('/en/grammar/accusative/', '/lesson/greetings/1')).toBe('../../../?lang=en#/lesson/greetings/1')
    expect(appHref('/en/course/', '/test/a1')).toBe('../../?lang=en#/test/a1')
    for (const href of [
      appHref('/grammar/accusative/', '/lesson/greetings/1'),
      appHref('/en/grammar/accusative/', '/lesson/greetings/1'),
    ]) {
      // Ссылки остаются относительными, формат хеш-маршрута не меняется.
      expect(href.startsWith('/')).toBe(false)
      expect(/^[a-z]+:/i.test(href)).toBe(false)
      expect(href).toContain('#/lesson/greetings/1')
    }
  })

  it(
    'на всех английских страницах ссылки в приложение несут ?lang=en, на русских — без параметра',
    () => {
      const problems = []
      let appLinks = 0
      for (const page of site.pages) {
        const expectedSearch = page.urlPath.startsWith('/en/') ? '?lang=en' : ''
        for (const anchor of extractAnchors(page.html)) {
          const url = resolveHref(page.urlPath, anchor.href)
          if (url.pathname !== '/' || !url.hash.startsWith('#/')) continue
          appLinks++
          if (url.search !== expectedSearch) {
            problems.push(
              page.urlPath + ': ' + anchor.href + ' → query ' + JSON.stringify(url.search) + ', ожидалось ' + JSON.stringify(expectedSearch),
            )
          }
        }
      }
      expect(appLinks).toBeGreaterThan(0)
      expect(problems.length, problems.slice(0, 10).join('\n')).toBe(0)
    },
    60_000,
  )
})

describe('данные', () => {
  it('в данных нет HTML-тегов', () => {
    const hits = []
    const checkString = (value, where) => {
      if (typeof value === 'string') {
        if (/<\/?[a-zA-Z][^>]*>/.test(value)) hits.push(where + ': ' + value.slice(0, 80))
      } else if (Array.isArray(value)) {
        value.forEach((item, index) => checkString(item, where + '[' + index + ']'))
      } else if (value && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) checkString(item, where + '.' + key)
      }
    }
    for (const ref of course.grammar) {
      for (const lang of LANGS) checkString(readGrammar(ref.id, lang), ref.id + '.' + lang + '.md')
    }
    checkString(course, 'course.json')
    checkString(cheatIndex, 'cheatsheets/index.json')
    for (const [id, sheet] of sheetsById) checkString(sheet, 'cheatsheets/' + id + '.json')
    expect(hits).toEqual([])
  })

  it('содержит 28 разделов грамматики и 20 шпаргалок, все темы ссылаются на существующие разделы', () => {
    expect(course.grammar.length).toBe(28)
    expect(cheatIndex.items.length).toBe(20)
    for (const category of course.categories) {
      for (const id of grammarIdsOf(category)) {
        expect(grammarIds.has(id), 'тема ' + category.id + ' ссылается на неизвестный раздел ' + id).toBe(true)
      }
    }
  })
})

describe('страницы', () => {
  it('собирает 5560 страниц: старые разделы, лендинг, 54 страницы тем, хаб «Все слова» и 5400 страниц слов', () => {
    expect(site.pages.length).toBe(5560)
    expect(oldPages.length).toBe(100)
    expect(siteStats(site.data).levelsText).toBe('A1–C1')
    const counts = site.pages.reduce((acc, page) => {
      acc[page.kind] = (acc[page.kind] || 0) + 1
      return acc
    }, {})
    expect(counts).toEqual({
      'grammar-list': 2,
      'cheat-list': 2,
      grammar: 56,
      cheat: 40,
      course: 2,
      'topic-list': 2,
      'words-hub': 2,
      topic: 54,
      word: 5400,
    })
    expect(new Set(site.pages.map((page) => page.filePath)).size).toBe(5560)
    expect(new Set(site.pages.map((page) => page.urlPath)).size).toBe(5560)

    for (const ref of course.grammar) {
      for (const lang of LANGS) {
        const prefix = lang === 'en' ? '/en' : ''
        const urlPath = prefix + '/grammar/' + ref.id + '/'
        const page = pagesByPath.get(urlPath)
        expect(page, 'нет страницы ' + urlPath).toBeTruthy()
        expect(page.filePath).toBe(urlPath.slice(1) + 'index.html')
        expect(page.lang).toBe(lang)
        expect(page.level).toBe(ref.level)
      }
    }
    for (const item of cheatIndex.items) {
      for (const lang of LANGS) {
        const prefix = lang === 'en' ? '/en' : ''
        const urlPath = prefix + '/cheats/' + item.id + '/'
        const page = pagesByPath.get(urlPath)
        expect(page, 'нет страницы ' + urlPath).toBeTruthy()
        expect(page.filePath).toBe(urlPath.slice(1) + 'index.html')
        expect(page.lang).toBe(lang)
      }
    }
    for (const urlPath of ['/grammar/', '/en/grammar/', '/cheats/', '/en/cheats/']) {
      expect(pagesByPath.has(urlPath), 'нет списка ' + urlPath).toBe(true)
    }

    for (const lang of LANGS) {
      expect(pagesByPath.has(coursePath(lang)), 'нет лендинга ' + coursePath(lang)).toBe(true)
      expect(pagesByPath.has(topicsListPath(lang)), 'нет списка тем ' + topicsListPath(lang)).toBe(true)
      expect(pagesByPath.has(wordsHubPath(lang)), 'нет хаба ' + wordsHubPath(lang)).toBe(true)
    }
    for (const category of course.categories) {
      for (const lang of LANGS) {
        const urlPath = topicPath(lang, category.id)
        const page = pagesByPath.get(urlPath)
        expect(page, 'нет страницы темы ' + urlPath).toBeTruthy()
        expect(page.kind).toBe('topic')
        expect(page.filePath).toBe(urlPath.slice(1) + 'index.html')
        expect(page.lang).toBe(lang)
        expect(page.level).toBe(category.level)
      }
    }
  })

  it('у каждой страницы есть title, description, canonical, hreflang, Open Graph, Twitter и theme-color', () => {
    for (const page of site.pages) {
      const html = page.html
      expect(html.startsWith('<!doctype html>'), page.urlPath).toBe(true)
      expect(html).toContain('<html lang="' + page.lang + '">')
      expect(html).toContain('<meta charset="utf-8">')
      expect(html).toContain('name="viewport"')

      const titleTag = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? ''
      const description = meta(html, 'description')
      expect(titleTag.trim().length, 'пустой title у ' + page.urlPath).toBeGreaterThan(page.kind === 'word' ? 15 : 20)
      expect(titleTag).toBe(escapeHtml(page.title))
      expect(titleTag).toContain('Қазақ тілі')
      expect(description, 'пустой description у ' + page.urlPath).toBeTruthy()
      expect(description.trim().length).toBeGreaterThanOrEqual(40)
      expect(description.length).toBeLessThanOrEqual(200)
      expect(description).not.toContain('**')
      expect(description).not.toContain('<')
      expect(description).toBe(escapeHtml(page.description))

      const canonical = findLink(html, 'canonical')
      expect(canonical, page.urlPath).toBe(page.canonical)
      expect(canonical).toBe(SITE_ORIGIN + page.urlPath)
      const ruHref = findLink(html, 'alternate', 'ru')
      const enHref = findLink(html, 'alternate', 'en')
      const defaultHref = findLink(html, 'alternate', 'x-default')
      expect(ruHref, page.urlPath).toBeTruthy()
      expect(enHref, page.urlPath).toBeTruthy()
      expect(defaultHref, page.urlPath).toBeTruthy()
      expect(defaultHref).toBe(ruHref)
      expect(ruHref).toBe(page.urlPath.startsWith('/en/') ? SITE_ORIGIN + page.urlPath.slice(3) : SITE_ORIGIN + page.urlPath)
      expect(enHref).toContain(SITE_ORIGIN + '/en/')
      expect(page.canonical).toBe(page.lang === 'ru' ? ruHref : enHref)

      expect(meta(html, 'og:title')).toBe(titleTag)
      expect(meta(html, 'og:description')).toBe(description)
      expect(meta(html, 'og:type')).toBe(ARTICLE_KINDS.includes(page.kind) ? 'article' : 'website')
      expect(meta(html, 'og:url')).toBe(page.canonical)
      const expectedOgImage = page.kind === 'topic' ? topicOgImageUrl(page.lang, page.id) : OG_IMAGE
      expect(meta(html, 'og:image')).toBe(expectedOgImage)
      expect(OG_IMAGE).toBe('https://learn.qazaqstan.world/og-image.png')
      expect(meta(html, 'og:image:width')).toBe('1200')
      expect(meta(html, 'og:image:height')).toBe('630')
      expect(meta(html, 'og:image:alt')).toBeTruthy()
      expect(meta(html, 'twitter:card')).toBe('summary_large_image')
      expect(meta(html, 'twitter:title')).toBe(titleTag)
      expect(meta(html, 'twitter:description')).toBe(description)
      expect(meta(html, 'twitter:image')).toBe(expectedOgImage)
      expect(meta(html, 'theme-color')).toBeTruthy()
    }
  }, 60_000)

  it('у каждой страницы один h1, хлебные крошки, уровень и lang="kk" у казахских фрагментов', () => {
    for (const page of site.pages) {
      const html = page.html
      expect((html.match(/<h1[\s>]/g) || []).length, 'h1 у ' + page.urlPath).toBe(1)
      expect(html).toContain('class="breadcrumbs"')
      expect(html).toContain('aria-current="page"')

      const ref = page.kind === 'grammar' ? course.grammar.find((s) => s.id === page.id) : null
      const sheet = page.kind === 'cheat' ? sheetsById.get(page.id) : null
      if (ref) {
        expect(html).toContain('<p class="kk" lang="kk">' + escapeHtml(ref.kk) + '</p>')
        expect(html).toContain('>' + ref.level.toUpperCase() + '<')
        expect((html.match(/lang="kk"/g) || []).length).toBe(2)
      }
      if (sheet) {
        let cells = 0
        for (const block of sheet.blocks) {
          if (block.type === 'table') for (const row of block.rows) cells += row.length
          if (block.type === 'list') cells += block.items.length
        }
        expect(html).toContain('<p class="kk" lang="kk">' + escapeHtml(sheet.kk) + '</p>')
        expect(html).toContain('>' + sheet.level.toUpperCase() + '<')
        expect(
          (html.match(/lang="kk"/g) || []).length,
          'не все казахские ячейки помечены lang="kk" в ' + page.urlPath,
        ).toBe(2 + cells)
      }
    }
  }, 60_000)

  it('страницы без JavaScript приложения и внешних запросов: JSON-LD, инлайн-прогрев и относительные ассеты', () => {
    for (const page of site.pages) {
      const html = page.html
      const scriptTags = html.match(/<script\b[^>]*>/g) || []
      const jsonLd = extractJsonLd(html)
      const warmTag = '<script ' + SHELL_WARM_ATTR + '>'
      expect(scriptTags.filter((tag) => tag === warmTag).length, page.urlPath).toBe(1)
      expect(scriptTags.length, page.urlPath).toBe(jsonLd.length + 1)
      for (const tag of scriptTags) expect(tag === '<script type="application/ld+json">' || tag === warmTag, page.urlPath).toBe(true)
      expect(html).not.toMatch(/<script[^>]+src=/i)
      expect(html).not.toMatch(/<script[^>]+type="module"/i)
      // Разметки прогрева нет, пока нет намерения: инлайн-скрипт только вешает обработчики.
      expect(html).not.toMatch(/<link[^>]+rel="(?:prefetch|preload|modulepreload)"/i)
      const warmCode = warmScriptOf(html)
      expect(warmCode, page.urlPath).toBeTruthy()
      expect(warmCode).not.toMatch(/fetch\(|XMLHttpRequest|import\(|new Image|\.src\s*=/)
      expect(html).not.toMatch(/<img\b/i)
      expect(html).not.toMatch(/<iframe\b/i)
      expect(html).not.toContain('@import')
      expect(html).not.toMatch(/url\(\s*['"]?https?:/i)

      const links = extractLinks(html)
      for (const tag of links) {
        if (tag.includes('rel="canonical"') || tag.includes('rel="alternate"')) continue
        const href = /href="([^"]*)"/.exec(tag)?.[1] ?? ''
        expect(href.startsWith('http') || href.startsWith('//') || href.startsWith('/'), 'внешний или абсолютный ассет: ' + tag).toBe(false)
      }
      for (const anchor of extractAnchors(html)) {
        expect(anchor.href.startsWith('http') || anchor.href.startsWith('//') || anchor.href.startsWith('/'), 'абсолютная ссылка: ' + anchor.href).toBe(false)
      }
      const stylesheet = /<link rel="stylesheet" href="([^"]*)">/.exec(html)?.[1] ?? ''
      expect(stylesheet.endsWith(CSS_FILE), page.urlPath).toBe(true)
    }
  }, 60_000)

  it('старые 100 страниц: JSON-LD валиден — BreadcrumbList и LearningResource/CollectionPage с названием, описанием, языком и уровнем', () => {
    expect(oldPages.length).toBe(100)
    for (const page of oldPages) {
      const blocks = extractJsonLd(page.html)
      expect(blocks.length, page.urlPath).toBe(2)
      const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
      const entity = blocks.find((block) => block['@type'] !== 'BreadcrumbList')
      expect(breadcrumb, page.urlPath).toBeTruthy()
      expect(Array.isArray(breadcrumb.itemListElement)).toBe(true)
      expect(breadcrumb.itemListElement.length).toBeGreaterThanOrEqual(2)
      expect(breadcrumb.itemListElement[0].position).toBe(1)
      expect(breadcrumb.itemListElement.at(-1).item).toBe(page.canonical)
      breadcrumb.itemListElement.forEach((item, index) => {
        expect(item['@type']).toBe('ListItem')
        expect(item.position).toBe(index + 1)
        expect(typeof item.name).toBe('string')
        expect(item.name.length).toBeGreaterThan(0)
        expect(item.item.startsWith(SITE_ORIGIN + '/')).toBe(true)
      })

      expect(entity, page.urlPath).toBeTruthy()
      expect(['LearningResource', 'Article', 'CollectionPage']).toContain(entity['@type'])
      expect(typeof entity.name).toBe('string')
      expect(entity.name.length).toBeGreaterThan(0)
      expect(typeof entity.description).toBe('string')
      expect(entity.description.length).toBeGreaterThanOrEqual(40)
      expect(entity.inLanguage).toBe(page.lang)
      expect(entity.url).toBe(page.canonical)
      if (page.kind === 'grammar' || page.kind === 'cheat') {
        expect(['LearningResource', 'Article']).toContain(entity['@type'])
        expect(entity.educationalLevel, 'нет уровня в JSON-LD у ' + page.urlPath).toBe(page.level.toUpperCase())
      } else {
        expect(entity['@type']).toBe('CollectionPage')
      }
    }
  })

  // Обход 5558 страниц за один проход: нарушения копятся в списке и проверяются одним expect.
  // Явный таймаут 60 с с запасом: на медленном раннере GitHub прежние 5 с по умолчанию не хватало.
  it(
    'все ссылки ведут на существующие страницы или маршруты приложения',
    () => {
      const problems = []
      for (const page of site.pages) {
        for (const problem of linkProblems(page)) problems.push(problem)
      }
      expect(problems.length, problems.slice(0, 10).join('\n')).toBe(0)
    },
    60_000,
  )

  it('разделы грамматики: контент из markdown с таблицами, темы, интерактивная версия и соседи', () => {
    const ordered = course.grammar
    for (const lang of LANGS) {
      const prefix = lang === 'en' ? '/en' : ''
      for (let index = 0; index < ordered.length; index++) {
        const ref = ordered[index]
        const page = pagesByPath.get(prefix + '/grammar/' + ref.id + '/')
        const html = page.html
        const body = stripFrontMatter(readGrammar(ref.id, lang))

        expect(html).toContain('<h1>' + escapeHtml(ref.title[lang]) + '</h1>')
        // Заголовок блока «Темы курса» — обычный текст, а не исходник функции из TEXT.
        const topicsHeading = lang === 'ru' ? 'Темы курса с этим разделом' : 'Course topics using this section'
        const topicsTitleMatch = /<h2 id="topics-title">([^<]*)<\/h2>/.exec(html)
        expect(topicsTitleMatch, 'нет h2#topics-title на ' + page.urlPath).toBeTruthy()
        expect(topicsTitleMatch[1], page.urlPath).toBe(escapeHtml(topicsHeading))
        expect(html).not.toContain('id: ' + ref.id)
        expect(html).not.toContain('**')

        const bodyTables = (body.match(/^\|(?:\s*:?-+:?\s*\|)+[ \t]*$/gm) || []).length
        expect((html.match(/<table>/g) || []).length, 'таблиц на ' + page.urlPath).toBe(bodyTables)
        expect((html.match(/<thead>/g) || []).length).toBe(bodyTables)
        expect((html.match(/<th[\s>]/g) || []).length).toBeGreaterThanOrEqual(bodyTables * 2)
        expect(html).not.toMatch(/\|\s*---/)
        const bodyHeadings = (body.match(/^### /gm) || []).length
        expect((html.match(/<h3[\s>]/g) || []).length).toBe(bodyHeadings)

        // Интерактивная версия в приложении.
        const appAnchors = extractAnchors(html)
          .map((anchor) => resolveHref(page.urlPath, anchor.href))
          .filter((url) => url.pathname === '/' && url.hash.startsWith('#/'))
        expect(appAnchors.map((url) => url.hash)).toContain('#/grammar/' + ref.id)

        // Уроки тем, где используется раздел (основной или дополнительный).
        const topics = course.categories.filter((category) => grammarIdsOf(category).includes(ref.id))
        const lessonHashes = appAnchors.map((url) => url.hash).filter((hash) => hash.startsWith('#/lesson/'))
        expect(new Set(lessonHashes)).toEqual(new Set(topics.map((category) => '#/lesson/' + category.id + '/1')))
        for (const category of topics) {
          expect(html).toContain(escapeHtml(category.name[lang]))
        }

        // Соседние разделы.
        const prevHref = anchorByClass(html, 'prev')
        const nextHref = anchorByClass(html, 'next')
        if (index > 0) {
          expect(prevHref, 'нет предыдущего у ' + page.urlPath).toBeTruthy()
          expect(resolveHref(page.urlPath, prevHref).pathname).toBe(prefix + '/grammar/' + ordered[index - 1].id + '/')
        } else {
          expect(prevHref).toBeNull()
        }
        if (index + 1 < ordered.length) {
          expect(nextHref, 'нет следующего у ' + page.urlPath).toBeTruthy()
          expect(resolveHref(page.urlPath, nextHref).pathname).toBe(prefix + '/grammar/' + ordered[index + 1].id + '/')
        } else {
          expect(nextHref).toBeNull()
        }

        // Ссылки на список, язык-переключатель и соседний языковой вариант.
        const anchors = extractAnchors(html)
        const hrefs = anchors.map((anchor) => anchor.href)
        expect(hrefs).toContain(prefix === '' ? '../../grammar/' : '../../../en/grammar/')
        const otherLang = lang === 'ru' ? 'en' : 'ru'
        const switchTag = new RegExp('<a href="([^"]*)" hreflang="' + otherLang + '"').exec(html)
        expect(switchTag, 'нет переключателя языка на ' + page.urlPath).toBeTruthy()
        expect(resolveHref(page.urlPath, switchTag[1]).pathname).toBe(
          (otherLang === 'en' ? '/en' : '') + '/grammar/' + ref.id + '/',
        )
      }
    }
  })

  it('шпаргалки: summary и все блоки на языке страницы, интерактивная версия и соседи', () => {
    const ordered = cheatIndex.items
    for (const lang of LANGS) {
      const prefix = lang === 'en' ? '/en' : ''
      for (let index = 0; index < ordered.length; index++) {
        const item = ordered[index]
        const sheet = sheetsById.get(item.id)
        const page = pagesByPath.get(prefix + '/cheats/' + item.id + '/')
        const html = page.html

        expect(html).toContain('<h1>' + escapeHtml(sheet.title[lang]) + '</h1>')
        expect(html).toContain('<p class="summary">' + escapeHtml(sheet.summary[lang]) + '</p>')

        let headCells = 0
        let rows = 0
        for (const block of sheet.blocks) {
          expect(html, 'блок не отрендерен в ' + page.urlPath).toContain(renderCheatBlock(block, lang))
          if (block.type === 'table') {
            if (block.caption?.[lang]) expect(html).toContain('<h2>' + escapeHtml(block.caption[lang]) + '</h2>')
            headCells += block.head[lang].length
            rows += block.rows.length + 1
            for (const row of block.rows) {
              for (const cell of row) {
                expect(html).toContain('<td>')
                if (typeof cell === 'string') {
                  expect(html).toContain('lang="kk">' + escapeHtml(cell) + '</span>')
                } else {
                  expect(html).toContain(escapeHtml(cell[lang]))
                }
              }
            }
          }
          if (block.type === 'note') {
            expect(html).toContain('<p class="note">' + escapeHtml(block.text[lang]) + '</p>')
          }
          if (block.type === 'list') {
            for (const cell of block.items) {
              if (typeof cell === 'string') expect(html).toContain('lang="kk">' + escapeHtml(cell) + '</span>')
              else expect(html).toContain(escapeHtml(cell[lang]))
            }
          }
        }
        expect((html.match(/<th scope="col">/g) || []).length, 'заголовков таблиц в ' + page.urlPath).toBe(headCells)
        expect((html.match(/<tr>/g) || []).length, 'строк таблиц в ' + page.urlPath).toBe(rows)

        const appAnchors = extractAnchors(html)
          .map((anchor) => resolveHref(page.urlPath, anchor.href))
          .filter((url) => url.pathname === '/' && url.hash.startsWith('#/'))
        expect(appAnchors.map((url) => url.hash)).toContain('#/cheats/' + sheet.id)

        const prevHref = anchorByClass(html, 'prev')
        const nextHref = anchorByClass(html, 'next')
        if (index > 0) expect(resolveHref(page.urlPath, prevHref).pathname).toBe(prefix + '/cheats/' + ordered[index - 1].id + '/')
        else expect(prevHref).toBeNull()
        if (index + 1 < ordered.length) {
          expect(resolveHref(page.urlPath, nextHref).pathname).toBe(prefix + '/cheats/' + ordered[index + 1].id + '/')
        } else {
          expect(nextHref).toBeNull()
        }

        const otherLang = lang === 'ru' ? 'en' : 'ru'
        const switchTag = new RegExp('<a href="([^"]*)" hreflang="' + otherLang + '"').exec(html)
        expect(switchTag, 'нет переключателя языка на ' + page.urlPath).toBeTruthy()
        expect(resolveHref(page.urlPath, switchTag[1]).pathname).toBe(
          (otherLang === 'en' ? '/en' : '') + '/cheats/' + sheet.id + '/',
        )
      }
    }
  })

  it('списки: все разделы сгруппированы по уровням, с краткими описаниями', () => {
    for (const lang of LANGS) {
      const prefix = lang === 'en' ? '/en' : ''

      const grammarPage = pagesByPath.get(prefix + '/grammar/')
      const grammarHtml = grammarPage.html
      expect(grammarHtml).toContain('<h1>' + (lang === 'ru' ? 'Грамматика казахского языка' : 'Kazakh grammar') + '</h1>')
      const levelTitles = LEVELS.filter((level) => course.grammar.some((section) => section.level === level))
      const headingPositions = levelTitles.map((level) => {
        const marker = 'id="level-' + level + '">' + (lang === 'ru' ? 'Уровень ' : 'Level ') + level.toUpperCase() + '</h2>'
        const position = grammarHtml.indexOf(marker)
        expect(position, 'нет группы уровня ' + level + ' в ' + grammarPage.urlPath).toBeGreaterThan(-1)
        return position
      })
      expect([...headingPositions].sort((a, b) => a - b)).toEqual(headingPositions)
      for (const section of course.grammar) {
        expect(grammarHtml).toContain(escapeHtml(section.title[lang]))
        expect(grammarHtml).toContain('lang="kk">' + escapeHtml(section.kk) + '</span>')
        expect(grammarHtml).toContain(escapeHtml(makeDescription(stripFrontMatter(readGrammar(section.id, lang)))))
      }
      expect((grammarHtml.match(/lang="kk"/g) || []).length).toBe(1 + course.grammar.length)

      const cheatPage = pagesByPath.get(prefix + '/cheats/')
      const cheatHtml = cheatPage.html
      expect(cheatHtml).toContain('<h1>' + (lang === 'ru' ? 'Шпаргалки по казахскому языку' : 'Kazakh cheat sheets') + '</h1>')
      const cheatLevels = LEVELS.filter((level) => cheatIndex.items.some((item) => item.level === level))
      for (const level of cheatLevels) {
        const marker = 'id="level-' + level + '">' + (lang === 'ru' ? 'Уровень ' : 'Level ') + level.toUpperCase() + '</h2>'
        expect(cheatHtml.indexOf(marker), 'нет группы уровня ' + level + ' в ' + cheatPage.urlPath).toBeGreaterThan(-1)
      }
      for (const item of cheatIndex.items) {
        expect(cheatHtml).toContain(escapeHtml(item.title[lang]))
        expect(cheatHtml).toContain('lang="kk">' + escapeHtml(item.kk) + '</span>')
        expect(cheatHtml).toContain(escapeHtml(item.summary[lang]))
      }
      expect((cheatHtml.match(/lang="kk"/g) || []).length).toBe(1 + cheatIndex.items.length)
    }
  })

  it('ссылки списков ведут на страницы разделов', () => {
    for (const page of site.pages) {
      if (page.kind !== 'grammar-list' && page.kind !== 'cheat-list') continue
      const prefix = page.lang === 'en' ? '/en' : ''
      const anchors = extractAnchors(page.html)
      const paths = new Set(anchors.map((anchor) => resolveHref(page.urlPath, anchor.href).pathname))
      if (page.kind === 'grammar-list') {
        for (const section of course.grammar) expect(paths.has(prefix + '/grammar/' + section.id + '/')).toBe(true)
      } else {
        for (const item of cheatIndex.items) expect(paths.has(prefix + '/cheats/' + item.id + '/')).toBe(true)
      }
      // Ссылка на интерактивный список в приложении.
      const hashes = anchors.map((anchor) => resolveHref(page.urlPath, anchor.href)).map((url) => url.hash)
      expect(hashes).toContain(page.kind === 'grammar-list' ? '#/grammar' : '#/cheats')
    }
  })

  it('старые страницы: заголовки, блок тем и подвал на месте', () => {
    for (const lang of LANGS) {
      const prefix = lang === 'en' ? '/en' : ''
      const topicsHeading = lang === 'ru' ? 'Темы курса с этим разделом' : 'Course topics using this section'
      const footerOf = (page) => /<footer class="site-footer">([\s\S]*?)<\/footer>/.exec(page.html)?.[1] ?? ''
      const footerInfoOf = (page) => {
        const urls = extractAnchors(footerOf(page)).map((anchor) => resolveHref(page.urlPath, anchor.href))
        return {
          paths: new Set(urls.map((url) => url.pathname)),
          hashes: new Set(urls.filter((url) => url.pathname === '/' && url.hash).map((url) => url.hash)),
        }
      }
      const expectedFooterPaths = ['/', coursePath(lang), topicsListPath(lang)]
      const expectedFooterHashes = ['#/grammar', '#/cheats', '#/levels']
      const assertFooter = (page) => {
        const footer = footerInfoOf(page)
        for (const target of expectedFooterPaths) {
          expect(footer.paths.has(target), 'нет ссылки ' + target + ' в подвале ' + page.urlPath).toBe(true)
        }
        for (const hash of expectedFooterHashes) {
          expect(footer.hashes.has(hash), 'нет ссылки ' + hash + ' в подвале ' + page.urlPath).toBe(true)
        }
      }

      for (const ref of course.grammar) {
        const page = pagesByPath.get(prefix + '/grammar/' + ref.id + '/')
        const html = page.html
        expect(html).toContain('<h1>' + escapeHtml(ref.title[lang]) + '</h1>')
        expect((html.match(/<h2 id="topics-title">/g) || []).length, page.urlPath).toBe(1)
        expect(/<h2 id="topics-title">([^<]*)<\/h2>/.exec(html)?.[1], page.urlPath).toBe(escapeHtml(topicsHeading))
        expect(html).toContain(lang === 'ru' ? 'Открыть раздел в тренажёре' : 'Open this section in the trainer')
        assertFooter(page)
      }
      for (const item of cheatIndex.items) {
        const page = pagesByPath.get(prefix + '/cheats/' + item.id + '/')
        const sheet = sheetsById.get(item.id)
        expect(page.html).toContain('<h1>' + escapeHtml(sheet.title[lang]) + '</h1>')
        expect(page.html).toContain('<p class="summary">' + escapeHtml(sheet.summary[lang]) + '</p>')
        expect(page.html).not.toContain('id="topics-title"')
        assertFooter(page)
      }
      for (const listPath of [grammarListPath(lang), cheatListPath(lang)]) {
        assertFooter(pagesByPath.get(listPath))
      }
    }
  })
})

describe('главная: index.html', () => {
  const indexHtml = readFileSync(path.join(rootDir, 'index.html'), 'utf8')
  const blocks = extractJsonLd(indexHtml)

  it('содержит валидный JSON-LD: WebSite, WebApplication и Organization', () => {
    expect(blocks.length).toBe(3)
    const byType = Object.fromEntries(blocks.map((block) => [block['@type'], block]))
    expect(Object.keys(byType).sort()).toEqual(['Organization', 'WebApplication', 'WebSite'])
    for (const block of blocks) {
      expect(block['@context']).toBe('https://schema.org')
      expect(typeof block['@id']).toBe('string')
    }

    const website = byType.WebSite
    expect(website.url).toBe(SITE_ORIGIN + '/')
    expect(website.name).toBe('Қазақ тілі')
    expect(website.inLanguage).toEqual(['ru', 'en'])
    expect(website.publisher['@id']).toBe(byType.Organization['@id'])

    const app = byType.WebApplication
    expect(app.applicationCategory).toBe('EducationalApplication')
    expect(app.inLanguage).toEqual(['ru', 'en'])
    expect(app.isAccessibleForFree).toBe(true)
    expect(app.offers['@type']).toBe('Offer')
    expect(Number(app.offers.price)).toBe(0)
    expect(app.offers.priceCurrency).toBeTruthy()
    expect(app.isPartOf['@id']).toBe(website['@id'])

    const org = byType.Organization
    expect(org.name).toBe('Қазақ тілі')
    expect(org.url).toBe(SITE_ORIGIN + '/')
    expect(org.logo.startsWith(SITE_ORIGIN + '/')).toBe(true)

    // На сайте нет поиска по статическим страницам — SearchAction не выдумываем.
    expect(indexHtml).not.toContain('SearchAction')
    expect(indexHtml).not.toContain('potentialAction')
  })

  it('есть twitter:title и twitter:description, остальные ключевые теги на месте', () => {
    expect(meta(indexHtml, 'twitter:card')).toBe('summary_large_image')
    expect(meta(indexHtml, 'twitter:title')).toBe(meta(indexHtml, 'og:title'))
    expect(meta(indexHtml, 'twitter:description')).toBe(meta(indexHtml, 'og:description'))
    expect(meta(indexHtml, 'twitter:image')).toBe(OG_IMAGE)
    expect(/<link rel="canonical" href="([^"]+)" \/>/.exec(indexHtml)?.[1]).toBe(SITE_ORIGIN + '/')
    expect(indexHtml).toContain('<script type="module" src="/src/main.tsx"></script>')
  })
})

describe('лендинг курса /course/', () => {
  const stats = siteStats(site.data)

  for (const lang of LANGS) {
    const urlPath = coursePath(lang)
    const page = pagesByPath.get(urlPath)
    const ru = lang === 'ru'

    it(urlPath + ': заголовок, кнопки в тренажёр и числа из данных', () => {
      expect(page, 'нет ' + urlPath).toBeTruthy()
      expect(page.kind).toBe('course')
      const html = page.html
      expect(html).toContain('<h1>' + (ru ? 'Курс казахского языка с нуля' : 'Kazakh course from scratch') + '</h1>')

      const resolved = extractAnchors(html).map((anchor) => resolveHref(urlPath, anchor.href))
      const hashes = resolved.filter((url) => url.pathname === '/' && url.hash.startsWith('#/')).map((url) => url.hash)
      expect(hashes).toContain('#/lesson/greetings/1')
      expect(hashes).toContain('#/test/a1')
      // Со страницы /en/… ссылки в приложение несут ?lang=en, с русской — без параметра.
      const prefix = ru ? '../' : '../../?lang=en'
      expect(html).toContain('href="' + prefix + '#/lesson/greetings/1">' + (ru ? 'Начать первый урок' : 'Start the first lesson') + '</a>')
      expect(html).toContain('href="' + prefix + '#/test/a1">' + (ru ? 'Пройти тест уровня' : 'Take the level test') + '</a>')
      expect(
        anchorByClassSet(html, ['button', 'button-secondary']),
        urlPath + ': нет кнопки с классами button и button-secondary',
      ).toBeTruthy()

      // Числа берутся из data/course.json и data/words.
      expect(stats.topics).toBe(27)
      expect(stats.lessons).toBe(108)
      expect(stats.words).toBe(2700)
      expect(totalWords).toBe(2700)
      for (const number of [stats.topics, stats.lessons, stats.words, stats.grammar, stats.cheats]) {
        expect(html, 'нет числа ' + number + ' на ' + urlPath).toContain(String(number))
      }
      expect(html).not.toContain('undefined')
    })

    it(urlPath + ': ссылки на темы, грамматику и шпаргалки существуют', () => {
      const paths = new Set(extractAnchors(page.html).map((anchor) => resolveHref(urlPath, anchor.href).pathname))
      expect(paths.has(topicsListPath(lang))).toBe(true)
      expect(paths.has(grammarListPath(lang))).toBe(true)
      expect(paths.has(cheatListPath(lang))).toBe(true)
    })

    it(urlPath + ': FAQPage JSON-LD совпадает с видимым блоком вопросов', () => {
      const blocks = extractJsonLd(page.html)
      expect(blocks.length).toBe(2)
      const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
      expect(breadcrumb.itemListElement.length).toBe(2)
      expect(breadcrumb.itemListElement.at(-1).item).toBe(page.canonical)
      const faq = blocks.find((block) => block['@type'] === 'FAQPage')
      expect(faq, 'нет FAQPage на ' + urlPath).toBeTruthy()
      expect(faq.name).toBe(ru ? 'Курс казахского языка с нуля' : 'Kazakh course from scratch')
      expect(faq.description).toBe(page.description)
      expect(faq.inLanguage).toBe(lang)
      expect(faq.url).toBe(page.canonical)
      expect(faq.mainEntity.length).toBeGreaterThanOrEqual(5)
      expect(faq.mainEntity.length).toBeLessThanOrEqual(7)
      for (const question of faq.mainEntity) {
        expect(question['@type']).toBe('Question')
        expect(question.acceptedAnswer['@type']).toBe('Answer')
        expect(question.acceptedAnswer.text.length).toBeGreaterThan(30)
        // Вопрос и ответ видны на странице без JavaScript.
        expect(page.html).toContain('<h3>' + escapeHtml(question.name) + '</h3>')
        expect(page.html).toContain('<p>' + escapeHtml(question.acceptedAnswer.text) + '</p>')
      }
    })
  }

  it('лендинг ничего не обещает сверх продукта', () => {
    for (const page of pagesOfKind('course')) {
      expect(page.html).not.toMatch(/App Store|Google Play|синхронизац|проверен[оы]? носител|native speaker/i)
    }
  })
})

describe('список тем /topics/', () => {
  for (const lang of LANGS) {
    const urlPath = topicsListPath(lang)
    const page = pagesByPath.get(urlPath)

    it(urlPath + ': 27 тем по уровням, ссылки на страницы тем и JSON-LD ItemList', () => {
      expect(page, 'нет ' + urlPath).toBeTruthy()
      expect(page.kind).toBe('topic-list')
      const html = page.html
      expect(html).toContain('<h1>' + (lang === 'ru' ? 'Темы курса казахского языка' : 'Kazakh course topics') + '</h1>')
      const anchors = extractAnchors(html)
      const resolved = anchors.map((anchor) => resolveHref(urlPath, anchor.href))
      const paths = new Set(resolved.map((url) => url.pathname))
      for (const category of course.categories) {
        expect(paths.has(topicPath(lang, category.id)), 'нет ссылки на ' + topicPath(lang, category.id)).toBe(true)
        expect(html).toContain(escapeHtml(category.name[lang]))
        expect(html).toContain('lang="kk">' + escapeHtml(category.kk) + '</span>')
      }
      const positions = LEVELS.filter((level) => course.categories.some((c) => c.level === level)).map((level) => {
        const marker = 'id="level-' + level + '">' + (lang === 'ru' ? 'Уровень ' : 'Level ') + level.toUpperCase() + '</h2>'
        const position = html.indexOf(marker)
        expect(position, 'нет группы уровня ' + level).toBeGreaterThan(-1)
        return position
      })
      expect([...positions].sort((a, b) => a - b)).toEqual(positions)
      expect((html.match(/lang="kk"/g) || []).length).toBe(1 + course.categories.length)

      const blocks = extractJsonLd(html)
      expect(blocks.length).toBe(2)
      const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
      expect(breadcrumb.itemListElement.length).toBe(2)
      expect(breadcrumb.itemListElement.at(-1).item).toBe(page.canonical)
      const collection = blocks.find((block) => block['@type'] === 'CollectionPage')
      expect(collection.name.length).toBeGreaterThan(10)
      expect(collection.description).toBe(page.description)
      expect(collection.inLanguage).toBe(lang)
      expect(collection.url).toBe(page.canonical)
      expect(collection.mainEntity['@type']).toBe('ItemList')
      expect(collection.mainEntity.numberOfItems).toBe(course.categories.length)
      expect(collection.mainEntity.itemListElement.map((item) => item.url)).toEqual(
        course.categories.map((category) => SITE_ORIGIN + topicPath(lang, category.id)),
      )

      // Переход в тренажёр и ссылки на другие разделы.
      const hashes = resolved.filter((url) => url.pathname === '/' && url.hash.startsWith('#/')).map((url) => url.hash)
      expect(hashes.length).toBeGreaterThan(0)
      expect(paths.has(coursePath(lang))).toBe(true)
      expect(paths.has(grammarListPath(lang))).toBe(true)
      expect(paths.has(cheatListPath(lang))).toBe(true)
    })
  }
})

describe('страницы тем /topics/<id>/', () => {
  it('у каждой темы есть ru и en страница со 100 словами, примерами и переводами', () => {
    for (const category of course.categories) {
      const words = wordsByTopic.get(category.id)
      expect(words.length, 'слов в теме ' + category.id).toBe(100)
      for (const lang of LANGS) {
        const prefix = lang === 'en' ? '/en' : ''
        const urlPath = topicPath(lang, category.id)
        const page = pagesByPath.get(urlPath)
        expect(page, 'нет ' + urlPath).toBeTruthy()
        const html = page.html
        const expectedH1 = lang === 'ru' ? 'Казахские слова по теме „' + category.name[lang] + '“' : 'Kazakh words: ' + category.name[lang]
        expect(html).toContain('<h1>' + escapeHtml(expectedH1) + '</h1>')
        expect(page.title).toContain(category.name[lang])
        expect(page.description).toContain(category.name[lang])
        expect(page.description).toContain('100')
        expect(html).toContain('>' + category.level.toUpperCase() + '<')

        // Все 100 слов: казахское слово, перевод, пример и перевод примера.
        for (const word of words) {
          expect(html).toContain('<strong lang="kk">' + escapeHtml(word.kk) + '</strong>')
          expect(html).toContain('<td>' + escapeHtml(word[lang].w) + '</td>')
          expect(html).toContain(
            '<span lang="kk">' + escapeHtml(word.ex) + '</span><span class="ex-tr">' + escapeHtml(word[lang].ex) + '</span>',
          )
        }
        // Бренд в шапке, название темы по-казахски и по два казахских фрагмента на слово.
        expect((html.match(/lang="kk"/g) || []).length).toBe(2 + words.length * 2)
        // Таблица слов остаётся настоящей таблицей: thead с th scope="col" (скрыт только визуально на мобильном).
        // Внутри <table> нет отступов и переносов между тегами — это запас размера страницы темы.
        expect(html).toContain('<div class="table-wrap word-list"><table class="word-table"><thead><tr><th scope="col">')
        expect(html).toContain('</thead><tbody><tr><td>')
        expect(html).toContain('</tbody></table></div>')
        const tableHtml = /<table class="word-table">[\s\S]*?<\/table>/.exec(html)?.[0] ?? ''
        expect(tableHtml, page.urlPath).not.toMatch(/>\s+</)
        expect((html.match(/<tr>/g) || []).length).toBe(1 + words.length)

        // 4 урока темы в приложении и словарь темы.
        const anchors = extractAnchors(html)
        const resolved = anchors.map((anchor) => resolveHref(urlPath, anchor.href))
        const hashes = resolved.filter((url) => url.pathname === '/' && url.hash.startsWith('#/')).map((url) => url.hash)
        for (let n = 1; n <= course.lessonsPerCategory; n++) {
          expect(hashes, 'нет урока ' + n + ' на ' + urlPath).toContain('#/lesson/' + category.id + '/' + n)
        }
        expect(hashes).toContain('#/dict/' + category.id)

        // Статические ссылки: разделы грамматики темы и шпаргалки уровня.
        const paths = new Set(resolved.map((url) => url.pathname))
        for (const id of grammarIdsOf(category)) {
          expect(paths.has(prefix + '/grammar/' + id + '/'), 'нет грамматики ' + id + ' на ' + urlPath).toBe(true)
        }
        const cheats = cheatIndex.items.filter((item) => item.level === category.level)
        expect(cheats.length).toBeGreaterThan(0)
        for (const item of cheats) {
          expect(paths.has(prefix + '/cheats/' + item.id + '/'), 'нет шпаргалки ' + item.id + ' на ' + urlPath).toBe(true)
        }
        // Ссылки из таблицы слов на страницы отдельных слов.
        for (const entry of buildWordEntries(words, course.lessonSize)) {
          expect(paths.has(wordPath(lang, category.id, entry.slug)), 'нет ссылки на слово ' + entry.slug + ' на ' + urlPath).toBe(true)
        }
        expect(paths.has(topicsListPath(lang))).toBe(true)
        expect(paths.has(coursePath(lang))).toBe(true)

        // Переключатель языка и соседние темы.
        const otherLang = lang === 'ru' ? 'en' : 'ru'
        const switchTag = new RegExp('<a href="([^"]*)" hreflang="' + otherLang + '"').exec(html)
        expect(switchTag, 'нет переключателя языка на ' + urlPath).toBeTruthy()
        expect(resolveHref(urlPath, switchTag[1]).pathname).toBe(topicPath(otherLang, category.id))
        const index = course.categories.findIndex((c) => c.id === category.id)
        const prevHref = anchorByClass(html, 'prev')
        const nextHref = anchorByClass(html, 'next')
        if (index > 0) {
          expect(resolveHref(urlPath, prevHref).pathname).toBe(topicPath(lang, course.categories[index - 1].id))
        } else {
          expect(prevHref).toBeNull()
        }
        if (index + 1 < course.categories.length) {
          expect(resolveHref(urlPath, nextHref).pathname).toBe(topicPath(lang, course.categories[index + 1].id))
        } else {
          expect(nextHref).toBeNull()
        }
      }
    }
  })

  it('JSON-LD страниц тем: BreadcrumbList и CollectionPage с ItemList из 100 слов', () => {
    for (const category of course.categories) {
      const words = wordsByTopic.get(category.id)
      for (const lang of LANGS) {
        const page = pagesByPath.get(topicPath(lang, category.id))
        const blocks = extractJsonLd(page.html)
        expect(blocks.length, page.urlPath).toBe(2)
        const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
        expect(breadcrumb.itemListElement.length).toBe(3)
        expect(breadcrumb.itemListElement.at(-1).item).toBe(page.canonical)
        expect(breadcrumb.itemListElement[1].item).toBe(SITE_ORIGIN + topicsListPath(lang))
        const collection = blocks.find((block) => block['@type'] === 'CollectionPage')
        expect(collection.name.length).toBeGreaterThan(10)
        expect(collection.description).toBe(page.description)
        expect(collection.inLanguage).toBe(lang)
        expect(collection.url).toBe(page.canonical)
        expect(collection.mainEntity['@type']).toBe('ItemList')
        expect(collection.mainEntity.numberOfItems).toBe(words.length)
        expect(collection.mainEntity.itemListElement.length).toBe(words.length)
        const entries = buildWordEntries(words, course.lessonSize)
        collection.mainEntity.itemListElement.forEach((item, i) => {
          expect(item['@type']).toBe('ListItem')
          expect(item.position).toBe(i + 1)
          expect(item.name).toBe(words[i].kk)
          expect(item.description).toBe(words[i][lang].w)
          expect(item.url).toBe(SITE_ORIGIN + wordPath(lang, category.id, entries[i].slug))
        })
      }
    }
  })
})

describe('OG-превью страниц тем /topics/<id>/', () => {
  const topicPages = pagesOfKind('topic')
  const topicOgFiles = topicOgImageFiles(site.data)

  function decodeXml(value) {
    return value
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  }

  function titleLinesOf(svg) {
    return [...svg.matchAll(/<text x="80" y="\d+" font-family="[^"]*" font-weight="700" font-size="(\d+)" fill="#ffffff">([^<]*)<\/text>/g)].map(
      (match) => ({ size: Number(match[1]), text: decodeXml(match[2]) }),
    )
  }

  // Синтетическая полоса заголовка для буферов checkTopicOgImagePixels: пиксели «текста» в [300..499]×[300..302] попадают в неё.
  const SYNTH_TITLE_BAND = { left: OG_TOPIC_MARGIN, top: 280, right: OG_TOPIC_WIDTH - OG_TOPIC_MARGIN, bottom: 340 }

  function makeOgBuffers() {
    const width = OG_TOPIC_WIDTH
    const height = OG_TOPIC_HEIGHT
    const background = Buffer.alloc(width * height * 4)
    for (let i = 0; i < background.length; i += 4) {
      background[i] = 14
      background[i + 1] = 143
      background[i + 2] = 168
      background[i + 3] = 255
    }
    const paintWhite = (buffer, x, y) => {
      const i = (y * width + x) * 4
      buffer[i] = 255
      buffer[i + 1] = 255
      buffer[i + 2] = 255
      buffer[i + 3] = 255
    }
    const good = Buffer.from(background)
    for (let i = 0; i < OG_TOPIC_MIN_TEXT_PIXELS + 50; i++) {
      paintWhite(good, 300 + (i % 200), 300 + Math.floor(i / 200))
    }
    return { width, height, background, paintWhite, good }
  }

  // Шрифтовой конфиг как в renderTopicOgImages: Onest из node_modules + системные шрифты (или отключённые для И-1).
  function renderOgSvg(svg, { systemFonts = true, onest = true } = {}) {
    const fontDir = path.join(rootDir, 'node_modules', '@fontsource-variable', 'onest', 'files')
    const fontFiles = onest
      ? [
          'onest-cyrillic-wght-normal.woff2',
          'onest-cyrillic-ext-wght-normal.woff2',
          'onest-latin-wght-normal.woff2',
        ]
          .map((name) => path.join(fontDir, name))
          .filter((file) => existsSync(file))
      : []
    return new Resvg(svg, {
      fitTo: { mode: 'width', value: OG_TOPIC_WIDTH },
      font: { fontFiles, loadSystemFonts: systemFonts, defaultFontFamily: 'Onest' },
    }).render()
  }

  it('у каждой страницы темы свой og:image и twitter:image в /og/topics/, RU и EN различаются, все 54 адреса уникальны', () => {
    expect(topicPages.length).toBe(54)
    const images = new Set()
    for (const category of course.categories) {
      for (const lang of LANGS) {
        const page = pagesByPath.get(topicPath(lang, category.id))
        const image = meta(page.html, 'og:image')
        expect(image, page.urlPath).toBe(topicOgImageUrl(lang, category.id))
        expect(image).toMatch(/^https:\/\/learn\.qazaqstan\.world\/og\/topics\/[a-z]+(?:-en)?\.png$/)
        expect(image).not.toBe(OG_IMAGE)
        expect(image).not.toContain('/assets/')
        expect(meta(page.html, 'twitter:image'), page.urlPath).toBe(image)
        expect(meta(page.html, 'og:image:width')).toBe('1200')
        expect(meta(page.html, 'og:image:height')).toBe('630')
        expect(meta(page.html, 'og:image:type')).toBe('image/png')
        const alt = meta(page.html, 'og:image:alt')
        expect(alt, page.urlPath).toBeTruthy()
        expect(alt).toContain(escapeHtml(category.name[lang]))
        const otherLang = lang === 'ru' ? 'en' : 'ru'
        expect(image, 'адрес ' + lang + ' и ' + otherLang + ' совпал у ' + category.id).not.toBe(
          topicOgImageUrl(otherLang, category.id),
        )
        expect(alt).not.toBe(meta(pagesByPath.get(topicPath(otherLang, category.id)).html, 'og:image:alt'))
        images.add(image)
      }
    }
    expect(images.size).toBe(54)
  })

  it('у остальных страниц og:image, twitter:image и alt остались общими', () => {
    const others = site.pages.filter((page) => page.kind !== 'topic')
    expect(others.length).toBeGreaterThan(0)
    for (const page of others) {
      expect(meta(page.html, 'og:image'), page.urlPath).toBe(OG_IMAGE)
      expect(meta(page.html, 'twitter:image'), page.urlPath).toBe(OG_IMAGE)
      expect(meta(page.html, 'og:image:alt'), page.urlPath).toBe(escapeHtml(defaultOgImageAlt(page.lang)))
      expect(meta(page.html, 'og:image:width')).toBe('1200')
      expect(meta(page.html, 'og:image:height')).toBe('630')
      expect(meta(page.html, 'og:image:type')).toBe('image/png')
    }
  })

  it('JSON-LD CollectionPage страницы темы: image совпадает с og:image; у страниц без og:image и остальных типов полей image нет', () => {
    let withImage = 0
    for (const page of topicPages) {
      const blocks = extractJsonLd(page.html)
      const collection = blocks.find((block) => block['@type'] === 'CollectionPage')
      const ogImage = meta(page.html, 'og:image')
      if (!ogImage) {
        expect(collection.image, page.urlPath).toBeUndefined()
        continue
      }
      expect(collection.image, page.urlPath).toBe(ogImage)
      expect(collection.image, page.urlPath).toBe(topicOgImageUrl(page.lang, page.id))
      expect(collection.image, page.urlPath).toMatch(/^https:\/\/learn\.qazaqstan\.world\/og\/topics\/[a-z]+(?:-en)?\.png$/)
      for (const block of blocks) {
        if (block === collection) continue
        expect(block.image, page.urlPath + ' ' + block['@type']).toBeUndefined()
      }
      withImage += 1
    }
    expect(withImage, 'страниц тем с image').toBe(54)
    const otherPages = site.pages.filter((page) => page.kind !== 'topic')
    expect(otherPages.length).toBeGreaterThan(0)
    for (const page of otherPages) {
      for (const block of extractJsonLd(page.html)) {
        expect(block.image, page.urlPath + ' ' + block['@type']).toBeUndefined()
      }
    }
  }, 60_000)

  it('topicOgImageFiles: 54 картинки — по одной на тему и язык, пути в og/topics/, RU и EN различаются текстом', () => {
    expect(topicOgFiles.length).toBe(54)
    expect(topicOgFiles.length).toBe(course.categories.length * LANGS.length)
    const files = new Set(topicOgFiles.map((item) => item.file))
    expect(files.size).toBe(54)
    for (const item of topicOgFiles) {
      expect(item.file.startsWith(OG_TOPICS_DIR + '/')).toBe(true)
      expect(item.file).toMatch(/^og\/topics\/[a-z]+(?:-en)?\.png$/)
      expect(item.file).not.toContain('assets/')
      expect(item.svg).toContain('width="1200" height="630" viewBox="0 0 1200 630"')
    }
    for (const category of course.categories) {
      const ru = topicOgFiles.find((item) => item.id === category.id && item.lang === 'ru')
      const en = topicOgFiles.find((item) => item.id === category.id && item.lang === 'en')
      expect(ru.file).toBe('og/topics/' + category.id + '.png')
      expect(en.file).toBe('og/topics/' + category.id + '-en.png')
      expect(ru.svg, 'RU и EN картинка темы ' + category.id + ' совпали').not.toBe(en.svg)
      expect(titleLinesOf(ru.svg).map((line) => line.text).join(' ')).toBe(category.name.ru)
      expect(titleLinesOf(en.svg).map((line) => line.text).join(' ')).toBe(category.name.en)
      expect(ru.svg).toContain('>' + escapeXml(category.kk) + '<')
      expect(en.svg).toContain('>' + escapeXml(category.kk) + '<')
      const wordCount = wordsByTopic.get(category.id).length
      const ruBadge = topicOgBadgeText('ru', category.level, wordCount)
      const enBadge = topicOgBadgeText('en', category.level, wordCount)
      expect(ruBadge).toContain(category.level.toUpperCase())
      expect(enBadge).toContain(category.level.toUpperCase())
      expect(ruBadge).toContain(String(wordCount))
      expect(enBadge).toContain(String(wordCount))
      expect(ru.svg).toContain(ruBadge)
      expect(en.svg).toContain(enBadge)
    }
  })

  it('buildTopicOgSvg: экранирует XML в названии, казахском названии и примерах', () => {
    const svg = buildTopicOgSvg({
      lang: 'ru',
      name: 'A&B<C>"D\'E',
      kk: 'Қазақ & <тілі>',
      level: 'b1',
      wordCount: 100,
      examples: [{ kk: 'сүт & "нан"', tr: 'молоко <еда>' }],
    })
    expect(svg).toContain('width="1200" height="630" viewBox="0 0 1200 630"')
    expect(svg).toContain('A&amp;B&lt;C&gt;&quot;D&apos;E')
    expect(svg).toContain('Қазақ &amp; &lt;тілі&gt;')
    expect(svg).toContain('сүт &amp; &quot;нан&quot; — молоко &lt;еда&gt;')
    expect(svg).not.toContain('<C>')
    expect(svg).not.toContain('<тілі>')
    expect(svg).not.toContain('<еда>')
    expect(svg).toContain('B1 · 100 слов')
  })

  it('buildTopicOgSvg: длинное название переносится максимум на две строки, уменьшает кегль и остаётся в полях', () => {
    const shortSvg = buildTopicOgSvg({ lang: 'ru', name: 'Глаголы', kk: 'Етістіктер', level: 'a1', wordCount: 100 })
    const shortLines = titleLinesOf(shortSvg)
    expect(shortLines.length).toBe(1)
    expect(shortLines[0].size).toBe(84)

    const longName =
      'Очень длинное название темы курса казахского языка для проверки переноса строк и подобранного кегля'
    const longSvg = buildTopicOgSvg({ lang: 'ru', name: longName, kk: 'Ұзын атау', level: 'c1', wordCount: 100 })
    const longLines = titleLinesOf(longSvg)
    expect(longLines.length).toBe(2)
    expect(longLines.map((line) => line.text).join(' ')).toBe(longName)
    const maxLineWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
    for (const line of longLines) {
      expect(line.size).toBeLessThan(84)
      expect(line.size * line.text.length * OG_TOPIC_TEXT_RATIO).toBeLessThanOrEqual(maxLineWidth)
    }

    // Одно длинное слово без пробелов делится по символам, а не ужимается до 14 px одной строкой.
    const hugeWord = 'а'.repeat(120)
    const hugeLines = titleLinesOf(buildTopicOgSvg({ lang: 'ru', name: hugeWord, kk: '', level: 'a1', wordCount: 100 }))
    expect(hugeLines.length).toBe(2)
    expect(hugeLines.map((line) => line.text).join('')).toBe(hugeWord)
    for (const line of hugeLines) {
      expect(line.size).toBeGreaterThanOrEqual(20)
      expect(line.size * line.text.length * OG_TOPIC_TEXT_RATIO).toBeLessThanOrEqual(maxLineWidth)
    }
  })

  it('buildTopicOgSvg: длинное слово после короткого делится по символам, длинное kk ужимается до 24 px с многоточием', () => {
    const name = 'Тема ' + 'ы'.repeat(120)
    const svg = buildTopicOgSvg({ lang: 'ru', name, kk: 'қ'.repeat(120), level: 'a1', wordCount: 100 })
    const lines = titleLinesOf(svg)
    expect(lines.length).toBe(2)
    expect(lines.map((line) => line.text).join('')).toBe(name)
    const maxLineWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
    for (const line of lines) {
      expect(line.size, line.text).toBeGreaterThanOrEqual(20)
      expect(line.size * line.text.length * OG_TOPIC_TEXT_RATIO).toBeLessThanOrEqual(maxLineWidth)
    }
    const kkMatch =
      /<text x="80" y="\d+" font-family="[^"]*" font-weight="500" font-size="(\d+)" fill="#e4f6fa">([^<]*)<\/text>/.exec(svg)
    expect(kkMatch).toBeTruthy()
    const kkSize = Number(kkMatch[1])
    const kkText = decodeXml(kkMatch[2])
    expect(kkSize).toBeGreaterThanOrEqual(24)
    expect(kkText.endsWith('…')).toBe(true)
    expect(kkSize * kkText.length * OG_TOPIC_TEXT_RATIO).toBeLessThanOrEqual(maxLineWidth)
  })

  it('примеры слов на картинке: до трёх, каждый — казахское слово с переводом на язык страницы, все чипы помещаются в строку', () => {
    const maxLineWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
    for (const category of course.categories) {
      for (const lang of LANGS) {
        const words = wordsByTopic.get(category.id)
        const examples = selectTopicOgExamples(words, lang)
        expect(examples.length, category.id + '/' + lang).toBeGreaterThan(0)
        expect(examples.length).toBeLessThanOrEqual(3)
        let width = 0
        for (const [i, example] of examples.entries()) {
          const word = words.find((item) => item.kk === example.kk)
          expect(word, 'нет слова ' + example.kk + ' в ' + category.id).toBeTruthy()
          expect(example.tr).toBe(word[lang].w)
          width += Math.round(estimateOgTextWidth(example.kk + ' — ' + example.tr, 26) + 48) + (i ? 12 : 0)
        }
        expect(width, 'чипы не помещаются: ' + category.id + '/' + lang).toBeLessThanOrEqual(maxLineWidth)
      }
    }
  })

  it('проверка растра: синтетика — фон без текста и пиксель в защитном поле ловятся, текст в центре проходит', () => {
    const { width, height, background, paintWhite, good } = makeOgBuffers()
    const opts = { titleBand: SYNTH_TITLE_BAND }

    const empty = Buffer.from(background)
    const emptyResult = checkTopicOgImagePixels(empty, background, opts)
    expect(emptyResult.ok).toBe(false)
    expect(emptyResult.problems.join(' ')).toContain('текст не найден')
    expect(emptyResult.problems.join(' ')).toContain('в полосе заголовка')
    expect(emptyResult.textPixels).toBeLessThan(OG_TOPIC_MIN_TEXT_PIXELS)

    const goodResult = checkTopicOgImagePixels(good, background, opts)
    expect(goodResult.ok, goodResult.problems.join('; ')).toBe(true)
    expect(goodResult.textPixels).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TEXT_PIXELS)
    expect(goodResult.titlePixels).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TITLE_PIXELS)
    expect(goodResult.borderPixels).toBe(0)

    const edgePoints = [
      [0, 0],
      [width - 1, 300],
      [width - OG_TOPIC_SAFE_BORDER, 300],
      [600, 0],
      [600, height - 1],
      [OG_TOPIC_SAFE_BORDER - 1, 400],
    ]
    for (const [x, y] of edgePoints) {
      const bad = Buffer.from(good)
      paintWhite(bad, x, y)
      const badResult = checkTopicOgImagePixels(bad, background, opts)
      expect(badResult.ok, 'пиксель на краю x=' + x + ' y=' + y).toBe(false)
      expect(badResult.problems.join(' '), 'пиксель на краю x=' + x + ' y=' + y).toContain('защитном поле')
    }

    // Битый буфер и отсутствие эталонного фона — понятная ошибка, а не исключение.
    expect(checkTopicOgImagePixels(good.subarray(0, 4000), background, opts).ok).toBe(false)
    expect(checkTopicOgImagePixels(good, null, opts).ok).toBe(false)
  })

  it('проверка растра: безопасное поле 80 px и полоса заголовка ловятся по отдельности (L1/L2)', () => {
    expect(OG_TOPIC_SAFE_X).toBe(OG_TOPIC_MARGIN)
    expect(OG_TOPIC_SAFE_X).toBeGreaterThanOrEqual(80)
    expect(OG_TOPIC_MIN_TITLE_PIXELS).toBeGreaterThan(0)
    const { width, background, paintWhite, good } = makeOgBuffers()
    const opts = { titleBand: SYNTH_TITLE_BAND }
    const safeRight = width - OG_TOPIC_MARGIN

    // Светлый пиксель в зоне 1120..1176 (за полем 80 px, но внутри старых внешних 24 px):
    // старый контроль границы его не видит (borderPixels=0), а контроль безопасного поля ловит.
    const beyond = Buffer.from(good)
    paintWhite(beyond, safeRight + 10, 300)
    const beyondResult = checkTopicOgImagePixels(beyond, background, opts)
    expect(beyondResult.ok).toBe(false)
    expect(beyondResult.borderPixels).toBe(0)
    expect(beyondResult.maxLightX).toBe(safeRight + 10)
    expect(beyondResult.problems.join(' ')).toContain('безопасным полем ' + OG_TOPIC_SAFE_X + ' px')
    expect(beyondResult.problems.join(' ')).toContain('maxLightX=' + (safeRight + 10))

    // Граница поля справа: maxLightX = 1120 допустим, 1121 — уже нарушение.
    const atRightLimit = Buffer.from(good)
    paintWhite(atRightLimit, safeRight, 300)
    const atRightResult = checkTopicOgImagePixels(atRightLimit, background, opts)
    expect(atRightResult.maxLightX).toBe(safeRight)
    expect(atRightResult.ok, atRightResult.problems.join('; ')).toBe(true)
    const overRight = Buffer.from(good)
    paintWhite(overRight, safeRight + 1, 300)
    const overRightResult = checkTopicOgImagePixels(overRight, background, opts)
    expect(overRightResult.ok).toBe(false)
    expect(overRightResult.maxLightX).toBe(safeRight + 1)
    expect(overRightResult.problems.join(' ')).toContain('maxLightX=' + (safeRight + 1))

    // Граница поля слева: minLightX = 80 допустим, 79 — нарушение с фактическим значением.
    const atLeftLimit = Buffer.from(good)
    paintWhite(atLeftLimit, OG_TOPIC_MARGIN, 300)
    const atLeftResult = checkTopicOgImagePixels(atLeftLimit, background, opts)
    expect(atLeftResult.minLightX).toBe(OG_TOPIC_MARGIN)
    expect(atLeftResult.ok, atLeftResult.problems.join('; ')).toBe(true)
    const overLeft = Buffer.from(good)
    paintWhite(overLeft, OG_TOPIC_MARGIN - 1, 300)
    const overLeftResult = checkTopicOgImagePixels(overLeft, background, opts)
    expect(overLeftResult.ok).toBe(false)
    expect(overLeftResult.minLightX).toBe(OG_TOPIC_MARGIN - 1)
    expect(overLeftResult.problems.join(' ')).toContain('minLightX=' + (OG_TOPIC_MARGIN - 1))

    // Светлых пикселей достаточно (старый порог «текст найден» пройден), но все вне полосы заголовка — L2.
    const noTitle = Buffer.from(background)
    for (let i = 0; i < OG_TOPIC_MIN_TEXT_PIXELS + 50; i++) {
      paintWhite(noTitle, 300 + (i % 200), 450 + Math.floor(i / 200))
    }
    const noTitleResult = checkTopicOgImagePixels(noTitle, background, opts)
    expect(noTitleResult.textPixels).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TEXT_PIXELS)
    expect(noTitleResult.titlePixels).toBe(0)
    expect(noTitleResult.ok).toBe(false)
    expect(noTitleResult.borderPixels).toBe(0)
    expect(noTitleResult.problems.join(' ')).toContain('в полосе заголовка светлых пикселей 0')
    expect(noTitleResult.problems.join(' ')).toContain('заголовок не отрисован')

    // Без полосы заголовка проверка не отключается молча (fail closed).
    const missingBand = checkTopicOgImagePixels(good, background)
    expect(missingBand.ok).toBe(false)
    expect(missingBand.problems.join(' ')).toContain('не задана полоса заголовка')
  })

  it('реальный рендер: выборка самых широких заголовков в полях и с текстом (страж коэффициента)', () => {
    // Коэффициент обязан быть консервативным: при 0.6 заголовки DejaVu Sans Bold вылезали
    // за безопасное поле 80 px (greetings.png доходил до x=1199 из 1200 и обрезался краем).
    expect(OG_TOPIC_TEXT_RATIO).toBeGreaterThanOrEqual(0.72)
    const ranked = topicOgFiles
      .map((item) => {
        const category = course.categories.find((entry) => entry.id === item.id)
        const lines = wrapOgTitle(category.name[item.lang])
        const size = ogTitleFontSize(lines)
        const widest = Math.max(...lines.map((line) => estimateOgTextWidth(line, size)))
        return { ...item, widest }
      })
      .sort((a, b) => b.widest - a.widest || a.file.localeCompare(b.file))
    const sample = ranked.slice(0, 6)
    expect(sample.length).toBe(6)
    const render = (svg) =>
      new Resvg(svg, {
        fitTo: { mode: 'width', value: OG_TOPIC_WIDTH },
        font: { fontFiles: [], loadSystemFonts: true, defaultFontFamily: 'Onest' },
      }).render()
    const background = render(buildOgBackgroundSvg()).pixels
    const safeRight = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN
    for (const item of sample) {
      const image = render(item.svg)
      // pixels — геттер, отдающий копию буфера: читаем один раз, иначе цикл по пикселям копирует 3 МБ на каждый пиксель.
      const pixels = image.pixels
      const check = checkTopicOgImagePixels(pixels, background, {
        width: image.width,
        height: image.height,
        titleBand: item.titleBand,
      })
      expect(check.problems, item.file).toEqual([])
      expect(check.textPixels, item.file).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TEXT_PIXELS)
      expect(check.titlePixels, item.file).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TITLE_PIXELS)
      expect(check.minLightX, item.file + ': левый край светлых пикселей').toBeGreaterThanOrEqual(OG_TOPIC_MARGIN)
      expect(check.maxLightX, item.file + ': правый край светлых пикселей').toBeLessThanOrEqual(safeRight)
      let maxBrightX = -1
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const i = (y * image.width + x) * 4
          if (pixels[i] >= 210 && pixels[i + 1] >= 220 && pixels[i + 2] >= 220 && x > maxBrightX) {
            maxBrightX = x
          }
        }
      }
      expect(maxBrightX, item.file + ': правый край светлых пикселей').toBeLessThanOrEqual(safeRight)
    }
  }, 30_000)

  it('реальный рендер: синтетический заголовок из широких букв отвергается проверкой растра (L3)', () => {
    const background = renderOgSvg(buildOgBackgroundSvg()).pixels
    const safeRight = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN
    // «М» в Onest Bold фактически шире оценки 0.75 em: 13 букв в одной строке 84 px
    // проходят оценку ширины (819 ≤ 1120), но реально доходят до x ≈ 1158 — за поле 80 px.
    const name = 'М'.repeat(13)
    const lines = wrapOgTitle(name)
    const size = ogTitleFontSize(lines)
    expect(lines.length).toBe(1)
    expect(size).toBe(84)
    expect(estimateOgTextWidth(lines[0], size)).toBeLessThanOrEqual(safeRight - OG_TOPIC_MARGIN)
    const svg = buildTopicOgSvg({ lang: 'ru', name, kk: '', level: 'a1', wordCount: 100, examples: [] })
    const image = renderOgSvg(svg)
    const check = checkTopicOgImagePixels(image.pixels, background, {
      width: image.width,
      height: image.height,
      titleBand: ogTitleLayout(name).titleBand,
    })
    expect(check.ok).toBe(false)
    expect(check.maxLightX).toBeGreaterThan(safeRight)
    expect(check.maxLightX).toBeLessThanOrEqual(OG_TOPIC_WIDTH - OG_TOPIC_SAFE_BORDER)
    // Старый контроль внешних 24 px переполнение в полосе 80 px не видит.
    expect(check.borderPixels, 'внешние 24 px чисты').toBe(0)
    expect(check.problems.join(' ')).toContain('безопасным полем ' + OG_TOPIC_SAFE_X + ' px')
    expect(check.problems.join(' ')).toContain('maxLightX=' + check.maxLightX)
    expect(check.titlePixels).toBeGreaterThanOrEqual(OG_TOPIC_MIN_TITLE_PIXELS)

    // Заголовок из 16 «Ш» доходит до правого края холста (x=1199) и тоже отвергается.
    const clippedName = 'Ш'.repeat(16)
    const clippedSvg = buildTopicOgSvg({ lang: 'ru', name: clippedName, kk: '', level: 'a1', wordCount: 100, examples: [] })
    const clippedImage = renderOgSvg(clippedSvg)
    const clippedCheck = checkTopicOgImagePixels(clippedImage.pixels, background, {
      width: clippedImage.width,
      height: clippedImage.height,
      titleBand: ogTitleLayout(clippedName).titleBand,
    })
    expect(clippedCheck.ok).toBe(false)
    expect(clippedCheck.maxLightX).toBeGreaterThan(safeRight)
    expect(clippedCheck.problems.join(' ')).toContain('безопасным полем ' + OG_TOPIC_SAFE_X + ' px')
  }, 30_000)

  it('реальный рендер без шрифтов (loadSystemFonts: false) ловится проверкой, как сборкой (И-1)', () => {
    const [item] = topicOgFiles
    const background = renderOgSvg(buildOgBackgroundSvg()).pixels
    const image = renderOgSvg(item.svg, { systemFonts: false, onest: false })
    const check = checkTopicOgImagePixels(image.pixels, background, {
      width: image.width,
      height: image.height,
      titleBand: item.titleBand,
    })
    expect(check.ok).toBe(false)
    expect(check.textPixels).toBeLessThan(OG_TOPIC_MIN_TEXT_PIXELS)
    expect(check.titlePixels).toBeLessThan(OG_TOPIC_MIN_TITLE_PIXELS)
    expect(check.problems.join(' ')).toContain('текст не найден')
    expect(check.problems.join(' ')).toContain('в полосе заголовка')
  }, 30_000)

  it('реальный рендер: плашка без заголовка проходит порог «текст найден», но ловится полосой заголовка (L2)', () => {
    const item = topicOgFiles.find((entry) => entry.lang === 'ru')
    const category = course.categories.find((entry) => entry.id === item.id)
    // Убираем только строки заголовка (<text ... font-weight="700" ...>), плашка, подзаголовок и чипы остаются.
    const titlePattern = /  <text x="80" y="\d+" font-family="[^"]*" font-weight="700" font-size="\d+" fill="#ffffff">[^<]*<\/text>\n?/g
    const stripped = item.svg.replace(titlePattern, '')
    expect(stripped).not.toContain('font-weight="700"')
    expect(stripped).toContain('fill-opacity="0.16"')
    expect(stripped.length).toBeLessThan(item.svg.length)
    const background = renderOgSvg(buildOgBackgroundSvg()).pixels
    const image = renderOgSvg(stripped)
    const check = checkTopicOgImagePixels(image.pixels, background, {
      width: image.width,
      height: image.height,
      titleBand: ogTitleLayout(category.name.ru).titleBand,
    })
    expect(check.textPixels, 'старый порог «текст найден» пройден').toBeGreaterThanOrEqual(OG_TOPIC_MIN_TEXT_PIXELS)
    expect(check.titlePixels).toBeLessThan(OG_TOPIC_MIN_TITLE_PIXELS)
    expect(check.ok).toBe(false)
    expect(check.borderPixels).toBe(0)
    expect(check.problems.join(' ')).toContain('в полосе заголовка светлых пикселей ' + check.titlePixels)
    expect(check.problems.join(' ')).toContain('заголовок не отрисован')
  }, 30_000)
})

describe('слаги и страницы слов /words/<тема>/<слаг>/', () => {
  const sitemapLocs = new Set([...site.sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]))

  it('слаг стабильный ASCII и уникален в теме; повтор получает суффикс, номер урока — из lessonSize', () => {
    expect(wordSlug('сәлем')).toBe('salem')
    expect(wordSlug('сәлеметсіз бе')).toBe('salemetsiz-be')
    expect(wordSlug('қалың қалай')).toBe('qalyn-qalai')
    expect(wordSlug('төрт')).toBe('tort')
    const repeated = buildWordEntries([{ kk: 'сәлем' }, { kk: 'сәлем' }, { kk: 'сәлеметсіз бе' }], 25)
    expect(repeated.map((entry) => entry.slug)).toEqual(['salem', 'salem-2', 'salemetsiz-be'])
    // Коллизия с естественным суффиксом и регистром не перезаписывает чужой слаг.
    const collided = buildWordEntries(
      [{ kk: 'сәлем' }, { kk: 'сәлем-2' }, { kk: 'сәлем' }, { kk: 'Сәлем' }, { kk: 'сәлем 2' }],
      25,
    ).map((entry) => entry.slug)
    expect(collided).toEqual(['salem', 'salem-2', 'salem-3', 'salem-4', 'salem-2-2'])
    expect(new Set(collided).size).toBe(collided.length)
    const hundred = buildWordEntries(Array.from({ length: 100 }, () => ({ kk: 'су' })), 25)
    expect(hundred.map((entry) => entry.lesson)).toEqual([
      ...Array(25).fill(1),
      ...Array(25).fill(2),
      ...Array(25).fill(3),
      ...Array(25).fill(4),
    ])
    for (const category of course.categories) {
      const entries = buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)
      const slugs = entries.map((entry) => entry.slug)
      expect(new Set(slugs).size, 'слаги темы ' + category.id).toBe(entries.length)
      for (const slug of slugs) expect(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug), 'плохой слаг ' + slug).toBe(true)
      expect(entries[0].lesson).toBe(1)
      expect(entries.at(-1).lesson).toBe(course.lessonsPerCategory)
    }
  })

  it('все 5400 страниц слов есть в модели с уникальными адресами и входят в sitemap', () => {
    expect(pagesOfKind('word').length).toBe(totalWords * LANGS.length)
    for (const category of course.categories) {
      const entries = buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)
      for (const lang of LANGS) {
        for (const entry of entries) {
          const urlPath = wordPath(lang, category.id, entry.slug)
          const page = pagesByPath.get(urlPath)
          expect(page, 'нет ' + urlPath).toBeTruthy()
          expect(page.kind).toBe('word')
          expect(page.lang).toBe(lang)
          expect(page.level).toBe(category.level)
          expect(page.filePath).toBe(urlPath.slice(1) + 'index.html')
          expect(page.canonical).toBe(SITE_ORIGIN + urlPath)
          // Слова доступны и индексируемы (без noindex) и входят в карту сайта.
          expect(sitemapLocs.has(page.canonical), 'страница слова в sitemap: ' + urlPath).toBe(WORDS_IN_SITEMAP)
          expect(page.html).not.toContain('noindex')
        }
      }
    }
  }, 60_000)

  it('заголовок слова не длиннее 60 символов вместе с брендом; длинный перевод режется по границе слова', () => {
    expect(wordTitleText('сәлем', 'Привет')).toBe('сәлем — Привет — Қазақ тілі')
    const longRu = wordTitleText('қосылған құн салығы', 'налог на добавленную стоимость')
    expect(longRu.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(longRu.startsWith('қосылған құн салығы — ')).toBe(true)
    expect(longRu.endsWith(' — Қазақ тілі')).toBe(true)
    expect(longRu).toContain('…')
    const longEn = wordTitleText('шілдехана', 'shildekhana (celebration of a newborn)')
    expect(longEn.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(longEn.endsWith(' — Қазақ тілі')).toBe(true)
    expect(longEn).toContain('…')
    for (const category of course.categories) {
      for (const entry of buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)) {
        for (const lang of LANGS) {
          const title = wordTitleText(entry.word.kk, entry.word[lang].w)
          expect(title.length, title).toBeLessThanOrEqual(TITLE_MAX)
          expect(title.endsWith(' — Қазақ тілі')).toBe(true)
        }
      }
    }
  })

  it('страница слова: слово, переводы, пример, тема, уровень, ссылки в урок, тему и словарь, DefinedTerm', () => {
    for (const category of course.categories) {
      const entries = buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)
      for (const lang of LANGS) {
        const other = lang === 'ru' ? 'en' : 'ru'
        for (let index = 0; index < entries.length; index++) {
          const entry = entries[index]
          const { word } = entry
          const tr = word[lang]
          const urlPath = wordPath(lang, category.id, entry.slug)
          const page = pagesByPath.get(urlPath)
          expect(page, 'нет ' + urlPath).toBeTruthy()
          const html = page.html

          // Слово, переводы на оба языка, пример и его перевод, уровень.
          expect(html).toContain('<h1><span lang="kk">' + escapeHtml(word.kk) + '</span> — ' + escapeHtml(tr.w) + '</h1>')
          expect(html).toContain('<span class="cell-tr" lang="ru">' + escapeHtml(word.ru.w) + '</span>')
          expect(html).toContain('<span class="cell-tr" lang="en">' + escapeHtml(word.en.w) + '</span>')
          expect(html).toContain('<p class="word-ex-kk" lang="kk">' + escapeHtml(word.ex) + '</p>')
          expect(html).toContain('<p>' + escapeHtml(tr.ex) + '</p>')
          expect(html).toContain('>' + category.level.toUpperCase() + '<')
          expect(html).toContain(escapeHtml(category.name[lang]))
          expect(page.title).toContain(word.kk)
          // У 8 слов из 5400 длинный перевод в заголовке обрезается до «…» — полный перевод есть в описании и на странице.
          if (page.title.includes('…')) {
            expect(page.title.startsWith(word.kk + ' — '), page.title).toBe(true)
            expect(page.title.endsWith(' — Қазақ тілі'), page.title).toBe(true)
          } else {
            expect(page.title).toContain(tr.w)
          }
          expect(page.description).toContain(word.kk)
          expect(page.description).toContain(tr.w)

          // Ссылки: урок темы, словарь тренажёра, страница темы, список тем, лендинг, соседи, язык.
          const resolved = extractAnchors(html).map((anchor) => resolveHref(urlPath, anchor.href))
          const hashes = resolved.filter((url) => url.pathname === '/' && url.hash.startsWith('#/')).map((url) => url.hash)
          expect(hashes, urlPath).toContain('#/lesson/' + category.id + '/' + entry.lesson)
          expect(hashes, urlPath).toContain('#/dict/all/all/' + encodeURIComponent(word.kk))
          const paths = new Set(resolved.map((url) => url.pathname))
          expect(paths.has(topicPath(lang, category.id))).toBe(true)
          expect(paths.has(topicsListPath(lang))).toBe(true)
          expect(paths.has(coursePath(lang))).toBe(true)
          if (index > 0) {
            expect(resolveHref(urlPath, anchorByClass(html, 'prev')).pathname).toBe(wordPath(lang, category.id, entries[index - 1].slug))
          } else {
            expect(anchorByClass(html, 'prev')).toBeNull()
          }
          if (index + 1 < entries.length) {
            expect(resolveHref(urlPath, anchorByClass(html, 'next')).pathname).toBe(wordPath(lang, category.id, entries[index + 1].slug))
          } else {
            expect(anchorByClass(html, 'next')).toBeNull()
          }
          const switchTag = new RegExp('<a href="([^"]*)" hreflang="' + other + '"').exec(html)
          expect(switchTag, 'нет переключателя языка на ' + urlPath).toBeTruthy()
          expect(resolveHref(urlPath, switchTag[1]).pathname).toBe(wordPath(other, category.id, entry.slug))

          // JSON-LD: крошки до слова и DefinedTerm, входящий в набор слов темы.
          const blocks = extractJsonLd(html)
          expect(blocks.length, urlPath).toBe(2)
          const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
          expect(breadcrumb.itemListElement.map((item) => item.item)).toEqual([
            SITE_ORIGIN + '/',
            SITE_ORIGIN + topicsListPath(lang),
            SITE_ORIGIN + topicPath(lang, category.id),
            page.canonical,
          ])
          const term = blocks.find((block) => block['@type'] === 'DefinedTerm')
          expect(term.name).toBe(word.kk)
          expect(term.alternateName).toBe(tr.w)
          expect(term.inLanguage).toBe('kk')
          expect(term.url).toBe(page.canonical)
          expect(term.description).toContain(tr.w)
          expect(term.description).toContain(tr.ex)
          expect(term.isPartOf['@type']).toBe('DefinedTermSet')
          expect(term.isPartOf.url).toBe(SITE_ORIGIN + topicPath(lang, category.id))
        }
      }
    }
  }, 60_000)
})

describe('хаб «Все слова» /words/ и /en/words/ (W10-11)', () => {
  // Независимая от генератора копия казахского алфавита и сортировки: тест ловит перестановку букв и порядка слов.
  const ALPHABET = 'аәбвгғдеёжзийкқлмнңоөпрстуұүфхһцчшщъыіьэюя'
  const rankOf = (ch) => {
    const index = ALPHABET.indexOf(ch)
    return index === -1 ? ALPHABET.length + ch.codePointAt(0) : index
  }
  const sortKk = (a, b) => {
    const x = a.toLowerCase()
    const y = b.toLowerCase()
    const length = Math.min(x.length, y.length)
    for (let i = 0; i < length; i++) {
      const diff = rankOf(x[i]) - rankOf(y[i])
      if (diff !== 0) return diff
    }
    return x.length - y.length || (a < b ? -1 : a > b ? 1 : 0)
  }

  // Все слова языка в том порядке, в каком их ожидает указатель: по первой букве, затем по слову.
  const expectedEntries = new Map(
    LANGS.map((lang) => {
      const list = []
      for (const category of course.categories) {
        for (const entry of buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)) {
          list.push({ categoryId: category.id, slug: entry.slug, word: entry.word })
        }
      }
      list.sort((a, b) => sortKk(a.word.kk, b.word.kk))
      return [lang, list]
    }),
  )

  const wordRowPattern = /<li><a href="([^"]+)" lang="kk">([^<]*)<\/a> ([^<]*)<\/li>/g
  const rowsOf = (html) => [...html.matchAll(wordRowPattern)].map((match) => ({ href: match[1], kk: match[2], tr: match[3] }))
  const sectionsOf = (html) =>
    [
      ...html.matchAll(
        /<section class="letter-group" aria-labelledby="([^"]+)">\s*<h2 id="([^"]+)">([^<]+)<\/h2>\s*<ul class="word-index">([\s\S]*?)<\/ul>\s*<\/section>/g,
      ),
    ].map((match) => ({ labelledby: match[1], id: match[2], title: match[3], rows: rowsOf(match[4]) }))
  const crumbListOf = (html) => {
    const list = /<nav class="breadcrumbs"[^>]*><ol>([\s\S]*?)<\/ol><\/nav>/.exec(html)?.[1] ?? ''
    return [...list.matchAll(/<li(?: aria-current="page")?>(?:<a href="([^"]*)">)?([^<]*)(?:<\/a>)?<\/li>/g)].map((match) => ({
      href: match[1] ?? null,
      name: match[2],
    }))
  }

  it('есть для обеих локалей: /words/ и /en/words/, canonical, alternates, крошки, CTA и JSON-LD', () => {
    expect(wordsHubPath('ru')).toBe('/words/')
    expect(wordsHubPath('en')).toBe('/en/words/')
    const alternates = {
      ru: SITE_ORIGIN + '/words/',
      en: SITE_ORIGIN + '/en/words/',
      'x-default': SITE_ORIGIN + '/words/',
    }
    for (const lang of LANGS) {
      const urlPath = wordsHubPath(lang)
      const page = pagesByPath.get(urlPath)
      expect(page, 'нет ' + urlPath).toBeTruthy()
      expect(page.kind).toBe('words-hub')
      expect(page.lang).toBe(lang)
      expect(page.filePath).toBe(urlPath.slice(1) + 'index.html')
      expect(page.canonical).toBe(SITE_ORIGIN + urlPath)
      expect(page.alternates).toEqual(alternates)

      const html = page.html
      expect(findLink(html, 'canonical')).toBe(page.canonical)
      expect(findLink(html, 'alternate', 'ru')).toBe(alternates.ru)
      expect(findLink(html, 'alternate', 'en')).toBe(alternates.en)
      expect(findLink(html, 'alternate', 'x-default')).toBe(alternates['x-default'])
      expect(meta(html, 'og:type')).toBe('website')
      expect(html).not.toContain('noindex')
      expect(html).toContain('<h1>' + (lang === 'ru' ? 'Все слова' : 'All words') + '</h1>')
      expect((html.match(/<h1[\s>]/g) || []).length).toBe(1)

      // Крошки: главная → «Все слова».
      const crumbs = crumbListOf(html)
      expect(crumbs.length).toBe(2)
      expect(crumbs[0].name).toBe(lang === 'ru' ? 'Главная' : 'Home')
      expect(resolveHref(urlPath, crumbs[0].href).pathname).toBe('/')
      expect(crumbs[1]).toEqual({ href: null, name: lang === 'ru' ? 'Все слова' : 'All words' })

      // Переключатель языка ведёт на хаб другой локали.
      const other = lang === 'ru' ? 'en' : 'ru'
      const switchTag = new RegExp('<a href="([^"]*)" hreflang="' + other + '"').exec(html)
      expect(switchTag, 'нет переключателя языка на ' + urlPath).toBeTruthy()
      expect(resolveHref(urlPath, switchTag[1]).pathname).toBe(wordsHubPath(other))

      // JSON-LD: BreadcrumbList и CollectionPage, без выдуманных полей.
      const blocks = extractJsonLd(html)
      expect(blocks.length).toBe(2)
      const breadcrumb = blocks.find((block) => block['@type'] === 'BreadcrumbList')
      expect(breadcrumb.itemListElement.map((item) => item.position)).toEqual([1, 2])
      expect(breadcrumb.itemListElement[0].item).toBe(SITE_ORIGIN + '/')
      expect(breadcrumb.itemListElement.at(-1).item).toBe(page.canonical)
      const collection = blocks.find((block) => block['@type'] === 'CollectionPage')
      expect(collection.name).toBe(lang === 'ru' ? 'Все слова' : 'All words')
      expect(collection.description).toBe(page.description)
      expect(collection.inLanguage).toBe(lang)
      expect(collection.url).toBe(page.canonical)
      expect(collection.isPartOf).toEqual({ '@type': 'WebSite', name: 'Қазақ тілі', url: SITE_ORIGIN + '/' })
      expect(Object.keys(collection).sort()).toEqual(['@context', '@type', 'description', 'inLanguage', 'isPartOf', 'name', 'url'])

      // CTA в словарь тренажёра — первая кнопка в шапке страницы, рядом ссылка на список тем.
      const header = /<header class="page-head">([\s\S]*?)<\/header>/.exec(html)?.[1] ?? ''
      const cta = anchorByClassSet(header, ['button'])
      expect(cta, 'нет CTA в шапке хаба ' + urlPath).toBeTruthy()
      const ctaUrl = resolveHref(urlPath, cta.href)
      expect(ctaUrl.pathname).toBe('/')
      expect(ctaUrl.search).toBe(lang === 'en' ? '?lang=en' : '')
      expect(ctaUrl.hash).toBe('#/dict/all/all/')
      expect(cta.text).toBe(lang === 'ru' ? 'Открыть словарь в тренажёре' : 'Open the dictionary in the trainer')
      const firstButton = anchorRecords(html).find((anchor) => anchor.classes.includes('button'))?.href ?? null
      expect(firstButton).toBe(cta.href)
      const topicsLink = anchorByClassSet(header, ['button', 'button-secondary'])
      expect(topicsLink, 'нет ссылки на список тем на ' + urlPath).toBeTruthy()
      expect(resolveHref(urlPath, topicsLink.href).pathname).toBe(topicsListPath(lang))
    }
  })

  it('указатель: все слова языка со словом и переводом, каждая ссылка ведёт на существующую статью', () => {
    for (const lang of LANGS) {
      const page = pagesByPath.get(wordsHubPath(lang))
      const rows = rowsOf(page.html)
      const expected = expectedEntries.get(lang)
      // Число слов — из data/, а не из константы: сколько слов языка, столько и ссылок указателя.
      expect(rows.length, 'строк указателя на ' + page.urlPath).toBe(expected.length)
      expect(rows.length).toBe(totalWords)
      expect(rows.length).toBe(pagesOfKind('word').filter((item) => item.lang === lang).length)
      expect(rows.length).toBeGreaterThan(0)
      const seen = new Set()
      rows.forEach((row, index) => {
        const entry = expected[index]
        expect(row.kk).toBe(escapeHtml(entry.word.kk))
        expect(row.tr).toBe(escapeHtml(entry.word[lang].w))
        const url = resolveHref(page.urlPath, row.href)
        expect(url.pathname, 'ссылка ' + row.href + ' на ' + page.urlPath).toBe(wordPath(lang, entry.categoryId, entry.slug))
        expect(url.hash + url.search).toBe('')
        expect(pagePaths.has(url.pathname), 'ссылка на несуществующую статью: ' + row.href).toBe(true)
        expect(pagesByPath.get(url.pathname)?.kind, 'ссылка не на статью слова: ' + row.href).toBe('word')
        seen.add(url.pathname)
      })
      // Все статьи слов языка охвачены ровно один раз.
      expect(seen.size).toBe(expected.length)
      for (const category of course.categories) {
        for (const entry of buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)) {
          expect(seen.has(wordPath(lang, category.id, entry.slug)), 'нет ссылки на слово ' + entry.word.kk + ' на ' + page.urlPath).toBe(true)
        }
      }
    }
  }, 60_000)

  it('порядок алфавитный: буквы по казахскому алфавиту, слова внутри буквы — по алфавиту, пустых секций нет', () => {
    // қ раньше л и ң раньше о по казахскому алфавиту (по кодовым точкам — наоборот).
    expect(compareKazakhWords('қала', 'лақ')).toBeLessThan(0)
    expect(compareKazakhWords('ң', 'о')).toBeLessThan(0)
    expect(compareKazakhWords('әке', 'ана')).toBeGreaterThan(0)
    expect(compareKazakhWords('бала', 'бал')).toBeGreaterThan(0)

    for (const lang of LANGS) {
      const page = pagesByPath.get(wordsHubPath(lang))
      const html = page.html
      const sections = sectionsOf(html)
      const expected = expectedEntries.get(lang)
      const letters = [...new Set(expected.map((entry) => entry.word.kk.trim().charAt(0).toLowerCase()))]
      letters.sort((a, b) => rankOf(a) - rankOf(b) || (a < b ? -1 : a > b ? 1 : 0))
      expect(sections.length, 'секций букв на ' + page.urlPath).toBe(letters.length)
      expect(sections.map((section) => section.title), 'порядок букв на ' + page.urlPath).toEqual(letters.map((letter) => letter.toUpperCase()))

      let offset = 0
      for (const [index, section] of sections.entries()) {
        const letter = letters[index]
        expect(section.labelledby, 'aria-labelledby секции ' + letter).toBe(section.id)
        expect(section.id, 'id секции ' + letter).toMatch(/^letter-[a-z]+(?:-\d+)?$/)
        expect(section.rows.length, 'пустая секция ' + letter).toBeGreaterThan(0)
        const slice = expected.slice(offset, offset + section.rows.length)
        expect(slice.length).toBe(section.rows.length)
        offset += section.rows.length
        for (const [rowIndex, row] of section.rows.entries()) {
          expect(row.kk.trim().charAt(0).toLowerCase(), 'слово не в своей секции: ' + row.kk).toBe(letter)
          expect(row.tr).toBe(escapeHtml(slice[rowIndex].word[lang].w))
          if (rowIndex > 0) {
            expect(
              sortKk(slice[rowIndex - 1].word.kk, row.kk),
              'нарушен алфавитный порядок: ' + slice[rowIndex - 1].word.kk + ' → ' + row.kk,
            ).toBeLessThanOrEqual(0)
          }
        }
      }
      expect(offset, 'секции охватывают все слова').toBe(expected.length)
      expect(new Set(sections.map((section) => section.id)).size, 'id секций уникальны').toBe(sections.length)

      // Навигация по буквам: те же буквы в том же порядке, якоря ведут на секции.
      const nav = /<nav class="alpha-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? ''
      const navAnchors = extractAnchors(nav)
      expect(navAnchors.map((anchor) => anchor.text)).toEqual(sections.map((section) => section.title))
      expect(navAnchors.map((anchor) => anchor.href)).toEqual(sections.map((section) => '#' + section.id))
      for (const anchor of navAnchors) expect(html, 'якорь без цели ' + anchor.href).toContain('id="' + anchor.href.slice(1) + '"')
    }
  })

  it('title ≤ 65 (и ≤ 60 с брендом), description 70–160, уникальны относительно остальных страниц', () => {
    for (const lang of LANGS) {
      const page = pagesByPath.get(wordsHubPath(lang))
      expect(page.title.length, page.title).toBeLessThanOrEqual(TITLE_PAGE_MAX)
      expect(page.title.length, page.title).toBeLessThanOrEqual(TITLE_MAX)
      expect(page.title.endsWith(' — Қазақ тілі')).toBe(true)
      expect(page.title).toContain(lang === 'ru' ? 'словарь' : 'dictionary')
      expect(page.title).toContain(String(totalWords))
      expect(page.description.length, page.description).toBeGreaterThanOrEqual(DESCRIPTION_MIN)
      expect(page.description.length, page.description).toBeLessThanOrEqual(DESCRIPTION_MAX)
      const others = site.pages.filter((item) => item !== page)
      expect(others.some((item) => item.title === page.title), 'дубль title ' + page.title).toBe(false)
      expect(others.some((item) => item.description === page.description), 'дубль description').toBe(false)
      expect(others.some((item) => item.canonical === page.canonical), 'дубль canonical').toBe(false)
    }
    expect(new Set(site.pages.map((page) => page.title)).size).toBe(site.pages.length)
    expect(new Set(site.pages.map((page) => page.description)).size).toBe(site.pages.length)
    expect(new Set(site.pages.map((page) => page.canonical)).size).toBe(site.pages.length)
  })

  it('sitemap: +2 адреса хаба, и хаб остаётся в карте при выключенных словах', () => {
    expect(WORDS_IN_SITEMAP).toBe(true)
    const locs = [...site.sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
    expect(locs.length).toBe(site.pages.length + 1)
    for (const lang of LANGS) {
      expect(locs, 'нет хаба в sitemap: ' + wordsHubPath(lang)).toContain(SITE_ORIGIN + wordsHubPath(lang))
    }
    // Хаб — не статья слова: в подсчёте словарных адресов он не участвует.
    const wordLocCount = locs.filter((loc) => /^https:\/\/learn\.qazaqstan\.world\/(?:en\/)?words\/.+/.test(loc)).length
    expect(wordLocCount).toBe(totalWords * LANGS.length)

    // WORDS_IN_SITEMAP = false (через параметр buildSite): слова из карты уходят, хаб обеих локалей остаётся.
    const withoutWords = buildSite({ dataDir, shellAssets: SHELL_ASSETS, wordsInSitemap: false })
    const nonWordPages = site.pages.filter((page) => page.kind !== 'word')
    expect(withoutWords.pages.length).toBe(site.pages.length)
    expect(withoutWords.sitemapCount).toBe(nonWordPages.length + 1)
    expect((withoutWords.sitemap.match(/<loc>/g) || []).length).toBe(nonWordPages.length + 1)
    expect(withoutWords.sitemap).toContain('<loc>' + SITE_ORIGIN + '/words/</loc>')
    expect(withoutWords.sitemap).toContain('<loc>' + SITE_ORIGIN + '/en/words/</loc>')
    expect(withoutWords.sitemap).not.toContain('<loc>' + SITE_ORIGIN + '/words/family/adam/</loc>')
    expect(withoutWords.sitemap).not.toContain('<loc>' + SITE_ORIGIN + '/en/words/family/adam/</loc>')
    expect(() => assertWellFormedXml(withoutWords.sitemap)).not.toThrow()
  }, 60_000)

  it('футер всех страниц содержит ссылку на хаб своей локали; на /topics/ и страницах тем — одна контекстная ссылка', () => {
    for (const page of site.pages) {
      const footer = /<footer class="site-footer">([\s\S]*?)<\/footer>/.exec(page.html)?.[1] ?? ''
      const footerAnchors = extractAnchors(footer)
      const footerPaths = footerAnchors.map((anchor) => resolveHref(page.urlPath, anchor.href).pathname)
      const hubPath = wordsHubPath(page.lang)
      const otherHubPath = wordsHubPath(page.lang === 'ru' ? 'en' : 'ru')
      expect(footerPaths.filter((item) => item === hubPath).length, 'нет ссылки на хаб в футере ' + page.urlPath).toBe(1)
      expect(footerPaths.includes(otherHubPath), 'ссылка на хаб чужой локали в футере ' + page.urlPath).toBe(false)
      const label = page.lang === 'ru' ? 'Все слова' : 'All words'
      expect(footerAnchors.filter((anchor) => anchor.text === label).length, 'подпись ссылки на хаб в футере ' + page.urlPath).toBe(1)
    }

    const contextual = site.pages.filter((page) => page.kind === 'topic-list' || page.kind === 'topic')
    expect(contextual.length).toBe(LANGS.length + course.categories.length * LANGS.length)
    for (const page of contextual) {
      const main = /<main class="wrap">([\s\S]*)<\/main>/.exec(page.html)?.[1] ?? ''
      // Крошки не считаем: контекстная ссылка — в содержимом страницы, ровно одна.
      const body = main.replace(/<nav class="breadcrumbs"[\s\S]*?<\/nav>/, '')
      const hubLinks = extractAnchors(body).filter(
        (anchor) => resolveHref(page.urlPath, anchor.href).pathname === wordsHubPath(page.lang),
      )
      expect(hubLinks.length, 'контекстных ссылок на хаб на ' + page.urlPath).toBe(1)
      expect(hubLinks[0].text).toBe(page.lang === 'ru' ? 'Все слова' : 'All words')
    }
    // На остальных страницах (кроме самого хаба) контекстной ссылки в содержимом нет — только футер.
    for (const page of site.pages) {
      if (page.kind === 'words-hub' || page.kind === 'topic-list' || page.kind === 'topic') continue
      const main = /<main class="wrap">([\s\S]*)<\/main>/.exec(page.html)?.[1] ?? ''
      const body = main.replace(/<nav class="breadcrumbs"[\s\S]*?<\/nav>/, '')
      const hubLinks = extractAnchors(body).filter(
        (anchor) => resolveHref(page.urlPath, anchor.href).pathname === wordsHubPath(page.lang),
      )
      expect(hubLinks.length, 'лишняя ссылка на хаб в содержимом ' + page.urlPath).toBe(0)
    }
  }, 60_000)

  it('хаб — указатель, а не дубль страниц тем: слово и перевод, без примеров и таблиц', () => {
    for (const lang of LANGS) {
      const page = pagesByPath.get(wordsHubPath(lang))
      expect(page.html).not.toContain('<table')
      expect(page.html).not.toContain('class="ex-tr"')
      expect(page.html).not.toContain('word-ex-kk')
      expect(page.html).toContain('<nav class="alpha-nav"')
      const resolved = extractAnchors(page.html).map((anchor) => resolveHref(page.urlPath, anchor.href))
      expect(resolved.some((url) => url.pathname === topicsListPath(lang))).toBe(true)
      expect(resolved.some((url) => url.pathname === '/' && url.hash === '#/dict/all/all/')).toBe(true)
    }
  })

  it('CSS хаба: буквы и слова — тач-цели 44×44, список в несколько колонок, на печати навигация скрыта', () => {
    const base = baseCss(SEO_CSS)
    for (const selector of ['.alpha-nav a', '.word-index a']) {
      const declarations = declarationsOf(base, [selector])
      expect(declarations.display, selector).toBe('inline-flex')
      expect(declarations['align-items'], selector).toBe('center')
      expect(declarations['min-height'], selector).toBe('44px')
      expect(declarations['min-width'], selector).toBe('44px')
    }
    expect(declarationsOf(base, ['.alpha-nav a'])['justify-content']).toBe('center')
    expect(declarationsOf(base, ['.alpha-nav'])['flex-wrap']).toBe('wrap')
    expect(declarationsOf(base, ['.word-index']).display).toBe('grid')
    expect(declarationsOf(base, ['.word-index'])['grid-template-columns']).toBe('repeat(auto-fill, minmax(210px, 1fr))')
    expect(declarationsOf(base, ['.word-index li'])['min-width']).toBe('0')
    expect(declarationsOf(base, ['.word-index li'])['overflow-wrap']).toBe('anywhere')
    expect(cssBlock(SEO_CSS, '@media print')).toContain('.alpha-nav { display: none; }')
  })
})

describe('новые страницы: общие требования', () => {
  it('title и description уникальны на всём сайте; у новых страниц title ≤ 60 и description ≤ 160 с учётом бренда', () => {
    const titles = site.pages.map((page) => page.title)
    const descriptions = site.pages.map((page) => page.description)
    expect(new Set(titles).size).toBe(titles.length)
    expect(new Set(descriptions).size).toBe(descriptions.length)
    expect(TITLE_MAX).toBe(60)
    expect(DESCRIPTION_MAX).toBe(160)
    expect(newPages.length).toBeGreaterThan(0)
    const brandSuffix = ' — Қазақ тілі'
    for (const page of newPages) {
      expect(page.title.endsWith(brandSuffix), page.urlPath + ': ' + page.title).toBe(true)
      expect(page.title.length, page.urlPath + ': ' + page.title).toBeLessThanOrEqual(TITLE_MAX)
      // Без бренда « — Қазақ тілі» на заголовок остаётся не больше 47 символов.
      expect(page.title.length - brandSuffix.length, page.urlPath).toBeLessThanOrEqual(TITLE_MAX - brandSuffix.length)
      expect(page.description.length, page.urlPath + ': ' + page.description).toBeLessThanOrEqual(DESCRIPTION_MAX)
      expect(page.description.length, page.urlPath).toBeGreaterThanOrEqual(40)
    }
  })

  it('ни на одной странице нет исходного кода шаблонов: «=>» и «${»', () => {
    for (const page of site.pages) {
      expect(page.html.includes('=>'), 'найден «=>» на ' + page.urlPath).toBe(false)
      expect(page.html.includes('${'), 'найден «${» на ' + page.urlPath).toBe(false)
    }
  }, 60_000)

  it('с каждой новой страницы есть переход в тренажёр', () => {
    expect(newPages.length).toBe(5460)
    for (const page of newPages) {
      const hashes = extractAnchors(page.html)
        .map((anchor) => resolveHref(page.urlPath, anchor.href))
        .filter((url) => url.pathname === '/' && url.hash.startsWith('#/'))
        .map((url) => url.hash)
      expect(hashes.length, 'нет перехода в тренажёр с ' + page.urlPath).toBeGreaterThan(0)
    }
  }, 60_000)
})

describe('sitemap.xml', () => {
  it('является валидным XML и содержит главную, старые страницы, лендинг, темы, хаб «Все слова» и слова', () => {
    expect(() => assertWellFormedXml(site.sitemap)).not.toThrow()
    expect(site.sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(site.sitemap).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
    expect(site.sitemap).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"')

    const urlBlocks = [...site.sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1])
    const locs = urlBlocks.map((block) => /<loc>([^<]+)<\/loc>/.exec(block)?.[1] ?? '')
    // Слова в sitemap: WORDS_IN_SITEMAP = true; в карте главная, лендинг, темы, старые страницы, 2 хаба «Все слова» и 5400 страниц слов.
    expect(WORDS_IN_SITEMAP).toBe(true)
    const wordLocPattern = new RegExp('^' + SITE_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/(?:en/)?words/.+')
    expect(locs.length).toBe(5561)
    expect(new Set(locs).size).toBe(5561)
    expect(locs.filter((loc) => wordLocPattern.test(loc)).length).toBe(5400)
    expect(locs).toContain(SITE_ORIGIN + '/words/')
    expect(locs).toContain(SITE_ORIGIN + '/en/words/')
    expect(locs).toContain(SITE_ORIGIN + '/topics/words/')
    expect(locs).toContain(SITE_ORIGIN + '/course/')
    expect(locs).toContain(SITE_ORIGIN + '/en/course/')
    expect(locs).toContain(SITE_ORIGIN + '/topics/')
    expect(locs).toContain(SITE_ORIGIN + '/en/topics/')
    for (const category of course.categories) {
      expect(locs).toContain(SITE_ORIGIN + '/topics/' + category.id + '/')
      expect(locs).toContain(SITE_ORIGIN + '/en/topics/' + category.id + '/')
    }
    expect(locs).toContain(SITE_ORIGIN + '/')
    expect(locs).toContain(SITE_ORIGIN + '/grammar/')
    expect(locs).toContain(SITE_ORIGIN + '/en/grammar/')
    expect(locs).toContain(SITE_ORIGIN + '/cheats/')
    expect(locs).toContain(SITE_ORIGIN + '/en/cheats/')

    const sitemapPages = site.pages.filter((page) => WORDS_IN_SITEMAP || page.kind !== 'word')
    const expected = new Set([SITE_ORIGIN + '/', ...sitemapPages.map((page) => page.canonical)])
    expect(new Set(locs)).toEqual(expected)
    expect(sitemapPages.length).toBe(5560)

    // Никакого lastmod: дата сборки не является датой изменения страницы.
    expect(site.sitemap).not.toContain('<lastmod')

    // Языковые варианты для каждой страницы.
    const blocksByLoc = new Map(urlBlocks.map((block) => [/<loc>([^<]+)<\/loc>/.exec(block)?.[1] ?? '', block]))
    for (const page of sitemapPages) {
      const block = blocksByLoc.get(page.canonical)
      expect(block, 'нет записи для ' + page.canonical).toBeTruthy()
      const alternates = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map(
        (match) => [match[1], match[2]],
      )
      expect(Object.fromEntries(alternates)).toEqual(page.alternates)
      expect(alternates.map(([hreflang]) => hreflang)).toEqual(['ru', 'en', 'x-default'])
      expect(page.alternates['x-default']).toBe(page.alternates.ru)
    }
  })

  it('карта сайта — это полная отрисовка всех страниц: 5561 адрес, включая хаб и слова', () => {
    const withWords = renderSitemap(site.pages)
    expect(withWords).toBe(site.sitemap)
    expect((withWords.match(/<loc>/g) || []).length).toBe(5561)
    expect(withWords).toContain('<loc>' + SITE_ORIGIN + '/words/</loc>')
    expect(withWords).toContain('<loc>' + SITE_ORIGIN + '/en/words/</loc>')
    expect(withWords).toContain('<loc>' + SITE_ORIGIN + '/words/family/adam/</loc>')
    expect(withWords).toContain('<loc>' + SITE_ORIGIN + '/en/words/family/adam/</loc>')
    expect(() => assertWellFormedXml(withWords)).not.toThrow()
  })

  it('проверка XML ловит сломанную разметку', () => {
    expect(() => assertWellFormedXml('<urlset><url></urlset>')).toThrow()
    expect(() => assertWellFormedXml('<urlset><loc>a & b</loc></urlset>')).toThrow()
    expect(() => assertWellFormedXml('<a></a><b></b>')).toThrow()
    expect(() => assertWellFormedXml('<a')).toThrow()
    expect(() => assertWellFormedXml('<root><item id="1" id="2"/></root>')).toThrow()
    expect(() => assertWellFormedXml('<root><item/></root>')).not.toThrow()
  })
})

describe('generateSite', () => {
  let outDir
  let result

  beforeAll(() => {
    outDir = mkdtempSync(path.join(tmpdir(), 'kazakh-seo-'))
    result = generateSite({ dataDir, outDir, shellAssets: SHELL_ASSETS })
  })

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true })
  })

  it('пишет 5560 index.html, seo.css и sitemap.xml', () => {
    const files = walkFiles(outDir)
    expect(files.filter((file) => file.endsWith('/index.html')).length).toBe(5560)
    expect(files.sort()).toEqual(['seo.css', 'sitemap.xml', ...site.pages.map((page) => page.filePath)].sort())
    expect(result.pages.length).toBe(5560)
    expect(result.files.length).toBe(5562)
    expect(result.sitemapCount).toBe(5561)
  })

  it('каждая страница, кроме страниц тем, не больше 60 КБ, хаб «Все слова» — не больше 250 КБ', () => {
    for (const page of site.pages.filter((item) => item.kind !== 'topic')) {
      const file = path.join(outDir, page.filePath)
      expect(existsSync(file), page.filePath).toBe(true)
      const size = statSync(file).size
      // Хаб — один алфавитный указатель всех 2700 слов языка (слово + перевод), без дробления по буквам:
      // его предел 250 КБ зафиксирован в задаче W10-11; остальные страницы (кроме тем) по-прежнему не больше 60 КБ.
      const limit = page.kind === 'words-hub' ? 250 * 1024 : 60 * 1024
      expect(size, 'слишком большой файл ' + page.filePath + ': ' + size).toBeLessThanOrEqual(limit)
      expect(size).toBeGreaterThan(2000)
      expect(readFileSync(file, 'utf8')).toBe(page.html)
    }
  }, 60_000)

  it('страницы тем — не больше 64 КБ: 100 слов с примерами не помещаются в 60 КБ с запасом', () => {
    for (const page of pagesOfKind('topic')) {
      const file = path.join(outDir, page.filePath)
      expect(existsSync(file), page.filePath).toBe(true)
      const size = statSync(file).size
      // Страница темы — 100 строк таблицы «слово + перевод + пример + перевод примера» (W10-11: ~61,4 КБ до
      // сжатия отступов таблицы и ~60,3 КБ после). Это не помещается в 60 КБ с запасом на рост данных,
      // поэтому для страниц тем отдельный предел 64 КБ; общий порог 60 КБ для остальных страниц не ослаблен.
      expect(size, 'слишком большой файл ' + page.filePath + ': ' + size).toBeLessThanOrEqual(64 * 1024)
      expect(readFileSync(file, 'utf8')).toBe(page.html)
    }
    const politics = path.join(outDir, pagesByPath.get('/topics/politics/').filePath)
    const reserve = 64 * 1024 - statSync(politics).size
    expect(reserve, 'запас /topics/politics/ до предела 64 КБ').toBeGreaterThanOrEqual(1500)
  }, 60_000)

  it('seo.css небольшой, поддерживает тёмную схему и печать', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    expect(Buffer.byteLength(css, 'utf8')).toBeLessThanOrEqual(12 * 1024)
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).toContain('color-scheme: light dark')
    expect(css).toContain('@media print')
    // На старых страницах грамматики блок «Темы курса» при печати по-прежнему скрыт.
    expect(css).toContain('.site-header, .site-footer, .breadcrumbs, .pager, .cta, .topics { display: none; }')
    expect(css).not.toMatch(/url\(\s*['"]?https?:/)
  })

  it('тач-цели и таблицы: свойства проверяются по отдельности, порядок объявлений не важен', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    const base = baseCss(css)
    const narrow = cssBlock(css, '@media (max-width: 480px)')
    expect(narrow.length).toBeGreaterThan(0)

    // CTA, ссылки подвала и шапки — не меньше 44 px по высоте.
    const button = declarationsOf(base, ['.button'])
    expect(button.display).toBe('inline-flex')
    expect(button['align-items']).toBe('center')
    expect(button['min-height']).toBe('44px')

    const footerLink = declarationsOf(base, ['.footer-nav a'])
    expect(footerLink['min-height']).toBe('44px')

    const navLink = declarationsOf(base, ['.site-nav a'])
    expect(navLink.display).toBe('inline-flex')
    expect(navLink['align-items']).toBe('center')
    expect(navLink['min-height']).toBe('44px')

    // Таблицы: длинные слова переносятся, а на узких экранах ячейки уже и с меньшим кеглем.
    const cell = declarationsOf(base, ['th', 'td'])
    expect(cell['overflow-wrap']).toBe('anywhere')
    expect(cell.padding).toBe('8px 10px')

    // На узких экранах перенос — break-word: anywhere обнуляет min-content колонки, таблица сжимает её
    // уже самого длинного слова и рвёт обычные слова по буквам. break-word оставляет страховку для токенов.
    const narrowCell = declarationsOf(narrow, ['th', 'td'])
    expect(narrowCell.padding).toBe('8px 4px')
    expect(narrowCell['overflow-wrap']).toBe('break-word')
    // Кегль таблиц на узких экранах — не меньше 14 px (0.875rem при корневом 16 px).
    expect(Number.parseFloat(declarationsOf(narrow, ['table'])['font-size'] ?? '')).toBeCloseTo(0.875, 5)
  })

  it('хлебные крошки на мобильных: ссылка с зоной нажатия не меньше 44 px', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    const mobile = cssBlock(css, '@media (max-width: 719px)')
    const crumbLink = declarationsOf(mobile, ['.breadcrumbs a'])
    expect(crumbLink.display).toBe('inline-flex')
    expect(crumbLink['align-items']).toBe('center')
    expect(crumbLink['min-height']).toBe('44px')
    // На десктопе вид не меняется: вне медиазапроса правила для ссылок крошек нет.
    expect(declarationsOf(baseCss(css), ['.breadcrumbs a'])['min-height']).toBeUndefined()
  })

  it('тач-цели ссылок на всех ширинах и кегль не меньше 14 px', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    const base = baseCss(css)

    // Бренд, чипы тем и ссылки в блоках .list-links — не меньше 44 px по высоте.
    const brand = declarationsOf(base, ['.brand'])
    expect(brand.display).toBe('inline-flex')
    expect(brand['align-items']).toBe('center')
    expect(brand['min-height']).toBe('44px')

    const chip = declarationsOf(base, ['.topic-list a'])
    expect(chip.display).toBe('inline-flex')
    expect(chip['align-items']).toBe('center')
    expect(chip['min-height']).toBe('44px')

    const listLink = declarationsOf(base, ['.list-links a'])
    expect(listLink.display).toBe('inline-flex')
    expect(listLink['align-items']).toBe('center')
    expect(listLink['min-height']).toBe('44px')

    // Мелкие подписи подняты до 14 px (0.875rem при корневом 16 px).
    for (const selector of ['.badge', '.pager-label', '.ex-tr', '.cell-tr']) {
      expect(declarationsOf(base, [selector])['font-size'], selector).toBe('0.875rem')
    }
  })

  it('список слов на мобильном: таблица становится карточками, на 720 px и шире остаётся таблицей', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    const base = baseCss(css)
    const mobile = cssBlock(css, '@media (max-width: 719px)')
    expect(mobile.length).toBeGreaterThan(0)

    // На десктопе таблица слов не переопределяется — колонки на месте.
    const cardSelectors = ['.word-table', '.word-table tbody', '.word-table tr', '.word-table td']
    expect(declarationsOf(base, cardSelectors).display).toBeUndefined()

    // На < 720 px каждая строка — блок-карточка: слово, перевод, пример с переводом.
    expect(declarationsOf(mobile, cardSelectors).display).toBe('block')
    const list = declarationsOf(mobile, ['.word-list'])
    expect(list.overflow).toBe('visible')
    expect(list.border).toBe('0')
    const row = declarationsOf(mobile, ['.word-table tbody tr'])
    expect(row['border-bottom']).toBe('1px solid var(--border)')
    expect(row.background).toBe('transparent')
    const cell = declarationsOf(mobile, ['.word-table td'])
    expect(cell.padding).toBe('0')
    expect(cell.border).toBe('0')

    // Слово-ссылка — зона нажатия не меньше 44×44 px; текст у левого края бокса, подчёркивание под словом.
    const wordLink = declarationsOf(mobile, ['.word-table td:first-child a'])
    expect(wordLink.display).toBe('inline-flex')
    expect(wordLink['align-items']).toBe('center')
    expect(wordLink['justify-content']).toBe('flex-start')
    expect(wordLink['min-height']).toBe('44px')
    expect(wordLink['min-width']).toBe('44px')

    // Заголовки колонок скрыты визуально, но остаются в дереве доступности (не display:none).
    const head = declarationsOf(mobile, ['.word-table thead'])
    expect(head.position).toBe('absolute')
    expect(head.overflow).toBe('hidden')
    expect(head['clip-path']).toBe('inset(50%)')
    expect(head.display).not.toBe('none')
  })

  it('ссылки-слова в табличной раскладке на сенсорных: зона 44×44, десктоп с мышью не меняется', () => {
    const css = readFileSync(path.join(outDir, CSS_FILE), 'utf8')
    const coarse = cssBlock(css, '@media (min-width: 720px) and (pointer: coarse)')
    expect(coarse.length).toBeGreaterThan(0)

    // На планшете с сенсорным экраном (≥ 720 px, pointer: coarse) ссылка-слово — не меньше 44×44 px.
    const wordLink = declarationsOf(coarse, ['.word-table td:first-child a'])
    expect(wordLink.display).toBe('inline-flex')
    expect(wordLink['align-items']).toBe('center')
    expect(wordLink['justify-content']).toBe('flex-start')
    expect(wordLink['min-height']).toBe('44px')
    expect(wordLink['min-width']).toBe('44px')

    // На десктопе с мышью (pointer: fine) таблица слов не переопределяется: только цвет и подчёркивание при наведении.
    const baseLink = declarationsOf(baseCss(css), ['.word-table td:first-child a'])
    expect(baseLink.display).toBeUndefined()
    expect(baseLink['min-height']).toBeUndefined()
    expect(baseLink['min-width']).toBeUndefined()
  })

  it('относительные ссылки на стили и иконки разрешаются в файлы сборки', () => {
    for (const page of site.pages) {
      const html = readFileSync(path.join(outDir, page.filePath), 'utf8')
      const stylesheet = /<link rel="stylesheet" href="([^"]*)">/.exec(html)?.[1] ?? ''
      const cssPath = path.posix.normalize(path.posix.join(path.posix.dirname(page.filePath), stylesheet))
      expect(cssPath, page.filePath).toBe(CSS_FILE)
      expect(existsSync(path.join(outDir, cssPath))).toBe(true)

      const icon = /<link rel="icon" type="image\/svg\+xml" href="([^"]*)">/.exec(html)?.[1] ?? ''
      expect(path.posix.normalize(path.posix.join(path.posix.dirname(page.filePath), icon))).toBe('favicon.svg')
      const touch = /<link rel="apple-touch-icon" href="([^"]*)">/.exec(html)?.[1] ?? ''
      expect(path.posix.normalize(path.posix.join(path.posix.dirname(page.filePath), touch))).toBe('apple-touch-icon.png')
    }
  }, 60_000)

  it('sitemap.xml на диске совпадает с моделью и валиден', () => {
    const xml = readFileSync(path.join(outDir, 'sitemap.xml'), 'utf8')
    expect(xml).toBe(site.sitemap)
    expect(() => assertWellFormedXml(xml)).not.toThrow()
    expect((xml.match(/<loc>/g) || []).length).toBe(5561)
  })
})

describe('SEO-стражи волны W10-07', () => {
  const REFERENCE_PAGES = {
    '/words/greetings/salem/': {
      canonical: 'https://learn.qazaqstan.world/words/greetings/salem/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/words/greetings/salem/',
        en: 'https://learn.qazaqstan.world/en/words/greetings/salem/',
        'x-default': 'https://learn.qazaqstan.world/words/greetings/salem/',
      },
      jsonLdSha256: '508484cca773d76ea14a93f32700d50953a1ca225bbdc6821db4450deecb424f',
    },
    '/en/words/greetings/salem/': {
      canonical: 'https://learn.qazaqstan.world/en/words/greetings/salem/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/words/greetings/salem/',
        en: 'https://learn.qazaqstan.world/en/words/greetings/salem/',
        'x-default': 'https://learn.qazaqstan.world/words/greetings/salem/',
      },
      jsonLdSha256: 'ad863b8c208d30b97406fbe542b2b94c3d0fa0c1a559d60bea4201ad1548275d',
    },
    '/grammar/harmony/': {
      canonical: 'https://learn.qazaqstan.world/grammar/harmony/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/grammar/harmony/',
        en: 'https://learn.qazaqstan.world/en/grammar/harmony/',
        'x-default': 'https://learn.qazaqstan.world/grammar/harmony/',
      },
      jsonLdSha256: 'ce373a7b7aa0fbf7d34068bee7b524ff5b965400925aacc8d00f5a9e1e1e94b5',
    },
    '/en/grammar/harmony/': {
      canonical: 'https://learn.qazaqstan.world/en/grammar/harmony/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/grammar/harmony/',
        en: 'https://learn.qazaqstan.world/en/grammar/harmony/',
        'x-default': 'https://learn.qazaqstan.world/grammar/harmony/',
      },
      jsonLdSha256: '3cf1d32c13e24728f59ff70ae2aa273a36fd3ea5f2e45b1b8a6245fce4b29381',
    },
    '/cheats/alphabet/': {
      canonical: 'https://learn.qazaqstan.world/cheats/alphabet/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/cheats/alphabet/',
        en: 'https://learn.qazaqstan.world/en/cheats/alphabet/',
        'x-default': 'https://learn.qazaqstan.world/cheats/alphabet/',
      },
      jsonLdSha256: '5aeb648439b8a72b73799b7159669855ca2b2b26132702c9c698b994ed0c2c5f',
    },
    '/en/cheats/alphabet/': {
      canonical: 'https://learn.qazaqstan.world/en/cheats/alphabet/',
      alternates: {
        ru: 'https://learn.qazaqstan.world/cheats/alphabet/',
        en: 'https://learn.qazaqstan.world/en/cheats/alphabet/',
        'x-default': 'https://learn.qazaqstan.world/cheats/alphabet/',
      },
      jsonLdSha256: '7011b74123e5fa9814897a1d46e9f6c6da3238439b6d2d26d3b89a01068879fc',
    },
  }

  it('title всех страниц не длиннее 65 знаков, с ключевым словом и уникальный', () => {
    expect(TITLE_PAGE_MAX).toBe(65)
    const over = site.pages
      .filter((page) => page.title.length > TITLE_PAGE_MAX)
      .map((page) => page.urlPath + ': ' + page.title.length + ' «' + page.title + '»')
    expect(over, over.length + ' страниц длиннее 65 знаков').toEqual([])
    for (const page of site.pages) {
      expect(page.title, page.urlPath).toContain('Қазақ тілі')
      if (page.kind === 'grammar') {
        expect(page.title).toContain(page.lang === 'ru' ? 'грамматика' : 'grammar')
        const ref = course.grammar.find((section) => section.id === page.id)
        expect(page.title.startsWith(ref.title[page.lang].slice(0, 10)), page.urlPath + ': ' + page.title).toBe(true)
      }
      if (page.kind === 'cheat') {
        expect(page.title).toContain(page.lang === 'ru' ? 'шпаргалка' : 'cheat sheet')
        const sheet = sheetsById.get(page.id)
        expect(page.title.startsWith(sheet.title[page.lang].slice(0, 10)), page.urlPath + ': ' + page.title).toBe(true)
      }
      if (page.kind === 'grammar-list') expect(page.title).toContain(page.lang === 'ru' ? 'Грамматика' : 'grammar')
      if (page.kind === 'cheat-list') expect(page.title).toContain(page.lang === 'ru' ? 'Шпаргалки' : 'cheat sheets')
      if (page.kind === 'words-hub') expect(page.title).toContain(page.lang === 'ru' ? 'словарь' : 'dictionary')
    }
    // Длинное название раздела обрезается по границе слова, суффикс и бренд остаются.
    const longTitle = pageTitleText('Сложные предложения: причина, условие, уступка', 'грамматика')
    expect(longTitle.length).toBeLessThanOrEqual(TITLE_PAGE_MAX)
    expect(longTitle.startsWith('Сложные предложения')).toBe(true)
    expect(longTitle.endsWith(' — грамматика | Қазақ тілі')).toBe(true)
    expect(pageTitleText('Сингармонизм: как выбирать окончания', 'грамматика')).toBe(
      'Сингармонизм: как выбирать окончания — грамматика | Қазақ тілі',
    )
    // Уникальность на всём сайте.
    const titles = site.pages.map((page) => page.title)
    expect(new Set(titles).size).toBe(titles.length)
  })

  it('title грамматики и шпаргалок не собирается обрезанием truncateText: исходное название помещается целиком', () => {
    const problems = []
    for (const page of site.pages) {
      let source = null
      let tail = null
      if (page.kind === 'grammar') {
        const suffix = page.lang === 'ru' ? 'грамматика' : 'grammar'
        source = grammarTitleSource(course.grammar.find((section) => section.id === page.id), page.lang)
        tail = ' — ' + suffix + ' | ' + SITE_NAME
      } else if (page.kind === 'cheat') {
        const suffix = page.lang === 'ru' ? 'шпаргалка' : 'cheat sheet'
        source = sheetsById.get(page.id).title[page.lang]
        tail = ' — ' + suffix + ' | ' + SITE_NAME
      } else {
        // Слова намеренно сокращают длинный перевод в wordTitleText — это отдельное правило и отдельный тест.
        continue
      }
      if (source.length + tail.length > TITLE_PAGE_MAX) {
        problems.push(
          page.urlPath + ': исходное название не помещается в лимит (' + (source.length + tail.length) + '): ' + source,
        )
      }
      if (page.title !== source + tail) {
        problems.push(page.urlPath + ': title обрезан или изменён: ' + page.title)
      }
    }
    expect(problems, problems.slice(0, 10).join('\n')).toEqual([])
    // /grammar/sentence/: короткая форма вместо обрезанного перечисления.
    expect(pagesByPath.get('/grammar/sentence/').title).toBe('Сложные предложения: союзы — грамматика | Қазақ тілі')
    expect(pagesByPath.get('/en/grammar/sentence/').title).toBe(
      'Complex sentences: conjunctions — grammar | Қазақ тілі',
    )
  })

  it('description всех страниц 70–160 знаков и уникален', () => {
    expect(DESCRIPTION_MIN).toBe(70)
    const problems = []
    for (const page of site.pages) {
      const length = page.description.length
      if (length < DESCRIPTION_MIN) problems.push('короткое (' + length + ') ' + page.urlPath + ': ' + page.description)
      if (length > DESCRIPTION_MAX) problems.push('длинное (' + length + ') ' + page.urlPath + ': ' + page.description)
    }
    expect(problems, problems.slice(0, 10).join('\n')).toEqual([])
    const descriptions = site.pages.map((page) => page.description)
    expect(new Set(descriptions).size).toBe(descriptions.length)
  })

  it(
    'word, grammar и cheat: главный CTA в шапке — до примера и основной статьи, грамматика ведёт в урок темы',
    () => {
      const problems = []
      for (const page of site.pages) {
        if (!['word', 'grammar', 'cheat'].includes(page.kind)) continue
        const html = page.html
        const headerMatch = /<header class="page-head">([\s\S]*?)<\/header>/.exec(html)
        if (!headerMatch) {
          problems.push('нет шапки страницы: ' + page.urlPath)
          continue
        }
        const header = headerMatch[1]
        const ctaMatch = anchorByClassSet(header, ['button'])
        if (!ctaMatch) {
          problems.push('нет главного CTA в шапке: ' + page.urlPath)
          continue
        }
        // ctaMatch.index отсчитывается от внутренности шапки, а не от открывающего тега.
        const headerStart = headerMatch.index
        const ctaIndex = headerStart + '<header class="page-head">'.length + ctaMatch.index
        const bodyMarker =
          page.kind === 'word'
            ? '<p class="word-ex-kk"'
            : page.kind === 'grammar'
              ? '<div class="prose">'
              : '<div class="cheat-blocks">'
        const bodyIndex = html.indexOf(bodyMarker)
        if (!(headerStart < ctaIndex && bodyIndex > ctaIndex)) {
          problems.push('CTA не до контента: ' + page.urlPath)
          continue
        }
        // Главная кнопка — первая в разметке, а не вторичная.
        const firstButton = anchorRecords(html).find((anchor) => anchor.classes.includes('button'))?.href ?? null
        if (firstButton !== ctaMatch.href) {
          problems.push('первая кнопка не совпадает с CTA шапки: ' + page.urlPath)
          continue
        }
        const url = resolveHref(page.urlPath, ctaMatch.href)
        const expectedSearch = page.lang === 'en' ? '?lang=en' : ''
        if (url.pathname !== '/' || url.search !== expectedSearch || !url.hash.startsWith('#/')) {
          problems.push('CTA ведёт не в приложение на языке страницы: ' + page.urlPath + ' → ' + ctaMatch.href)
          continue
        }
        if (page.kind === 'grammar') {
          const ref = course.grammar.find((section) => section.id === page.id)
          const topic = course.categories.find((category) => grammarIdsOf(category).includes(ref.id))
          const expectedHash = '#/lesson/' + topic.id + '/1'
          if (url.hash !== expectedHash) {
            problems.push('CTA грамматики ' + page.urlPath + ': ' + url.hash + ', ожидался ' + expectedHash)
          }
          const secondary = anchorByClassSet(header, ['button', 'button-secondary'])?.href ?? null
          if (!secondary || resolveHref(page.urlPath, secondary).hash !== '#/grammar/' + page.id) {
            problems.push('нет второго действия в справочник на ' + page.urlPath)
          }
        }
        if (page.kind === 'cheat') {
          if (url.hash !== '#/cheats/' + page.id) {
            problems.push('CTA шпаргалки ' + page.urlPath + ': ' + url.hash)
          }
        }
        if (page.kind === 'word') {
          const category = course.categories.find((item) => item.id === page.id)
          const entries = buildWordEntries(wordsByTopic.get(category.id), course.lessonSize)
          const entry = entries.find((item) => item.slug === page.slug)
          const expectedHash = '#/lesson/' + category.id + '/' + entry.lesson
          if (url.hash !== expectedHash) {
            problems.push('CTA слова ' + page.urlPath + ': ' + url.hash + ', ожидался ' + expectedHash)
          }
        }
      }
      expect(problems, problems.slice(0, 10).join('\n')).toEqual([])
    },
    60_000,
  )

  it('списки /grammar/ и /cheats/: CTA-кнопка в page-head ведёт в интерактивный раздел тренажёра', () => {
    const expected = {
      'grammar-list': {
        ru: ['Открыть интерактивную грамматику', '#/grammar'],
        en: ['Open interactive grammar', '#/grammar'],
      },
      'cheat-list': {
        ru: ['Открыть интерактивные шпаргалки', '#/cheats'],
        en: ['Open interactive cheat sheets', '#/cheats'],
      },
    }
    for (const kind of ['grammar-list', 'cheat-list']) {
      for (const page of pagesOfKind(kind)) {
        const [text, hash] = expected[kind][page.lang]
        const header = /<header class="page-head">([\s\S]*?)<\/header>/.exec(page.html)?.[1] ?? ''
        const anchors = anchorRecords(header)
        const cta = anchorByClassSet(header, ['button'])
        expect(cta, 'нет CTA-кнопки в page-head: ' + page.urlPath).toBeTruthy()
        expect(cta.text).toBe(text)
        // CTA лежит именно в обёртке p.actions внутри page-head; блока list-links в шапке нет.
        const actions = paragraphRecords(header).filter((paragraph) =>
          sameClassSet(paragraph.classes, ['actions']),
        )
        expect(actions.length, 'ожидался один p.actions в page-head: ' + page.urlPath).toBe(1)
        const actionsCta = anchorByClassSet(actions[0].inner, ['button'])
        expect(actionsCta, 'CTA не внутри p.actions: ' + page.urlPath).toBeTruthy()
        expect(actionsCta.href).toBe(cta.href)
        expect(actionsCta.text).toBe(cta.text)
        expect(
          anchors.filter((anchor) => sameClassSet(anchor.classes, ['button'])).length,
          'в page-head должен быть ровно один a.button: ' + page.urlPath,
        ).toBe(1)
        expect(
          elementClasses(header).some((classes) => classes.includes('list-links')),
          'блок list-links в page-head: ' + page.urlPath,
        ).toBe(false)
        const url = resolveHref(page.urlPath, cta.href)
        expect(url.pathname).toBe('/')
        expect(url.search).toBe(page.lang === 'en' ? '?lang=en' : '')
        expect(url.hash).toBe(hash)
        // Ссылка list-links превращена в кнопку: в шапке нет второй ссылки на тот же адрес.
        const sameTarget = anchors.filter((anchor) => {
          const resolved = resolveHref(page.urlPath, anchor.href)
          return resolved.pathname === url.pathname && resolved.search === url.search && resolved.hash === url.hash
        })
        expect(sameTarget.length, 'дубль ссылки в page-head: ' + page.urlPath).toBe(1)
        const firstButton = anchorRecords(page.html).find((anchor) => anchor.classes.includes('button'))?.href ?? null
        expect(firstButton).toBe(cta.href)
      }
    }
  })

  it('тач-цели ссылок шапки, футера и крошек — не меньше 44×44', () => {
    const base = baseCss(SEO_CSS)
    const mobile = cssBlock(SEO_CSS, '@media (max-width: 719px)')
    const targets = [
      [base, '.site-nav a'],
      [base, '.footer-nav a'],
      [mobile, '.breadcrumbs a'],
    ]
    for (const [fragment, selector] of targets) {
      const declarations = declarationsOf(fragment, [selector])
      expect(declarations.display, selector).toBe('inline-flex')
      expect(declarations['align-items'], selector).toBe('center')
      expect(declarations['justify-content'], selector).toBe('center')
      expect(declarations['min-height'], selector).toBe('44px')
      expect(declarations['min-width'], selector).toBe('44px')
    }
  })

  it('на индексируемых страницах нет noindex; canonical, hreflang и JSON-LD эталонных страниц не изменились', () => {
    for (const page of site.pages) {
      expect(page.html, page.urlPath).not.toMatch(/<meta[^>]+name="robots"/i)
      expect(page.html, page.urlPath).not.toContain('noindex')
    }
    for (const [urlPath, reference] of Object.entries(REFERENCE_PAGES)) {
      const page = pagesByPath.get(urlPath)
      expect(page, urlPath).toBeTruthy()
      expect(findLink(page.html, 'canonical'), urlPath).toBe(reference.canonical)
      for (const lang of ['ru', 'en', 'x-default']) {
        expect(findLink(page.html, 'alternate', lang), urlPath + ' ' + lang).toBe(reference.alternates[lang])
      }
      const jsonLd = [...page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .map((match) => match[1])
        .join('\n')
      expect(createHash('sha256').update(jsonLd).digest('hex'), urlPath + ': JSON-LD изменился').toBe(
        reference.jsonLdSha256,
      )
    }
  })
})

describe('прогрев оболочки приложения с SEO-страниц (W8-02)', () => {
  const pageOf = (urlPath) => {
    const page = pagesByPath.get(urlPath)
    expect(page, urlPath).toBeTruthy()
    return page
  }

  it('warmDataOf читает данные прогрева при другом имени переменной и многострочном JSON', () => {
    const html = [
      '<html><body>',
      '<script data-shell-warm>',
      '(function () {',
      '  var cfg = {',
      '    "doc": "../../",',
      '    "js": "../../assets/index-test.js",',
      '    "css": "../../assets/index-test.css"',
      '  };',
      '})();',
      '</script>',
      '</body></html>',
    ].join('\n')
    expect(warmDataOf(html)).toEqual({
      doc: '../../',
      js: '../../assets/index-test.js',
      css: '../../assets/index-test.css',
    })
  })

  it('инлайн-скрипт есть на каждой странице: без src, module и статических prefetch', () => {
    const warmTag = '<script ' + SHELL_WARM_ATTR + '>'
    for (const page of site.pages) {
      const html = page.html
      const scriptTags = html.match(/<script\b[^>]*>/g) || []
      expect(scriptTags.filter((tag) => tag === warmTag).length, page.urlPath).toBe(1)
      expect(html.match(/<script\b[^>]*data-shell-warm[^>]*>/g) || []).toEqual([warmTag])
      expect(html).not.toMatch(/<script[^>]+src=/i)
      expect(html).not.toMatch(/<script[^>]+type="module"/i)
      expect(html).not.toMatch(/<link[^>]+rel="prefetch"/i)
      // Скрипт стоит после контента, перед </body>: отрисовку не блокирует.
      expect(html.lastIndexOf(warmTag)).toBeGreaterThan(html.lastIndexOf('</main>'))
      expect(html.lastIndexOf(warmTag)).toBeLessThan(html.lastIndexOf('</body>'))
    }
  }, 60_000)

  it('имена ассетов подставляются из сборки dist/index.html, а не хардкодятся', () => {
    expect(parseShellAssets(DIST_INDEX_FIXTURE)).toEqual(SHELL_ASSETS)
    expect(() => parseShellAssets('<html><head></head></html>')).toThrow(/главный JS-чанк/)
    expect(() => parseShellAssets('<script type="module" src="./assets/index-a.js"></script>')).toThrow(/CSS-бандл/)
    expect(() => parseShellAssets('<script type="module" src="./assets/index-a.js"></script><link rel="preload" as="style" href="./assets/index-a.css">')).not.toThrow()

    const distDir = mkdtempSync(path.join(tmpdir(), 'kazakh-seo-dist-'))
    const outDir = mkdtempSync(path.join(tmpdir(), 'kazakh-seo-out-'))
    try {
      writeFileSync(path.join(distDir, 'index.html'), DIST_INDEX_FIXTURE, 'utf8')
      expect(discoverShellAssets(distDir)).toEqual(SHELL_ASSETS)
      // generateSite без shellAssets берёт имена из готового dist/index.html в outDir.
      writeFileSync(path.join(outDir, 'index.html'), DIST_INDEX_FIXTURE, 'utf8')
      const built = generateSite({ dataDir, outDir })
      for (const page of built.pages) {
        expect(page.html, page.urlPath).toContain(SHELL_ASSETS.script)
        expect(page.html, page.urlPath).toContain(SHELL_ASSETS.style)
      }
      const word = built.pages.find((page) => page.urlPath === '/words/greetings/salem/')
      const data = warmDataOf(readFileSync(path.join(outDir, word.filePath), 'utf8'))
      expect(data.js).toBe('../../../' + SHELL_ASSETS.script)
      expect(data.css).toBe('../../../' + SHELL_ASSETS.style)
    } finally {
      rmSync(distDir, { recursive: true, force: true })
      rmSync(outDir, { recursive: true, force: true })
    }
    expect(() => discoverShellAssets(path.join(tmpdir(), 'kazakh-seo-missing-dist-' + Date.now()))).toThrow(/не найден/)
  }, 60_000)

  it('parseShellAssets пропускает <script src> без type="module" и без module-скрипта даёт понятную ошибку', () => {
    const plainFirst = [
      '<html><head>',
      '  <script src="./assets/legacy.js"></script>',
      '  <script type="module" crossorigin src="./assets/index-module.js"></script>',
      '  <link rel="preload" as="style" crossorigin href="./assets/index-module.css">',
      '</head><body></body></html>',
    ].join('\n')
    expect(parseShellAssets(plainFirst)).toEqual({
      script: 'assets/index-module.js',
      style: 'assets/index-module.css',
    })

    const noModule = [
      '<html><head>',
      '  <script src="./assets/legacy.js"></script>',
      '  <link rel="preload" as="style" crossorigin href="./assets/index-module.css">',
      '</head><body></body></html>',
    ].join('\n')
    expect(() => parseShellAssets(noModule)).toThrow(/главный JS-чанк/)
  })

  it('parseShellAssets из нескольких module-скриптов выбирает первый', () => {
    const twoModules = [
      '<html><head>',
      '  <script type="module" crossorigin src="./assets/index-first.js"></script>',
      '  <script type="module" crossorigin src="./assets/index-second.js"></script>',
      '  <link rel="preload" as="style" crossorigin href="./assets/index-first.css">',
      '</head><body></body></html>',
    ].join('\n')
    expect(parseShellAssets(twoModules)).toEqual({
      script: 'assets/index-first.js',
      style: 'assets/index-first.css',
    })
  })

  it('пути относительные и верные для разной глубины: темы, слова, грамматика, шпаргалки и en-страницы', () => {
    const checks = [
      '/topics/greetings/',
      '/words/',
      '/words/greetings/salem/',
      '/grammar/harmony/',
      cheatPath('ru', cheatIndex.items[0].id),
      '/en/topics/greetings/',
      '/en/words/',
      '/en/words/greetings/salem/',
      '/en/grammar/harmony/',
    ]
    for (const urlPath of checks) {
      const page = pageOf(urlPath)
      const data = warmDataOf(page.html)
      const prefix = '../'.repeat(urlPath.split('/').filter(Boolean).length)
      const isEn = urlPath.startsWith('/en/')
      expect(data.doc, urlPath).toBe(prefix + (isEn ? '?lang=en' : ''))
      expect(data.js, urlPath).toBe(prefix + SHELL_ASSETS.script)
      expect(data.css, urlPath).toBe(prefix + SHELL_ASSETS.style)
      for (const key of ['doc', 'js', 'css']) {
        expect(data[key].startsWith('/'), urlPath + ' ' + key).toBe(false)
        expect(data[key].startsWith('//'), urlPath + ' ' + key).toBe(false)
        expect(/^[a-z]+:/i.test(data[key]), urlPath + ' ' + key).toBe(false)
      }
      const doc = resolveHref(urlPath, data.doc)
      expect(doc.pathname, urlPath).toBe('/')
      expect(doc.search, urlPath).toBe(isEn ? '?lang=en' : '')
      expect(doc.hash, urlPath).toBe('')
      expect(resolveHref(urlPath, data.js).pathname, urlPath).toBe('/' + SHELL_ASSETS.script)
      expect(resolveHref(urlPath, data.css).pathname, urlPath).toBe('/' + SHELL_ASSETS.style)
      // Тот же документ приложения, что и у CTA, только без хеша.
      const cta = anchorByClass(page.html, 'button')
      if (cta) {
        const ctaUrl = resolveHref(urlPath, cta)
        expect(ctaUrl.pathname, urlPath).toBe(doc.pathname)
        expect(ctaUrl.search, urlPath).toBe(doc.search)
        expect(ctaUrl.hash.startsWith('#/'), urlPath).toBe(true)
      }
    }
    for (const page of site.pages) {
      const data = warmDataOf(page.html)
      expect(data.doc.startsWith('../'), page.urlPath).toBe(true)
      expect(data.js.startsWith('../') && data.js.endsWith('/' + SHELL_ASSETS.script), page.urlPath).toBe(true)
      expect(data.css.startsWith('../') && data.css.endsWith('/' + SHELL_ASSETS.style), page.urlPath).toBe(true)
      expect(resolveHref(page.urlPath, data.js).pathname, page.urlPath).toBe('/' + SHELL_ASSETS.script)
      expect(resolveHref(page.urlPath, data.css).pathname, page.urlPath).toBe('/' + SHELL_ASSETS.style)
      const doc = resolveHref(page.urlPath, data.doc)
      expect(doc.pathname, page.urlPath).toBe('/')
      expect(doc.hash, page.urlPath).toBe('')
    }
  }, 60_000)

  it('без намерения прогрева нет; pointerenter/focusin на ссылке в приложение дают три prefetch, идемпотентно', () => {
    const html = pageOf('/topics/greetings/').html
    const harness = makeWarmHarness(html)
    expect(harness.links.length).toBe(0)

    // Статические ссылки и наведение на них прогрев не запускают.
    const staticLink = makeAnchor('../../grammar/')
    harness.fireDocument('pointerenter', { target: staticLink })
    harness.fireDocument('focusin', { target: staticLink })
    expect(harness.links.length).toBe(0)
    // На десктопе (hover: hover) обработчика прокрутки нет.
    expect(harness.windowListeners.filter((listener) => listener.type === 'scroll').length).toBe(0)
    harness.fireWindow('scroll', {})
    expect(harness.links.length).toBe(0)

    // pointerenter на вложенном элементе ссылки в приложение.
    const appLink = makeAnchor('../../#/lesson/greetings/1')
    harness.fireDocument('pointerenter', { target: { nodeType: 1, tagName: 'SPAN', parentNode: appLink } })
    expect(harness.links.length).toBe(3)
    expect(harness.links.map((link) => link.rel)).toEqual(['prefetch', 'prefetch', 'prefetch'])
    expect(harness.links.map((link) => link.attrs)).toEqual([
      { href: '../../', as: 'document', [SHELL_WARM_ATTR]: '' },
      { href: '../../assets/index-TESTmain.js', as: 'script', crossorigin: 'anonymous', [SHELL_WARM_ATTR]: '' },
      { href: '../../assets/index-TEST.css', as: 'style', crossorigin: 'anonymous', [SHELL_WARM_ATTR]: '' },
    ])
    expect(harness.rootAttrs[SHELL_WARM_ATTR]).toBe('1')

    // Повторные события не дублируют ссылки.
    harness.fireDocument('pointerenter', { target: appLink })
    harness.fireDocument('focusin', { target: appLink })
    expect(harness.links.length).toBe(3)

    // focusin на ссылке в приложение — такой же запуск.
    const focus = makeWarmHarness(html)
    focus.fireDocument('focusin', { target: appLink })
    expect(focus.links.length).toBe(3)

    // На английской странице документ прогревается с ?lang=en.
    const en = makeWarmHarness(pageOf('/en/topics/greetings/').html)
    en.fireDocument('pointerenter', { target: makeAnchor('../../../?lang=en#/lesson/greetings/1') })
    expect(en.links.map((link) => link.attrs.href)).toEqual([
      '../../../?lang=en',
      '../../../assets/index-TESTmain.js',
      '../../../assets/index-TEST.css',
    ])
  })

  it('сенсорные устройства: первая прокрутка (пассивный обработчик, один раз) запускает прогрев', () => {
    const html = pageOf('/topics/greetings/').html
    const touch = makeWarmHarness(html, { hoverNone: true })
    expect(touch.links.length).toBe(0)
    const scrollListeners = touch.windowListeners.filter((listener) => listener.type === 'scroll')
    expect(scrollListeners.length).toBe(1)
    expect(scrollListeners[0].options).toEqual({ passive: true, once: true })
    touch.fireWindow('scroll', {})
    expect(touch.links.length).toBe(3)
    touch.fireWindow('scroll', {})
    expect(touch.links.length).toBe(3)
  })

  it('saveData запрещает прогрев для любого намерения', () => {
    const html = pageOf('/topics/greetings/').html
    const save = makeWarmHarness(html, { saveData: true })
    save.fireDocument('pointerenter', { target: makeAnchor('../../#/lesson/greetings/1') })
    save.fireDocument('focusin', { target: makeAnchor('../../#/lesson/greetings/1') })
    expect(save.links.length).toBe(0)
    const saveTouch = makeWarmHarness(html, { saveData: true, hoverNone: true })
    saveTouch.fireWindow('scroll', {})
    expect(saveTouch.links.length).toBe(0)
  })

  it('работает без Network Information и matchMedia', () => {
    const html = pageOf('/topics/greetings/').html
    const bare = makeWarmHarness(html, { connection: false, matchMedia: false })
    bare.fireDocument('pointerenter', { target: makeAnchor('../../#/lesson/greetings/1') })
    expect(bare.links.length).toBe(3)
    const bareTouch = makeWarmHarness(html, { connection: false, matchMedia: false, hoverNone: true })
    expect(bareTouch.windowListeners.filter((listener) => listener.type === 'scroll').length).toBe(0)
    expect(bareTouch.links.length).toBe(0)
  })

  it('скрипт прогрева переживает исключения appendChild, matchMedia и navigator.connection', () => {
    const html = pageOf('/topics/greetings/').html
    const appLink = () => makeAnchor('../../#/lesson/greetings/1')

    // appendChild бросает: исключение не всплывает, обработчики остаются рабочими.
    const appendFail = makeWarmHarness(html, { appendChildThrows: true })
    expect(() => appendFail.fireDocument('pointerenter', { target: appLink() })).not.toThrow()
    expect(() => appendFail.fireDocument('focusin', { target: appLink() })).not.toThrow()
    expect(appendFail.links.length).toBe(0)
    expect(appendFail.rootAttrs[SHELL_WARM_ATTR]).not.toBe('1')
    expect(appendFail.documentListeners.map((listener) => listener.type)).toEqual(['pointerenter', 'focusin'])

    // matchMedia бросает: скрипт загружается целиком, прогрев по намерению работает.
    let mediaFail
    expect(() => {
      mediaFail = makeWarmHarness(html, { matchMediaThrows: true })
    }).not.toThrow()
    expect(mediaFail.windowListeners.filter((listener) => listener.type === 'scroll').length).toBe(0)
    mediaFail.fireDocument('pointerenter', { target: appLink() })
    expect(mediaFail.links.length).toBe(3)

    // Геттер navigator.connection бросает: это не блокирует прогрев и не роняет обработчик.
    const connectionFail = makeWarmHarness(html, { connectionThrows: true })
    connectionFail.fireDocument('pointerenter', { target: appLink() })
    expect(connectionFail.links.length).toBe(3)
  })

  it('после исключения прогрев не оставляет data-shell-warm="1", повторное намерение греет заново', () => {
    const html = pageOf('/topics/greetings/').html
    const appLink = () => makeAnchor('../../#/lesson/greetings/1')

    // Первая попытка падает на первом же appendChild: ссылок 0, флаг не выставлен, прогрев не завершён.
    const once = makeWarmHarness(html, { appendChildThrows: 1 })
    expect(() => once.fireDocument('pointerenter', { target: appLink() })).not.toThrow()
    expect(once.links.length).toBe(0)
    expect(once.rootAttrs[SHELL_WARM_ATTR]).not.toBe('1')
    // Повторное намерение срабатывает и доводит прогрев до трёх ссылок; дальше — идемпотентно.
    once.fireDocument('pointerenter', { target: appLink() })
    expect(once.links.length).toBe(3)
    expect(once.rootAttrs[SHELL_WARM_ATTR]).toBe('1')
    once.fireDocument('focusin', { target: appLink() })
    expect(once.links.length).toBe(3)

    // Частичное состояние: первый prefetch добавлен, второй бросает — добавленная ссылка убрана, флаг снят.
    const partial = makeWarmHarness(html, { appendChildThrows: [2] })
    expect(() => partial.fireDocument('focusin', { target: appLink() })).not.toThrow()
    expect(partial.links.length).toBe(0)
    expect(partial.rootAttrs[SHELL_WARM_ATTR]).not.toBe('1')
    partial.fireDocument('focusin', { target: appLink() })
    expect(partial.links.length).toBe(3)
    expect(partial.rootAttrs[SHELL_WARM_ATTR]).toBe('1')

    // Если прогрев уже отмечен флагом, повторное намерение ничего не добавляет.
    const already = makeWarmHarness(html)
    already.rootAttrs[SHELL_WARM_ATTR] = '1'
    already.fireDocument('pointerenter', { target: appLink() })
    expect(already.links.length).toBe(0)
    expect(already.rootAttrs[SHELL_WARM_ATTR]).toBe('1')
  })

  it('опасные имена ассетов (</script>, <!--, U+2028, U+2029) не ломают инлайн-скрипт прогрева', () => {
    const hostileAssets = {
      script: 'assets/</script><script>window.__pwned=1</script>\u2028\u2029<!--.js',
      style: 'assets/</script>\u2028\u2029<!--.css',
    }
    const template =
      '<!doctype html><html lang="ru"><head><link rel="stylesheet" href="./seo.css"></head><body><main>ok</main></body></html>'
    const html = injectShellWarm(template, { urlPath: '/topics/greetings/', shellAssets: hostileAssets })

    expect(html.match(/<script\b/gi) || []).toHaveLength(1)
    expect(html.match(/<script data-shell-warm>/g) || []).toHaveLength(1)
    expect(html.match(/<\/script\s*>/gi) || []).toHaveLength(1)

    const script = warmScriptOf(html)
    expect(script).toBeTruthy()
    expect(script).not.toMatch(/<\/script/i)
    expect(script).not.toMatch(/<!--/)
    expect(script).not.toMatch(/[\u2028\u2029]/)
    expect(() => new Function(script)).not.toThrow()

    const data = warmDataOf(html)
    expect(data.js).toBe('../../' + hostileAssets.script)
    expect(data.css).toBe('../../' + hostileAssets.style)
    expect(data.doc).toBe('../../')
  })
})
