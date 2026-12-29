// Генератор статических SEO-страниц разделов грамматики и шпаргалок.
// Запускается после `vite build`: читает data/ и пишет в dist/ готовые HTML-страницы
// без JavaScript приложения и внешних запросов (только разметка, JSON-LD и инлайн-скрипт
// прогрева оболочки по намерению посетителя), общий CSS и sitemap.xml.
// Чистые функции экспортируются для тестов (scripts/build-seo.test.mjs).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Marked } from 'marked'
import { Resvg } from '@resvg/resvg-js'

export const SITE_ORIGIN = 'https://learn.qazaqstan.world'
export const SITE_NAME = 'Қазақ тілі'
export const OG_IMAGE = SITE_ORIGIN + '/og-image.png'
export const LANGS = ['ru', 'en']
export const LEVELS = ['a1', 'a2', 'b1', 'b2', 'c1']
export const CSS_FILE = 'seo.css'
export const TITLE_MAX = 60
export const TITLE_PAGE_MAX = 65
export const DESCRIPTION_MAX = 160
export const DESCRIPTION_MIN = 70
/** Страницы слов в sitemap: 5400 словарных статей закрывают длинный хвост запросов вида «слово перевод». */
export const WORDS_IN_SITEMAP = true
/** Атрибут инлайн-скрипта прогрева и создаваемых им prefetch-ссылок оболочки приложения. */
export const SHELL_WARM_ATTR = 'data-shell-warm'

// --- Экранирование ---

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** JSON для вставки в <script>: валидный JSON и без последовательностей, закрывающих тег. */
function serializeJsonLd(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

// --- Markdown ---

const markdownParser = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    // Сырой HTML из данных не выполняется: теги экранируются, как в приложении.
    html(token) {
      return escapeHtml(token.raw)
    },
  },
})

const TABLE_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }

/** Подписи столбцов таблицы из её thead (без тегов и сущностей) — для доступного имени обёртки. */
function tableColumnsLabel(html) {
  return [...String(html).matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)]
    .map((match) =>
      match[1]
        .replace(/<[^>]*>/g, '')
        .replace(/&(amp|lt|gt|quot|#39|apos);/g, (_entity, name) => TABLE_ENTITIES[name] ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join(', ')
}

/** Доступное имя прокручиваемой таблицы: шаблон языка страницы («Таблица: {cols}») и подписи столбцов. */
function tableRegionLabel(html, template) {
  const columns = tableColumnsLabel(html)
  const pattern = String(template ?? '{cols}')
  if (!columns) return pattern.replace(/\s*\{cols\}\s*/, '').replace(/[\s:—\-]+$/, '').trim()
  return pattern.replace('{cols}', columns)
}

/** Markdown → HTML. Таблицы получают фокусируемую обёртку для горизонтальной прокрутки на узких экранах. */
export function renderMarkdown(markdown, lang = 'ru') {
  const html = markdownParser.parse(String(markdown), { async: false })
  const template = (TEXT[lang] ?? TEXT.ru).tableRegion
  return String(html).replace(/<table>([\s\S]*?)<\/table>/g, (_match, inner) => {
    const label = tableRegionLabel(inner, template)
    return `<div class="table-wrap" tabindex="0" role="group" aria-label="${escapeHtml(label)}"><table>${inner}</table></div>`
  })
}

/** YAML-шапка вида key: value; возвращает данные шапки и тело без неё. */
export function parseFrontMatter(text) {
  const source = String(text).replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(source)
  if (!match) return { data: {}, body: source }
  const data = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim())
    if (pair) data[pair[1]] = pair[2].trim().replace(/^["']|["']$/g, '')
  }
  return { data, body: source.slice(match[0].length) }
}

export function stripFrontMatter(text) {
  return parseFrontMatter(text).body
}

function stripInlineMarkdown(text) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Первый текстовый абзац статьи без markdown-разметки: заголовки, таблицы, цитаты и списки пропускаются. */
export function firstParagraphText(markdown) {
  const body = stripFrontMatter(markdown)
  const paragraphs = []
  let current = []
  const flush = () => {
    if (current.length) {
      paragraphs.push(current.join(' '))
      current = []
    }
  }
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      flush()
      continue
    }
    if (
      line.startsWith('#') ||
      line.startsWith('|') ||
      line.startsWith('>') ||
      /^([-*+]|\d+[.)])\s/.test(line)
    ) {
      flush()
      continue
    }
    current.push(line)
  }
  flush()
  return stripInlineMarkdown(paragraphs[0] ?? '')
}

/** Обрезает текст до max знаков: по концу предложения, если он близко, иначе по границе слова. */
/** Заголовок страницы слова не длиннее TITLE_MAX символов вместе с брендом; длинный перевод режется по границе слова. */
export function wordTitleText(kk, translation) {
  const suffix = ' — ' + SITE_NAME
  const separator = ' — '
  const maxCore = TITLE_MAX - suffix.length
  const full = kk + separator + translation
  if (full.length <= maxCore) return full + suffix
  const budget = maxCore - kk.length - separator.length
  return kk + separator + truncateText(translation, budget) + suffix
}

/** Заголовок статьи или списка: название, ключевой суффикс и бренд; длинное название режется по границе слова. */
export function pageTitleText(title, suffix) {
  const tail = ' — ' + suffix + ' | ' + SITE_NAME
  return truncateText(title, TITLE_PAGE_MAX - tail.length) + tail
}

/**
 * Короткие названия разделов для title, когда полное название не помещается в TITLE_PAGE_MAX.
 * Задаются целиком, чтобы title собирался без обрезания посередине перечисления.
 */
export const GRAMMAR_SHORT_TITLES = {
  sentence: {
    ru: 'Сложные предложения: союзы',
    en: 'Complex sentences: conjunctions',
  },
}

/** Исходное название раздела для title: короткая форма (если задана) или полное название из course.json. */
export function grammarTitleSource(ref, lang) {
  return GRAMMAR_SHORT_TITLES[ref.id]?.[lang] ?? ref.title[lang]
}

export function truncateText(value, max = 160) {
  const text = String(value).replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const minSentence = Math.min(80, Math.floor(max / 2))
  let boundary = -1
  for (const match of text.matchAll(/[.!?…](?=\s)/g)) {
    const end = match.index + 1
    if (end > max) break
    const next = text.slice(end).trimStart()[0] ?? ''
    if (end >= minSentence && (!next || /[A-ZА-ЯЁӘҒҚҢӨҰҮҺІ0-9«"“]/.test(next))) boundary = end
  }
  if (boundary > 0) return text.slice(0, boundary).trim()
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  const body = space > Math.floor(max / 2) ? cut.slice(0, space) : cut
  return body.replace(/[\s,;:—–-]+$/, '') + '…'
}

/** Описание для meta: первый абзац статьи, ужатый до max знаков. */
export function makeDescription(markdown, max = 160) {
  return truncateText(firstParagraphText(markdown), max)
}

/** Дополняет описание короче DESCRIPTION_MIN знаков хвостом и укладывает в DESCRIPTION_MAX. */
export function extendDescription(base, tail, max = DESCRIPTION_MAX) {
  const text = String(base).trim()
  if (text.length >= DESCRIPTION_MIN) return text
  const head = text.replace(/[\s.!?…]+$/, '')
  return truncateText((head ? head + '. ' : '') + tail, max)
}

// --- Адреса ---

export function absoluteUrl(urlPath) {
  return SITE_ORIGIN + urlPath
}

export function grammarPath(lang, id) {
  return (lang === 'en' ? '/en' : '') + '/grammar/' + id + '/'
}

export function grammarListPath(lang) {
  return (lang === 'en' ? '/en' : '') + '/grammar/'
}

export function cheatPath(lang, id) {
  return (lang === 'en' ? '/en' : '') + '/cheats/' + id + '/'
}

export function cheatListPath(lang) {
  return (lang === 'en' ? '/en' : '') + '/cheats/'
}

export function coursePath(lang) {
  return (lang === 'en' ? '/en' : '') + '/course/'
}

export function topicsListPath(lang) {
  return (lang === 'en' ? '/en' : '') + '/topics/'
}

export function topicPath(lang, id) {
  return (lang === 'en' ? '/en' : '') + '/topics/' + id + '/'
}

export function wordsHubPath(lang) {
  return (lang === 'en' ? '/en' : '') + '/words/'
}

export function wordPath(lang, topicId, slug) {
  return (lang === 'en' ? '/en' : '') + '/words/' + topicId + '/' + slug + '/'
}

/** Путь файла относительно dist/ для адреса страницы с завершающей косой. */
export function filePathFor(urlPath) {
  return urlPath.replace(/^\/+/, '') + 'index.html'
}

/** Префикс пути к корню сайта из каталога страницы: '../../' для /grammar/accusative/. */
export function rootPrefix(urlPath) {
  return '../'.repeat(urlPath.split('/').filter(Boolean).length)
}

/** Относительная ссылка с одной страницы на другую (обе — пути от корня с завершающей косой). */
export function relativeUrl(fromPath, toPath) {
  return rootPrefix(fromPath) + toPath.replace(/^\/+/, '')
}

/**
 * Ссылка на хеш-маршрут приложения с текущей страницы: '../../#/lesson/cat/1'.
 * С английских страниц (/en/…) несёт ?lang=en, чтобы приложение открылось на английском.
 */
export function appHref(fromPath, route) {
  const langQuery = /^\/en(\/|$)/.test(fromPath) ? '?lang=en' : ''
  return rootPrefix(fromPath) + langQuery + '#' + route
}

// --- Прогрев оболочки приложения с SEO-страниц (W8-02) ---

function normalizeAssetHref(href) {
  const value = String(href).trim()
  if (!value || /^[a-z]+:/i.test(value) || value.startsWith('//')) {
    throw new Error('build-seo: ассет оболочки должен быть относительным: ' + href)
  }
  return value.replace(/^\.\//, '').replace(/^\/+/, '')
}

/** Имена главного JS-чанка и CSS-бандла приложения из HTML собранного dist/index.html. */
export function parseShellAssets(indexHtml) {
  const source = String(indexHtml)
  let script = null
  for (const match of source.matchAll(/<script\b([^>]*)>/g)) {
    const attrs = match[1]
    const src = /\bsrc="([^"]+)"/.exec(attrs)?.[1]
    if (src && /\btype="module"/.test(attrs) && !attrs.includes(SHELL_WARM_ATTR)) {
      script = src
      break
    }
  }
  let style = null
  for (const match of source.matchAll(/<link\b([^>]*)>/g)) {
    const attrs = match[1]
    const href = /\bhref="([^"]+)"/.exec(attrs)?.[1]
    if (href && /\bas="style"/.test(attrs)) {
      style = href
      break
    }
  }
  if (!style) {
    for (const match of source.matchAll(/<link\b([^>]*)>/g)) {
      const attrs = match[1]
      const href = /\bhref="([^"]+)"/.exec(attrs)?.[1]
      if (href && /\brel="stylesheet"/.test(attrs)) {
        style = href
        break
      }
    }
  }
  if (!script) throw new Error('build-seo: в dist/index.html не найден главный JS-чанк приложения')
  if (!style) throw new Error('build-seo: в dist/index.html не найден CSS-бандл приложения')
  return { script: normalizeAssetHref(script), style: normalizeAssetHref(style) }
}

/** Читает имена ассетов оболочки из готового dist/index.html. */
export function discoverShellAssets(distDir) {
  const indexPath = path.join(distDir, 'index.html')
  let html
  try {
    html = readFileSync(indexPath, 'utf8')
  } catch {
    throw new Error('build-seo: не найден ' + indexPath + ' — генератор запускается после vite build')
  }
  return parseShellAssets(html)
}

/**
 * Инлайн-скрипт прогрева оболочки приложения по намерению посетителя: без зависимостей,
 * без внешних запросов и только по pointerenter/focusin на ссылке в приложение (a[href] с «#/»)
 * или по первой прокрутке на сенсорных устройствах. При saveData прогрева нет.
 * Имена ассетов и пути подставляются на этапе сборки; код без «=>» и шаблонных строк.
 */
export function renderShellWarmScript({ urlPath, shellAssets }) {
  const prefix = rootPrefix(urlPath)
  const appDocument = appHref(urlPath, '/').replace(/#\/$/, '')
  const data = {
    doc: appDocument,
    js: prefix + normalizeAssetHref(shellAssets.script),
    css: prefix + normalizeAssetHref(shellAssets.style),
  }
  const code = `(function () {
  var a = ${serializeJsonLd(data)};
  var done = false;
  function blocked() {
    try {
      var c = navigator.connection;
      return !!(c && c.saveData === true);
    } catch (e) {
      return false;
    }
  }
  function warm() {
    if (done || blocked()) return;
    var root;
    var head;
    var added = [];
    try {
      root = document.documentElement;
      if (root.getAttribute('${SHELL_WARM_ATTR}') === '1') {
        done = true;
        return;
      }
      head = document.head || root;
      var items = [
        [a.doc, 'document', false],
        [a.js, 'script', true],
        [a.css, 'style', true]
      ];
      for (var i = 0; i < items.length; i++) {
        var link = document.createElement('link');
        link.rel = 'prefetch';
        link.setAttribute('href', items[i][0]);
        link.setAttribute('as', items[i][1]);
        if (items[i][2]) link.setAttribute('crossorigin', 'anonymous');
        link.setAttribute('${SHELL_WARM_ATTR}', '');
        head.appendChild(link);
        added.push(link);
      }
      if (!added.length) return;
      root.setAttribute('${SHELL_WARM_ATTR}', '1');
      done = true;
    } catch (e) {
      for (var j = 0; j < added.length; j++) {
        try {
          head.removeChild(added[j]);
        } catch (e2) {}
      }
      try {
        root.removeAttribute('${SHELL_WARM_ATTR}');
      } catch (e3) {}
    }
  }
  function intent(e) {
    if (done) return;
    var el = e && e.target;
    while (el && el.nodeType === 1) {
      if (el.tagName && String(el.tagName).toUpperCase() === 'A') {
        var href = el.getAttribute ? el.getAttribute('href') : '';
        if (href && href.indexOf('#/') !== -1) warm();
        return;
      }
      el = el.parentNode;
    }
  }
  try {
    document.addEventListener('pointerenter', intent, true);
    document.addEventListener('focusin', intent, true);
  } catch (e) {}
  try {
    if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
      window.addEventListener('scroll', warm, { passive: true, once: true });
    }
  } catch (e) {}
})();`
  return `<script ${SHELL_WARM_ATTR}>\n  ${code.replace(/\n/g, '\n  ')}\n</script>`
}

/** Вставляет инлайн-скрипт прогрева перед закрывающим тегом body. */
export function injectShellWarm(html, { urlPath, shellAssets }) {
  const script = renderShellWarmScript({ urlPath, shellAssets })
  const index = html.lastIndexOf('</body>')
  if (index < 0) throw new Error('build-seo: в шаблоне страницы нет </body>')
  return html.slice(0, index) + script + '\n' + html.slice(index)
}

// --- Тексты страниц ---

function pluralRu(n, one, few, many) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

function pluralEn(n, singular, plural = singular + 's') {
  return n === 1 ? singular : plural
}

const TEXT = {
  ru: {
    home: 'Главная',
    grammar: 'Грамматика',
    cheats: 'Шпаргалки',
    levels: 'Уровни',
    trainer: 'Тренажёр',
    breadcrumbs: 'Хлебные крошки',
    siteNav: 'Разделы сайта',
    footerNav: 'Навигация',
    footerNote:
      'Қазақ тілі — тренажёр казахского языка: слова, уроки, грамматика, тесты и игры. Прогресс хранится в браузере.',
    switchLabel: 'English',
    levelHeading: (level) => `Уровень ${level}`,
    grammarH1: 'Грамматика казахского языка',
    grammarListTitle: (n) =>
      `Грамматика казахского языка: ${n} ${pluralRu(n, 'раздел', 'раздела', 'разделов')} (A1–C1) | ${SITE_NAME}`,
    grammarListDescription: (n) =>
      `Справочник по грамматике казахского языка: ${n} ${pluralRu(n, 'раздел', 'раздела', 'разделов')} с примерами и таблицами — падежи, времена, притяжательность, синтаксис и другие темы по уровням A1–C1.`,
    grammarListLead: (n) =>
      `Справочник по грамматике курса: ${n} ${pluralRu(n, 'раздел', 'раздела', 'разделов')} с примерами и таблицами, сгруппированные по уровням A1–C1. У каждого раздела есть краткое описание и ссылка на интерактивную версию.`,
    grammarOpenApp: 'Открыть интерактивную грамматику',
    grammarDetailSuffix: 'грамматика',
    grammarDescriptionTail: (title, level) =>
      `Грамматика казахского языка, уровень ${String(level).toUpperCase()}: «${title}».`,
    grammarResourceType: 'Справочная статья',
    openGrammar: 'Открыть раздел в тренажёре',
    topicsTitle: 'Темы курса с этим разделом',
    noTopics: 'Отдельный раздел, не привязанный к теме курса',
    toLesson: (cat) => `Урок: ${cat}`,
    prevSection: 'Предыдущий раздел',
    nextSection: 'Следующий раздел',
    pagerGrammar: 'Соседние разделы',
    cheatsH1: 'Шпаргалки по казахскому языку',
    cheatsListTitle: (n) =>
      `Шпаргалки по казахскому языку: ${n} ${pluralRu(n, 'памятка', 'памятки', 'памяток')} (A1–C1) | ${SITE_NAME}`,
    cheatsListDescription: (n) =>
      `Шпаргалки по казахскому языку: ${n} ${pluralRu(n, 'короткая памятка', 'короткие памятки', 'коротких памяток')} с таблицами, примерами и переводом — алфавит, падежи, времена, фразы и другие темы по уровням A1–C1.`,
    cheatsListLead: (n) =>
      `Короткие памятки по казахскому языку: ${n} ${pluralRu(n, 'шпаргалка', 'шпаргалки', 'шпаргалок')} с таблицами, списками и переводом, сгруппированные по уровням A1–C1.`,
    cheatsOpenApp: 'Открыть интерактивные шпаргалки',
    cheatDetailSuffix: 'шпаргалка',
    cheatDescriptionTail: (level) => `Шпаргалка по казахскому языку, уровень ${String(level).toUpperCase()}.`,
    cheatResourceType: 'Шпаргалка',
    openCheat: 'Открыть шпаргалку в тренажёре',
    prevCheat: 'Предыдущая шпаргалка',
    nextCheat: 'Следующая шпаргалка',
    pagerCheats: 'Соседние шпаргалки',
    tableRegion: 'Таблица: {cols}',
    course: 'Курс',
    topics: 'Темы',
    courseH1: 'Курс казахского языка с нуля',
    courseTitle: (s) =>
      `Курс казахского языка с нуля: ${s.topics} ${pluralRu(s.topics, 'тема', 'темы', 'тем')} — ${SITE_NAME}`,
    courseDescription: (s) =>
      `Бесплатный онлайн-курс казахского языка с нуля: ${s.topics} ${pluralRu(s.topics, 'тема', 'темы', 'тем')}, ${s.words} слов с примерами, грамматика, шпаргалки и тест уровня. Прогресс хранится в браузере.`,
    courseLead: (s) =>
      `Интерактивный курс-тренажёр казахского языка в браузере: ${s.topics} ${pluralRu(s.topics, 'тема', 'темы', 'тем')} по уровням ${s.levelsText}, ${s.lessons} уроков и ${s.words} слов с примерами и переводом. Без регистрации: прогресс хранится в вашем браузере.`,
    courseBadgeFree: 'Бесплатно',
    courseBadgeLevels: (s) => `Уровни ${s.levelsText}`,
    courseCtaStart: 'Начать первый урок',
    courseCtaTest: 'Пройти тест уровня',
    courseCtaNote: 'Первый урок открывается сразу, регистрация не нужна.',
    courseWhatH2: 'Что это',
    courseWhatText:
      'Қазақ тілі — бесплатный веб-тренажёр казахского языка для русскоязычных и англоязычных учеников. Вместо одного длинного учебника — короткие уроки по 25 слов: слово, перевод и пример сразу, а затем задания разных типов на закрепление. Интерфейс переключается между русским и английским, заниматься можно с компьютера или телефона.',
    courseInsideH2: 'Что внутри',
    courseInsideItems: (s) => [
      `${s.topics} ${pluralRu(s.topics, 'тема', 'темы', 'тем')} курса на уровнях ${s.levelsText}: от знакомства и семьи до политики и литературы.`,
      `${s.lessons} уроков — по ${s.lessonsPerTopic} ${pluralRu(s.lessonsPerTopic, 'урок', 'урока', 'уроков')} в каждой теме, по ${s.wordsPerLesson} слов в уроке.`,
      `${s.words} слов с переводом на русский и английский, примером и переводом примера.`,
      `${s.grammar} ${pluralRu(s.grammar, 'раздел', 'раздела', 'разделов')} грамматики с таблицами и примерами — от сингармонизма до синтаксиса и фразеологии.`,
      `${s.cheats} ${pluralRu(s.cheats, 'шпаргалка', 'шпаргалки', 'шпаргалок')} по уровням: таблицы, списки и тренажёр «вставь пропуск».`,
      'Тест уровня: 20 вопросов, порог 70 %, вопросы по грамматике и словам уровня.',
      '7 игр для повторения слов, словарь с поиском и фильтрами, экспорт слов в CSV и Anki.',
      'Интервальное повторение, серия дней, цель дня и статистика прогресса — всё хранится в браузере.',
    ],
    courseAudienceH2: 'Кому подойдёт',
    courseAudienceItems: [
      'Тем, кто начинает с нуля: первый урок — знакомство и самые нужные слова, без предварительной подготовки.',
      'Тем, кто хочет системно повторить слова и грамматику: темы и разделы собраны по уровням от A1 до C1.',
      'Тем, кто хочет проверить себя: тест уровня из 20 вопросов показывает, с какой ступени начинать.',
      'Русскоязычным и англоязычным ученикам: интерфейс, переводы и примеры есть на обоих языках.',
    ],
    courseLessonH2: 'Как устроен урок',
    courseLessonIntro: (s) =>
      `В каждом уроке ${s.wordsPerLesson} слов и 59–68 коротких заданий. Сначала — вступление с планом, словами и теорией, затем шесть этапов:`,
    courseLessonSteps: [
      'Карточки: слово, перевод и пример.',
      'Слова в контексте: пропуск в предложении, перевод предложения, восприятие на слух (голоса браузера) и пары.',
      'Сборка предложения из блоков.',
      'Сборка слова из морфем.',
      'Вопросы по грамматике темы.',
      'Проверка: выбор ответа и ввод слова.',
    ],
    courseLessonOutro:
      'В конце урока — точность по этапам и список слов для повторения. Ошибки разбираются: что не так, как правильно и какой раздел грамматики открыть.',
    courseTimeH2: 'Сколько времени занимает',
    courseTimeText:
      'Темп вы выбираете сами: урок можно пройти за один заход или возвращаться к нему несколько раз — незаконченное занятие сохраняется черновиком в браузере на 7 дней. В тесте уровня 20 вопросов. Ограничений по времени и регистрации нет.',
    courseStartH2: 'С чего начать',
    courseStartSteps: (s, first) => [
      {
        title: 'Пройдите первый урок',
        text: `Урок 1 темы «${first}»: ${s.wordsPerLesson} первых слов с примерами и заданиями.`,
      },
      {
        title: 'Определите уровень',
        text: 'Тест уровня A1: 20 вопросов, порог 70 %. Если он покажется простым, попробуйте следующий уровень.',
      },
      {
        title: 'Выберите тему',
        text: `В списке тем — все ${s.topics} ${pluralRu(s.topics, 'тема', 'темы', 'тем')} с уровнем и словами, а в грамматике и шпаргалках — правила и таблицы.`,
      },
    ],
    courseLinkTopics: 'Все темы',
    courseMapH2: 'Что посмотреть ещё',
    courseMapTopics: (s) => `Все темы курса (${s.topics})`,
    courseMapGrammar: (s) => `Грамматика (${s.grammar})`,
    courseMapCheats: (s) => `Шпаргалки (${s.cheats})`,
    courseFaqH2: 'Частые вопросы',
    courseFaq: (s, first) => [
      {
        q: 'Нужна ли регистрация?',
        a: 'Нет. Тренажёр работает без аккаунта: прогресс хранится в localStorage вашего браузера. Чтобы перенести его на другое устройство, откройте «Прогресс» → «Скачать прогресс», а на другом устройстве — «Загрузить прогресс».',
      },
      {
        q: 'Курс платный?',
        a: 'Нет, курс бесплатный: уроки, слова, грамматика, шпаргалки, игры и тесты доступны без оплаты и подписок.',
      },
      {
        q: 'Нужно ли что-то устанавливать?',
        a: 'Нет. Сайт работает в обычном браузере на компьютере, планшете и телефоне. Его можно добавить на главный экран как приложение — сайт поддерживает установку.',
      },
      {
        q: 'С какого уровня начать?',
        a: `С нуля: откройте первый урок темы «${first}» или сначала пройдите тест уровня A1 (20 вопросов, порог 70 %), чтобы выбрать подходящую ступень из пяти: A1, A2, B1, B2, C1.`,
      },
      {
        q: 'Сколько слов в курсе?',
        a: `${s.words} слов: ${s.topics} тем × ${s.lessonsPerTopic} урока × ${s.wordsPerLesson} слов. У каждого слова есть перевод на русский и английский, пример и перевод примера.`,
      },
      {
        q: 'Как устроен урок?',
        a: `${s.wordsPerLesson} слов и 59–68 заданий: вступление с планом и теорией, карточки, слова в контексте, сборка предложения, сборка слова из морфем, вопросы по грамматике и проверка. В конце — точность по этапам и список слов для повторения.`,
      },
      {
        q: 'Это подготовка к официальному экзамену КАЗТЕСТ?',
        a: 'Нет, это тренажёр, а не официальная подготовка к экзамену. Темы и грамматика соотносятся со шкалой уровней A1–C1 (КАЗТЕСТ и CEFR), но привязка уровней — методическое решение проекта. Тест уровня — внутренний инструмент с порогом 70 %.',
      },
    ],
    topicsH1: 'Темы курса казахского языка',
    topicsListTitle: (n) =>
      `Темы курса казахского языка: ${n} ${pluralRu(n, 'тема', 'темы', 'тем')} — ${SITE_NAME}`,
    topicsDescription: (n, words) =>
      `Темы курса казахского языка по уровням A1–C1: ${n} ${pluralRu(n, 'тема', 'темы', 'тем')}, ${words} слов с переводом и примерами. Выберите тему и переходите к урокам в тренажёре.`,
    topicsLead: (n, words, perTopic, perLesson) =>
      `Курс состоит из ${n} тем на уровнях A1–C1 — ${words} слов с примерами и переводом. В каждой теме ${perTopic} урока по ${perLesson} слов, грамматика и шпаргалки уровня.`,
    topicsOpenApp: 'Открыть словарь в тренажёре',
    topicItemMeta: (words, lessons) =>
      `${words} ${pluralRu(words, 'слово', 'слова', 'слов')} · ${lessons} ${pluralRu(lessons, 'урок', 'урока', 'уроков')}`,
    topicItemGrammar: (names) => `Грамматика: ${names}`,
    topicBadge: 'Тема курса',
    topicH1: (name) => `Казахские слова по теме „${name}“`,
    topicTitle: (name) => `Казахские слова: ${name} — ${SITE_NAME}`,
    topicDescription: (name, level, n, lessons) =>
      `Тема „${name}“ (уровень ${level}): ${n} казахских слов с переводом и примерами. ${lessons} ${pluralRu(lessons, 'урок', 'урока', 'уроков')}, грамматика и шпаргалки уровня.`,
    topicLead: (n, lessons, level) =>
      `${n} слов с переводом и примерами · ${lessons} ${pluralRu(lessons, 'урок', 'урока', 'уроков')} · уровень ${level}`,
    topicOgWords: (n) => `${n} ${pluralRu(n, 'слово', 'слова', 'слов')}`,
    topicOgImageAlt: (name, n) => `Тема «${name}»: ${n} казахских слов с переводом и примерами`,
    topicListH2: 'Слова темы с переводом и примерами',
    topicColWord: 'Слово',
    topicColTranslation: 'Перевод',
    topicColExample: 'Пример с переводом',
    topicOpenLesson: (n) => `Открыть урок ${n} в тренажёре`,
    topicLessonsH2: 'Уроки темы',
    topicLessonLabel: (n) => `Урок ${n}`,
    topicGrammarH2: 'Грамматика темы',
    topicCheatsH2: (level) => `Шпаргалки уровня ${level}`,
    topicTopicDict: 'Слова темы в словаре тренажёра',
    topicAllTopics: 'Все темы',
    topicAboutCourse: 'О курсе',
    topicPrev: 'Предыдущая тема',
    topicNext: 'Следующая тема',
    pagerTopics: 'Соседние темы',
    wordsHub: 'Все слова',
    wordsHubH1: 'Все слова',
    wordsHubTitle: (n) =>
      `Казахский словарь: все ${n} ${pluralRu(n, 'слово', 'слова', 'слов')} с переводом — ${SITE_NAME}`,
    wordsHubDescription: (n) =>
      `Все ${n} ${pluralRu(n, 'слово', 'слова', 'слов')} курса казахского языка с переводом на русский: алфавитный указатель от А до Я со ссылками на словарные статьи.`,
    wordsHubLead: (n) =>
      `Алфавитный указатель всех ${n} ${pluralRu(n, 'слово', 'слова', 'слов')} курса: казахское слово, перевод на русский и ссылка на словарную статью с примером. Выберите букву, чтобы перейти к нужным словам, или откройте словарь в тренажёре.`,
    wordsHubAlphaNav: 'Навигация по буквам',
    wordsHubOpenDict: 'Открыть словарь в тренажёре',
    wordBadge: 'Слово',
    wordDescription: (kk, tr, ex, exTr) => `${kk} — «${tr}». Пример: ${ex} — ${exTr}`,
    wordDescriptionTail: (topic, lesson, total) => `Тема «${topic}», урок ${lesson} из ${total}.`,
    wordInTopic: (name) => `Слово из темы „${name}“`,
    wordTranslationsH2: 'Переводы',
    wordLangRu: 'Русский',
    wordLangEn: 'English',
    wordExampleH2: 'Пример',
    wordTopicH2: 'Тема и урок',
    wordLevel: (level) => `Уровень ${level}`,
    wordLessonInfo: (n, total) => `Урок ${n} из ${total}`,
    wordDictCta: 'Открыть в словаре тренажёра',
    wordTopicLink: (name) => `Все слова темы „${name}“`,
    wordPrev: 'Предыдущее слово',
    wordNext: 'Следующее слово',
    pagerWords: 'Соседние слова',
    ogImageAlt: 'Қазақ тілі — тренажёр казахского языка: 2700 слов, уроки, грамматика, тесты, игры',
    locale: 'ru_RU',
    localeAlt: 'en_US',
  },
  en: {
    home: 'Home',
    grammar: 'Grammar',
    cheats: 'Cheat sheets',
    levels: 'Levels',
    trainer: 'Trainer',
    breadcrumbs: 'Breadcrumbs',
    siteNav: 'Site sections',
    footerNav: 'Navigation',
    footerNote:
      'Қазақ тілі is a Kazakh language trainer: words, lessons, grammar, tests and games. Your progress is stored in the browser.',
    switchLabel: 'Русский',
    levelHeading: (level) => `Level ${level}`,
    grammarH1: 'Kazakh grammar',
    grammarListTitle: (n) => `Kazakh grammar: ${n} ${pluralEn(n, 'section')} by levels A1–C1 | ${SITE_NAME}`,
    grammarListDescription: (n) =>
      `Kazakh grammar reference: ${n} ${pluralEn(n, 'section')} with examples and tables — cases, tenses, possessives, syntax and more, grouped by CEFR levels A1–C1.`,
    grammarListLead: (n) =>
      `Course grammar reference: ${n} ${pluralEn(n, 'section')} with examples and tables, grouped by levels A1–C1. Each section has a short summary and a link to the interactive version.`,
    grammarOpenApp: 'Open interactive grammar',
    grammarDetailSuffix: 'grammar',
    grammarDescriptionTail: (title, level) =>
      `Kazakh grammar, level ${String(level).toUpperCase()}: “${title}”.`,
    grammarResourceType: 'Grammar reference',
    openGrammar: 'Open this section in the trainer',
    topicsTitle: 'Course topics using this section',
    noTopics: 'Standalone section, not tied to a course topic',
    toLesson: (cat) => `Lesson: ${cat}`,
    prevSection: 'Previous section',
    nextSection: 'Next section',
    pagerGrammar: 'Neighbouring sections',
    cheatsH1: 'Kazakh cheat sheets',
    cheatsListTitle: (n) => `Kazakh cheat sheets: ${n} ${pluralEn(n, 'sheet')} by levels A1–C1 | ${SITE_NAME}`,
    cheatsListDescription: (n) =>
      `Kazakh cheat sheets: ${n} short reference pages with tables, examples and translations — alphabet, cases, tenses, phrases and more, by levels A1–C1.`,
    cheatsListLead: (n) =>
      `Short Kazakh reference sheets: ${n} ${pluralEn(n, 'cheat sheet')} with tables, lists and translations, grouped by levels A1–C1.`,
    cheatsOpenApp: 'Open interactive cheat sheets',
    cheatDetailSuffix: 'cheat sheet',
    cheatDescriptionTail: (level) => `Kazakh cheat sheet, level ${String(level).toUpperCase()}.`,
    cheatResourceType: 'Cheat sheet',
    openCheat: 'Open this cheat sheet in the trainer',
    prevCheat: 'Previous cheat sheet',
    nextCheat: 'Next cheat sheet',
    pagerCheats: 'Neighbouring cheat sheets',
    tableRegion: 'Table: {cols}',
    course: 'Course',
    topics: 'Topics',
    courseH1: 'Kazakh course from scratch',
    courseTitle: (s) => `Kazakh course from scratch: ${s.topics} topics — ${SITE_NAME}`,
    courseDescription: (s) =>
      `Free online Kazakh course from scratch: ${s.topics} topics, ${s.words} words with examples, grammar, cheat sheets, a level test and games. Progress stays in your browser.`,
    courseLead: (s) =>
      `An interactive Kazakh trainer in your browser: ${s.topics} topics across levels ${s.levelsText}, ${s.lessons} lessons and ${s.words} words with examples and translations. No sign-up: your progress stays in your browser.`,
    courseBadgeFree: 'Free',
    courseBadgeLevels: (s) => `Levels ${s.levelsText}`,
    courseCtaStart: 'Start the first lesson',
    courseCtaTest: 'Take the level test',
    courseCtaNote: 'The first lesson opens right away — no sign-up needed.',
    courseWhatH2: 'What it is',
    courseWhatText:
      'Қазақ тілі is a free web trainer for Kazakh for Russian- and English-speaking learners. Instead of one long textbook you get short lessons of 25 words: you see a word, its translation and an example right away, then practise with different task types. The interface switches between Russian and English, and it works on a computer or a phone.',
    courseInsideH2: 'What is inside',
    courseInsideItems: (s) => [
      `${s.topics} course topics across levels ${s.levelsText}: from introductions and family to politics and literature.`,
      `${s.lessons} lessons — ${s.lessonsPerTopic} lessons per topic, ${s.wordsPerLesson} words per lesson.`,
      `${s.words} words with Russian and English translations, an example and the example translation.`,
      `${s.grammar} grammar sections with tables and examples — from vowel harmony to syntax and phraseology.`,
      `${s.cheats} cheat sheets by level: tables, lists and a fill-in-the-gap drill.`,
      'Level test: 20 questions, 70 % pass mark, questions on the grammar and words of the level.',
      '7 games for word practice, a dictionary with search and filters, CSV and Anki export.',
      'Spaced repetition, day streaks, a daily goal and progress statistics — all stored in the browser.',
    ],
    courseAudienceH2: 'Who it is for',
    courseAudienceItems: [
      'Complete beginners: the first lesson is introductions and the most useful words, with no prior knowledge needed.',
      'Learners who want to review words and grammar systematically: topics and sections are grouped by levels A1 to C1.',
      'Anyone who wants to check their level: a 20-question level test shows where to start.',
      'Russian- and English-speaking learners: the interface, translations and examples are available in both languages.',
    ],
    courseLessonH2: 'How a lesson works',
    courseLessonIntro: (s) =>
      `Each lesson has ${s.wordsPerLesson} words and 59–68 short tasks. It starts with an introduction: the plan, the words and the theory. Then come six stages:`,
    courseLessonSteps: [
      'Flashcards: word, translation and example.',
      'Words in context: fill the gap, translate the sentence, listening (browser voices) and matching.',
      'Building a sentence from blocks.',
      'Building a word from morphemes.',
      'Grammar questions on the topic.',
      'Check: multiple choice and typing the word.',
    ],
    courseLessonOutro:
      'At the end you see accuracy by stage and a list of words to review. Mistakes are explained: what went wrong, what is correct and which grammar section to open.',
    courseTimeH2: 'How long it takes',
    courseTimeText:
      'You set the pace: a lesson can be completed in one sitting or revisited several times — an unfinished session is kept as a draft in your browser for 7 days. The level test has 20 questions. There are no time limits and no sign-up.',
    courseStartH2: 'Where to start',
    courseStartSteps: (s, first) => [
      {
        title: 'Take the first lesson',
        text: `Lesson 1 of “${first}”: ${s.wordsPerLesson} first words with examples and tasks.`,
      },
      {
        title: 'Check your level',
        text: 'Level test A1: 20 questions, 70 % pass mark. If it feels easy, try the next level.',
      },
      {
        title: 'Pick a topic',
        text: `The topic list has all ${s.topics} topics with their level and words; grammar and cheat sheets cover the rules and tables.`,
      },
    ],
    courseLinkTopics: 'All topics',
    courseMapH2: 'What else to browse',
    courseMapTopics: (s) => `All course topics (${s.topics})`,
    courseMapGrammar: (s) => `Grammar (${s.grammar})`,
    courseMapCheats: (s) => `Cheat sheets (${s.cheats})`,
    courseFaqH2: 'Frequently asked questions',
    courseFaq: (s, first) => [
      {
        q: 'Do I need to sign up?',
        a: 'No. The trainer works without an account: your progress is stored in your browser’s localStorage. To move it to another device, open Progress → Download progress, and on the other device use Upload progress.',
      },
      {
        q: 'Is the course paid?',
        a: 'No, the course is free: lessons, words, grammar, cheat sheets, games and tests are available without payment or subscriptions.',
      },
      {
        q: 'Do I need to install anything?',
        a: 'No. The site runs in any modern browser on a computer, tablet or phone. You can add it to your home screen as an app — the site supports installation.',
      },
      {
        q: 'Which level should I start from?',
        a: `From scratch: open the first lesson of “${first}” or take level test A1 first (20 questions, 70 % pass mark) to choose the right step out of five: A1, A2, B1, B2, C1.`,
      },
      {
        q: 'How many words are in the course?',
        a: `${s.words} words: ${s.topics} topics × ${s.lessonsPerTopic} lessons × ${s.wordsPerLesson} words. Every word has Russian and English translations, an example and the example translation.`,
      },
      {
        q: 'How is a lesson structured?',
        a: `${s.wordsPerLesson} words and 59–68 tasks: an introduction with the plan and theory, flashcards, words in context, sentence building, word building from morphemes, grammar questions and a check. At the end you get accuracy by stage and a list of words to review.`,
      },
      {
        q: 'Does the course prepare me for the official KAZTEST exam?',
        a: 'No — this is a trainer, not official exam preparation. Topics and grammar follow the A1–C1 scale (KAZTEST and CEFR), but the level mapping is a methodological decision of the project. The level test is an internal tool with a 70 % pass mark.',
      },
    ],
    topicsH1: 'Kazakh course topics',
    topicsListTitle: (n) => `Kazakh course topics: ${n} topics — ${SITE_NAME}`,
    topicsDescription: (n, words) =>
      `All ${n} topics of the Kazakh course by levels A1–C1: ${words} words with translations and examples. Pick a topic to open its lessons in the trainer.`,
    topicsLead: (n, words, perTopic, perLesson) =>
      `The course has ${n} topics across levels A1–C1 — ${words} words with examples and translations. Each topic has ${perTopic} lessons of ${perLesson} words, plus grammar and cheat sheets for its level.`,
    topicsOpenApp: 'Open the trainer’s dictionary',
    topicItemMeta: (words, lessons) => `${words} words · ${lessons} lessons`,
    topicItemGrammar: (names) => `Grammar: ${names}`,
    topicBadge: 'Course topic',
    topicH1: (name) => `Kazakh words: ${name}`,
    topicTitle: (name) => `Kazakh words: ${name} — ${SITE_NAME}`,
    topicDescription: (name, level, n, lessons) =>
      `Topic “${name}” (level ${level}): ${n} Kazakh words with English translations and examples. ${lessons} lessons, grammar and cheat sheets.`,
    topicLead: (n, lessons, level) => `${n} words with translations and examples · ${lessons} lessons · level ${level}`,
    topicOgWords: (n) => `${n} ${pluralEn(n, 'word')}`,
    topicOgImageAlt: (name, n) => `Topic “${name}”: ${n} Kazakh words with translations and examples`,
    topicListH2: 'Words of the topic with translations and examples',
    topicColWord: 'Word',
    topicColTranslation: 'Translation',
    topicColExample: 'Example with translation',
    topicOpenLesson: (n) => `Open lesson ${n} in the trainer`,
    topicLessonsH2: 'Lessons of the topic',
    topicLessonLabel: (n) => `Lesson ${n}`,
    topicGrammarH2: 'Grammar for the topic',
    topicCheatsH2: (level) => `Cheat sheets for level ${level}`,
    topicTopicDict: 'Topic words in the trainer’s dictionary',
    topicAllTopics: 'All topics',
    topicAboutCourse: 'About the course',
    topicPrev: 'Previous topic',
    topicNext: 'Next topic',
    pagerTopics: 'Neighbouring topics',
    wordsHub: 'All words',
    wordsHubH1: 'All words',
    wordsHubTitle: (n) => `Kazakh dictionary: all ${n} words — ${SITE_NAME}`,
    wordsHubDescription: (n) =>
      `All ${n} Kazakh course words with English translations: an A–Z dictionary index with links to every word page, its example and topic.`,
    wordsHubLead: (n) =>
      `An A–Z index of all ${n} words in the course: the Kazakh word, its English translation and a link to the word page with an example. Pick a letter to jump to a section, or open the dictionary in the trainer.`,
    wordsHubAlphaNav: 'Jump to letter',
    wordsHubOpenDict: 'Open the dictionary in the trainer',
    wordBadge: 'Word',
    wordDescription: (kk, tr, ex, exTr) => `${kk} — “${tr}”. Example: ${ex} — ${exTr}`,
    wordDescriptionTail: (topic, lesson, total) => `Topic “${topic}”, lesson ${lesson} of ${total}.`,
    wordInTopic: (name) => `A word from the topic “${name}”`,
    wordTranslationsH2: 'Translations',
    wordLangRu: 'Russian',
    wordLangEn: 'English',
    wordExampleH2: 'Example',
    wordTopicH2: 'Topic and lesson',
    wordLevel: (level) => `Level ${level}`,
    wordLessonInfo: (n, total) => `Lesson ${n} of ${total}`,
    wordDictCta: 'Open in the trainer’s dictionary',
    wordTopicLink: (name) => `All words of the topic “${name}”`,
    wordPrev: 'Previous word',
    wordNext: 'Next word',
    pagerWords: 'Neighbouring words',
    ogImageAlt: 'Қазақ тілі — Kazakh language trainer: 2,700 words, lessons, grammar, tests and games',
    locale: 'en_US',
    localeAlt: 'ru_RU',
  },
}

// --- Данные ---

/** Сводка по данным курса для текстов лендинга и списков: все числа берутся из data/. */
export function siteStats(data) {
  const categories = data.course.categories
  const lessonsPerTopic = data.course.lessonsPerCategory
  const wordsPerLesson = data.course.lessonSize
  const presentLevels = LEVELS.filter((level) => categories.some((category) => category.level === level))
  const levelsText =
    presentLevels.length > 1
      ? `${presentLevels[0].toUpperCase()}–${presentLevels[presentLevels.length - 1].toUpperCase()}`
      : (presentLevels[0] ?? '').toUpperCase()
  return {
    topics: categories.length,
    lessonsPerTopic,
    lessons: categories.length * lessonsPerTopic,
    wordsPerLesson,
    words: categories.reduce((sum, category) => sum + (data.words[category.id]?.length ?? 0), 0),
    grammar: data.grammar.length,
    cheats: data.cheatIndex.length,
    levels: presentLevels,
    levelsText,
  }
}

// --- OG-превью страниц тем ---

/** Каталог картинок тем относительно dist/: не assets/, иначе PNG попали бы в precache service worker. */
export const OG_TOPICS_DIR = 'og/topics'
export const OG_TOPIC_WIDTH = 1200
export const OG_TOPIC_HEIGHT = 630
export const OG_TOPIC_MARGIN = 80
/** Безопасное поле по горизонтали (слева и справа): совпадает с полем раскладки заголовка и плашек. */
export const OG_TOPIC_SAFE_X = OG_TOPIC_MARGIN
/**
 * Средняя ширина глифа относительно кегля с запасом: у DejaVu Sans Bold (WSL/Ubuntu) фактическая
 * средняя ширина кириллицы и латиницы ~0.66–0.68 em, у Liberation Sans ~0.55 em. Коэффициент 0.75
 * оставляет запас и для более широких шрифтов; реальный растр дополнительно проверяется после рендера.
 */
export const OG_TOPIC_TEXT_RATIO = 0.75
/** Защитное поле по краям холста: там не должно быть ни текста, ни плашек, только фон. */
export const OG_TOPIC_SAFE_BORDER = 24
/** Минимум светлых пикселей вне логотипа: без найденного шрифта resvg молча рисует картинку без текста. */
export const OG_TOPIC_MIN_TEXT_PIXELS = 400
/** Минимум светлых пикселей в полосе заголовка: плашка без заголовка проходит порог «текст найден», но не этот. */
export const OG_TOPIC_MIN_TITLE_PIXELS = 400
const OG_BORDER_DIFF_THRESHOLD = 24
const OG_LOGO_BOX = { left: 64, top: 64, right: 200, bottom: 200 }
const OG_TITLE_BASE_SIZE = 84
const OG_TITLE_COMFORT_SIZE = 32
const OG_SUBTITLE_SIZE = 44
const OG_SUBTITLE_MIN_SIZE = 24
const OG_FONT_FAMILY = 'Onest, Segoe UI, DejaVu Sans, sans-serif'
const OG_CHIP_FONT_SIZE = 26

/** Адрес картинки темы на сайте: /og/topics/<id>.png (ru) или /og/topics/<id>-en.png (en). */
export function topicOgImagePath(lang, id) {
  return '/' + OG_TOPICS_DIR + '/' + id + (lang === 'en' ? '-en' : '') + '.png'
}

export function topicOgImageUrl(lang, id) {
  return SITE_ORIGIN + topicOgImagePath(lang, id)
}

/** Оценка ширины строки шрифтом Onest/Segoe UI/DejaVu Sans; намеренно с запасом. */
export function estimateOgTextWidth(text, fontSize) {
  return String(text).length * fontSize * OG_TOPIC_TEXT_RATIO
}

/**
 * Заголовок темы в одну-две строки: балансируем строки по словам; если в строке осталось
 * слишком длинное слово без пробелов — делим текст по символам, чтобы кегль не ужимался до 14 px.
 */
export function wrapOgTitle(name) {
  const text = String(name).replace(/\s+/g, ' ').trim()
  if (!text) return ['']
  const maxWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
  if (estimateOgTextWidth(text, OG_TITLE_BASE_SIZE) <= maxWidth) return [text]
  const words = text.split(' ')
  let bestLines = null
  let bestLongest = Infinity
  for (let i = 1; i < words.length; i++) {
    const first = words.slice(0, i).join(' ')
    const second = words.slice(i).join(' ')
    const longest = Math.max(first.length, second.length)
    if (longest < bestLongest) {
      bestLines = [first, second]
      bestLongest = longest
    }
  }
  const comfortableChars = Math.floor(maxWidth / (OG_TITLE_COMFORT_SIZE * OG_TOPIC_TEXT_RATIO))
  const hasOverlongWord =
    !bestLines || bestLines.some((line) => !line.includes(' ') && line.length > comfortableChars)
  if (!hasOverlongWord) return bestLines
  let charLines = null
  let charScore = bestLines ? bestLongest : Infinity
  for (let p = 1; p < text.length; p++) {
    const first = text.slice(0, p).trim()
    const second = text.slice(p).trim()
    if (!first || !second) continue
    const atSpace = text[p] === ' ' || text[p - 1] === ' '
    const longest = Math.max(first.length, second.length)
    const score = longest * (atSpace ? 1 : 1.05)
    if (score < charScore) {
      charLines = [first, second]
      charScore = score
    }
  }
  if (charLines) return charLines
  if (bestLines) return bestLines
  const half = Math.ceil(text.length / 2)
  return [text.slice(0, half), text.slice(half)]
}

/** Кегль заголовка: базовый 84, если строки помещаются, иначе уменьшается под самую длинную строку. */
export function ogTitleFontSize(lines) {
  const longest = Math.max(...lines.map((line) => line.length), 1)
  const maxWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
  const fitted = Math.floor(maxWidth / (longest * OG_TOPIC_TEXT_RATIO))
  return Math.max(1, Math.min(OG_TITLE_BASE_SIZE, fitted))
}

/**
 * Геометрия заголовка по константам раскладки buildTopicOgSvg: строки, кегль, базовые линии
 * и полоса заголовка (от верха первой строки до низа последней, без плашки и подзаголовка).
 */
export function ogTitleLayout(name) {
  const lines = wrapOgTitle(name)
  const size = ogTitleFontSize(lines)
  const twoLines = lines.length > 1
  const titleY = twoLines ? [274, 274 + Math.round(size * 1.08)] : [326]
  const barY = twoLines ? titleY[1] + 34 : 360
  const kkY = twoLines ? barY + 84 : 442
  const titleBand = {
    left: OG_TOPIC_MARGIN,
    top: titleY[0] - size,
    right: OG_TOPIC_WIDTH - OG_TOPIC_MARGIN,
    bottom: Math.round(titleY[titleY.length - 1] + size * 0.35),
  }
  return { lines, size, titleY, barY, kkY, titleBand }
}

/** Казахское название темы: 44 px, при длине больше строки — уменьшение до 24 px, дальше многоточие. */
export function fitOgSubtitle(text) {
  const value = String(text ?? '').trim()
  if (!value) return { text: '', size: 0 }
  const maxWidth = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
  const fitted = Math.floor(maxWidth / (value.length * OG_TOPIC_TEXT_RATIO))
  if (fitted >= OG_SUBTITLE_SIZE) return { text: value, size: OG_SUBTITLE_SIZE }
  if (fitted >= OG_SUBTITLE_MIN_SIZE) return { text: value, size: fitted }
  const maxChars = Math.max(1, Math.floor(maxWidth / (OG_SUBTITLE_MIN_SIZE * OG_TOPIC_TEXT_RATIO)))
  const cut = value.length > maxChars ? value.slice(0, maxChars - 1).trimEnd() + '…' : value
  return { text: cut, size: OG_SUBTITLE_MIN_SIZE }
}

/** Текст плашки в правом верхнем углу: «уровень · N слов» на языке картинки. */
export function topicOgBadgeText(lang, level, wordCount) {
  const t = TEXT[lang] ?? TEXT.ru
  const parts = []
  if (level) parts.push(String(level).toUpperCase())
  if (wordCount > 0) parts.push(t.topicOgWords(wordCount))
  return parts.join(' · ')
}

/** Общий og:image:alt для всех страниц, кроме страниц тем. */
export function defaultOgImageAlt(lang) {
  return (TEXT[lang] ?? TEXT.ru).ogImageAlt
}

/** До трёх самых коротких слов темы с переводом, которые устойчиво помещаются в строку чипов. */
export function selectTopicOgExamples(words, lang) {
  const limit = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN * 2
  const gap = 12
  const candidates = []
  for (const [index, word] of (words ?? []).entries()) {
    const kk = String(word?.kk ?? '').trim()
    const tr = String(word?.[lang]?.w ?? '').trim()
    if (!kk || !tr) continue
    const label = kk + ' — ' + tr
    const width = Math.round(estimateOgTextWidth(label, OG_CHIP_FONT_SIZE) + 48)
    candidates.push({ index, kk, tr, width })
  }
  candidates.sort((a, b) => a.width - b.width || a.index - b.index)
  const chosen = []
  let used = 0
  for (const candidate of candidates) {
    if (chosen.length >= 3) break
    const next = used + candidate.width + (chosen.length ? gap : 0)
    if (next > limit) continue
    chosen.push(candidate)
    used = next
  }
  return chosen.sort((a, b) => a.index - b.index).map(({ kk, tr }) => ({ kk, tr }))
}

/** Данные темы для картинки: название на языке страницы, казахское название, уровень, слова и примеры. */
export function topicOgImageModel(data, category, lang) {
  const words = data.words[category.id] ?? []
  return {
    lang,
    name: category.name[lang],
    kk: category.kk ?? '',
    level: String(category.level ?? '').toUpperCase(),
    wordCount: words.length,
    examples: selectTopicOgExamples(words, lang),
  }
}

function ogBackgroundMarkup() {
  return `  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0a6a80"/>
      <stop offset="0.55" stop-color="#0e8fa8"/>
      <stop offset="1" stop-color="#16a7c0"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${OG_TOPIC_WIDTH}" height="${OG_TOPIC_HEIGHT}" fill="url(#bg)"/>
  <circle cx="1060" cy="70" r="300" fill="url(#glow)"/>
  <circle cx="1140" cy="590" r="210" fill="#ffffff" fill-opacity="0.07"/>
  <circle cx="120" cy="700" r="220" fill="#ffffff" fill-opacity="0.05"/>
`
}

/** Эталонный фон превью (без логотипа, плашек и текста): сравнение защитного поля реального растра. */
export function buildOgBackgroundSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_TOPIC_WIDTH}" height="${OG_TOPIC_HEIGHT}" viewBox="0 0 ${OG_TOPIC_WIDTH} ${OG_TOPIC_HEIGHT}">
${ogBackgroundMarkup()}</svg>
`
}

/**
 * SVG-превью темы 1200×630 в фирменном стиле og.svg: тот же фон, логотип и цвета.
 * Название темы на языке страницы — крупно (кегль подбирается под длину строки),
 * казахское название, уровень с числом слов и до трёх примеров слов с переводом.
 */
export function buildTopicOgSvg({ lang, name, kk = '', level = '', wordCount = 0, examples = [] }) {
  const maxX = OG_TOPIC_WIDTH - OG_TOPIC_MARGIN

  const { lines, size: titleSize, titleY, barY, kkY } = ogTitleLayout(name)

  const subtitle = fitOgSubtitle(kk)
  const badgeText = topicOgBadgeText(lang, level, wordCount)
  const badgeFontSize = 28
  const badgeWidth = Math.round(estimateOgTextWidth(badgeText, badgeFontSize) + 56)
  const badgeHeight = 56
  const badgeX = maxX - badgeWidth
  const badgeY = 104
  const badgeHtml = badgeText
    ? `  <g font-family="${OG_FONT_FAMILY}" font-weight="600" font-size="${badgeFontSize}" fill="#ffffff">
    <rect x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="${badgeHeight}" rx="${badgeHeight / 2}" fill="#ffffff" fill-opacity="0.16"/>
    <text x="${Math.round(badgeX + badgeWidth / 2)}" y="${badgeY + 37}" text-anchor="middle">${escapeXml(badgeText)}</text>
  </g>
`
    : ''

  const titleHtml = lines
    .map(
      (line, i) =>
        `  <text x="${OG_TOPIC_MARGIN}" y="${titleY[i]}" font-family="${OG_FONT_FAMILY}" font-weight="700" font-size="${titleSize}" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('\n')

  const kkHtml = subtitle.text
    ? `  <text x="${OG_TOPIC_MARGIN}" y="${kkY}" font-family="${OG_FONT_FAMILY}" font-weight="500" font-size="${subtitle.size}" fill="#e4f6fa">${escapeXml(subtitle.text)}</text>\n`
    : ''

  const chipHeight = 54
  const chipY = 524
  const gap = 12
  let chipX = OG_TOPIC_MARGIN
  const chips = []
  for (const example of (examples ?? []).slice(0, 3)) {
    const wordKk = String(example?.kk ?? '').trim()
    const tr = String(example?.tr ?? '').trim()
    if (!wordKk || !tr) continue
    const label = wordKk + ' — ' + tr
    const width = Math.round(estimateOgTextWidth(label, OG_CHIP_FONT_SIZE) + 48)
    if (chipX + width > maxX) continue
    chips.push(
      `    <rect x="${chipX}" y="${chipY}" width="${width}" height="${chipHeight}" rx="${chipHeight / 2}" fill="#ffffff" fill-opacity="0.16"/>
    <text x="${Math.round(chipX + width / 2)}" y="${chipY + 35}" text-anchor="middle">${escapeXml(label)}</text>`,
    )
    chipX += width + gap
  }
  const chipsHtml = chips.length
    ? `  <g font-family="${OG_FONT_FAMILY}" font-weight="600" font-size="${OG_CHIP_FONT_SIZE}" fill="#ffffff">\n${chips.join('\n')}\n  </g>\n`
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_TOPIC_WIDTH}" height="${OG_TOPIC_HEIGHT}" viewBox="0 0 ${OG_TOPIC_WIDTH} ${OG_TOPIC_HEIGHT}">
${ogBackgroundMarkup()}
  <!-- Логотип: тот же знак, что в favicon и общем og.svg -->
  <g transform="translate(80 78) scale(1.7)">
    <rect width="64" height="64" rx="16" fill="#ffffff"/>
    <path d="M20 15h7v15.5L39.5 15H48L34.5 29.5 49 49h-8.8L27 31.2V49h-7z" fill="#0e8fa8"/>
    <path d="M36 8.5c3.6 0 6.5 2.2 7.6 5.4l-3.4 1.2c-.7-2-2.3-3.2-4.2-3.2-2.3 0-4 1.5-4 3.5h-3.5c0-4 3.3-6.9 7.5-6.9z" fill="#f2c94c"/>
  </g>
${badgeHtml}${titleHtml}
  <rect x="84" y="${barY}" width="132" height="10" rx="5" fill="#f2c94c"/>
${kkHtml}${chipsHtml}</svg>
`
}

/** Список 54 картинок тем (27 тем × 2 языка): относительный путь в dist/ и готовый SVG. */
export function topicOgImageFiles(data) {
  const files = []
  for (const category of data.course.categories) {
    for (const lang of LANGS) {
      const model = topicOgImageModel(data, category, lang)
      files.push({
        lang,
        id: category.id,
        file: topicOgImagePath(lang, category.id).replace(/^\//, ''),
        svg: buildTopicOgSvg(model),
        titleBand: ogTitleLayout(model.name).titleBand,
      })
    }
  }
  return files
}

/**
 * Проверяет реальный растр OG-превью темы:
 * - во внешнем защитном поле border только фон (сравнение с эталонным фоном);
 * - светлые пиксели не выходят за безопасное поле по горизонтали safeX (80 px, как OG_TOPIC_MARGIN);
 * - вне логотипа есть светлые пиксели текста — иначе resvg без шрифта молча рисует пустую картинку;
 * - в полосе заголовка titleBand есть светлые пиксели — плашка без заголовка порог «текст найден» проходит.
 */
export function checkTopicOgImagePixels(
  pixels,
  background,
  {
    width = OG_TOPIC_WIDTH,
    height = OG_TOPIC_HEIGHT,
    border = OG_TOPIC_SAFE_BORDER,
    safeX = OG_TOPIC_SAFE_X,
    minTextPixels = OG_TOPIC_MIN_TEXT_PIXELS,
    titleBand = null,
    minTitlePixels = OG_TOPIC_MIN_TITLE_PIXELS,
  } = {},
) {
  const problems = []
  const expectedLength = width * height * 4
  if (width !== OG_TOPIC_WIDTH || height !== OG_TOPIC_HEIGHT) {
    problems.push(`неожиданный размер ${width}×${height}, ожидался ${OG_TOPIC_WIDTH}×${OG_TOPIC_HEIGHT}`)
  }
  if (!pixels || pixels.length !== expectedLength) {
    problems.push(`буфер пикселей ${pixels?.length ?? 0} Б не соответствует размеру ${width}×${height}`)
    return { ok: false, problems, textPixels: 0, borderPixels: 0, worstX: -1, worstY: -1, titlePixels: 0, minLightX: -1, maxLightX: -1 }
  }
  let borderPixels = 0
  let worstX = -1
  let worstY = -1
  if (!background || background.length !== expectedLength) {
    problems.push('не передана эталонная фоновая картинка для проверки защитного поля')
  } else {
    for (let y = 0; y < height; y++) {
      const edgeRow = y < border || y >= height - border
      for (let x = 0; x < width; x++) {
        if (!edgeRow && x >= border && x < width - border) continue
        const i = (y * width + x) * 4
        const diff = Math.max(
          Math.abs(pixels[i] - background[i]),
          Math.abs(pixels[i + 1] - background[i + 1]),
          Math.abs(pixels[i + 2] - background[i + 2]),
          Math.abs(pixels[i + 3] - background[i + 3]),
        )
        if (diff > OG_BORDER_DIFF_THRESHOLD) {
          borderPixels++
          if (x > worstX) {
            worstX = x
            worstY = y
          }
        }
      }
    }
    if (borderPixels > 0) {
      problems.push(`содержимое в защитном поле ${border} px: ${borderPixels} пикселей, крайняя точка x=${worstX}, y=${worstY}`)
    }
  }
  let textPixels = 0
  let titlePixels = 0
  let minLightX = -1
  let maxLightX = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= OG_LOGO_BOX.left && x < OG_LOGO_BOX.right && y >= OG_LOGO_BOX.top && y < OG_LOGO_BOX.bottom) continue
      const i = (y * width + x) * 4
      if (pixels[i] >= 210 && pixels[i + 1] >= 220 && pixels[i + 2] >= 220) {
        textPixels++
        if (minLightX === -1 || x < minLightX) minLightX = x
        if (x > maxLightX) maxLightX = x
        if (titleBand && x >= titleBand.left && x < titleBand.right && y >= titleBand.top && y < titleBand.bottom) {
          titlePixels++
        }
      }
    }
  }
  if (textPixels < minTextPixels) {
    problems.push(`текст не найден: светлых пикселей ${textPixels} < ${minTextPixels} (рендерер не нашёл шрифт?)`)
  }
  const safeRight = width - safeX
  if ((minLightX !== -1 && minLightX < safeX) || maxLightX > safeRight) {
    problems.push(
      `светлые пиксели за безопасным полем ${safeX} px: minLightX=${minLightX}, maxLightX=${maxLightX}, допустимо ${safeX}..${safeRight}`,
    )
  }
  if (!titleBand) {
    problems.push('не задана полоса заголовка для проверки «заголовок нарисован»')
  } else if (titlePixels < minTitlePixels) {
    problems.push(
      `в полосе заголовка светлых пикселей ${titlePixels} < ${minTitlePixels} (заголовок не отрисован?)`,
    )
  }
  return { ok: problems.length === 0, problems, textPixels, borderPixels, worstX, worstY, titlePixels, minLightX, maxLightX }
}

/**
 * Рендерит 54 PNG тем в outDir/og/topics/: тем же шрифтовым конфигом, что общий og-image.png.
 * Каждая картинка проверяется по реальному растру; при нарушении бросает ошибку со списком файлов.
 */
export function renderTopicOgImages({ data, outDir, rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url))) }) {
  const fontDir = path.join(rootDir, 'node_modules', '@fontsource-variable', 'onest', 'files')
  const fontFiles = [
    'onest-cyrillic-wght-normal.woff2',
    'onest-cyrillic-ext-wght-normal.woff2',
    'onest-latin-wght-normal.woff2',
  ]
    .map((name) => path.join(fontDir, name))
    .filter((file) => existsSync(file))
  const render = (svg) =>
    new Resvg(svg, {
      fitTo: { mode: 'width', value: OG_TOPIC_WIDTH },
      font: { fontFiles, loadSystemFonts: true, defaultFontFamily: 'Onest' },
    }).render()
  const backgroundImage = render(buildOgBackgroundSvg())
  const background = backgroundImage.pixels
  const files = topicOgImageFiles(data)
  mkdirSync(path.join(outDir, OG_TOPICS_DIR), { recursive: true })
  const failures = []
  const written = []
  for (const { file, svg, titleBand } of files) {
    const image = render(svg)
    const check = checkTopicOgImagePixels(image.pixels, background, { width: image.width, height: image.height, titleBand })
    if (!check.ok) {
      failures.push(`${file}: ${check.problems.join('; ')}`)
      continue
    }
    writeFileSync(path.join(outDir, file), image.asPng())
    written.push(file)
  }
  if (failures.length) {
    throw new Error(
      `build-seo: OG-превью тем не прошли проверку (${failures.length} из ${files.length}):\n  ${failures.join('\n  ')}`,
    )
  }
  return written
}

export function loadSiteData(dataDir) {
  const course = JSON.parse(readFileSync(path.join(dataDir, 'course.json'), 'utf8'))
  const cheatIndex = JSON.parse(readFileSync(path.join(dataDir, 'cheatsheets', 'index.json'), 'utf8'))

  const grammar = course.grammar.map((ref) => {
    const body = {}
    for (const lang of LANGS) {
      const file = path.join(dataDir, 'grammar', `${ref.id}.${lang}.md`)
      const parsed = parseFrontMatter(readFileSync(file, 'utf8'))
      if (parsed.data.id && parsed.data.id !== ref.id) {
        throw new Error(`build-seo: id в шапке ${file} не совпадает с course.json (${ref.id})`)
      }
      body[lang] = parsed.body.trim()
    }
    return { ...ref, body }
  })

  const cheatsheets = cheatIndex.items.map((item) => {
    const file = path.join(dataDir, 'cheatsheets', `${item.id}.json`)
    const sheet = JSON.parse(readFileSync(file, 'utf8'))
    if (sheet.id !== item.id) {
      throw new Error(`build-seo: id в ${file} не совпадает с index.json (${item.id})`)
    }
    return sheet
  })

  const words = {}
  const wordsPerTopic = course.lessonSize * course.lessonsPerCategory
  for (const category of course.categories) {
    const file = path.join(dataDir, 'words', `${category.id}.json`)
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed.id !== category.id) {
      throw new Error(`build-seo: id в ${file} не совпадает с course.json (${category.id})`)
    }
    const list = parsed.words
    if (!Array.isArray(list) || list.length !== wordsPerTopic) {
      throw new Error(`build-seo: в ${file} ожидалось ${wordsPerTopic} слов, найдено ${Array.isArray(list) ? list.length : 0}`)
    }
    for (const [index, word] of list.entries()) {
      for (const lang of LANGS) {
        const part = word?.[lang]
        const complete =
          typeof word?.kk === 'string' &&
          word.kk.trim() &&
          typeof word.ex === 'string' &&
          word.ex.trim() &&
          typeof part?.w === 'string' &&
          part.w.trim() &&
          typeof part?.ex === 'string' &&
          part.ex.trim()
        if (!complete) throw new Error(`build-seo: неполное слово №${index + 1} (${lang}) в ${file}`)
      }
    }
    words[category.id] = list
  }

  return { course, grammar, cheatIndex: cheatIndex.items, cheatsheets, words }
}

/** Разделы грамматики темы: основной и дополнительные, без повторов (как в приложении). */
export function grammarIdsOf(category) {
  const ids = [category.grammar]
  for (const id of category.grammarExtra ?? []) {
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

// --- Общая оболочка страницы ---

function makeAlternates(ruPath, enPath) {
  return {
    ru: absoluteUrl(ruPath),
    en: absoluteUrl(enPath),
    'x-default': absoluteUrl(ruPath),
  }
}

function breadcrumbLd(crumbs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  }
}

function renderPage({ lang, urlPath, switchPath, title, description, canonical, alternates, ogType, crumbs, jsonLd, main, navNew = false, ogImage = OG_IMAGE, ogImageAlt = defaultOgImageAlt(lang) }) {
  const t = TEXT[lang]
  const prefix = rootPrefix(urlPath)
  const otherLang = lang === 'ru' ? 'en' : 'ru'
  const escapeAttr = (value) => escapeHtml(value)

  const crumbsHtml = `<nav class="breadcrumbs" aria-label="${escapeAttr(t.breadcrumbs)}"><ol>${crumbs
    .map((crumb, i) =>
      i === crumbs.length - 1
        ? `<li aria-current="page">${escapeHtml(crumb.name)}</li>`
        : `<li><a href="${escapeAttr(crumb.href)}">${escapeHtml(crumb.name)}</a></li>`,
    )
    .join('')}</ol></nav>`

  const ldScripts = jsonLd
    .map((item) => `<script type="application/ld+json">${serializeJsonLd(item)}</script>`)
    .join('\n  ')

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeAttr(description)}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f4f7f9" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#12171d" media="(prefers-color-scheme: dark)">
  <link rel="canonical" href="${escapeAttr(canonical)}">
  <link rel="alternate" hreflang="ru" href="${escapeAttr(alternates.ru)}">
  <link rel="alternate" hreflang="en" href="${escapeAttr(alternates.en)}">
  <link rel="alternate" hreflang="x-default" href="${escapeAttr(alternates['x-default'])}">
  <meta property="og:title" content="${escapeAttr(title)}">
  <meta property="og:description" content="${escapeAttr(description)}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:url" content="${escapeAttr(canonical)}">
  <meta property="og:site_name" content="${escapeAttr(SITE_NAME)}">
  <meta property="og:locale" content="${t.locale}">
  <meta property="og:locale:alternate" content="${t.localeAlt}">
  <meta property="og:image" content="${escapeAttr(ogImage)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="${escapeAttr(ogImageAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeAttr(title)}">
  <meta name="twitter:description" content="${escapeAttr(description)}">
  <meta name="twitter:image" content="${escapeAttr(ogImage)}">
  <link rel="icon" type="image/svg+xml" href="${escapeAttr(prefix)}favicon.svg">
  <link rel="apple-touch-icon" href="${escapeAttr(prefix)}apple-touch-icon.png">
  <link rel="stylesheet" href="${escapeAttr(prefix + CSS_FILE)}">
  ${ldScripts}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="${escapeAttr(prefix)}"><span lang="kk">${escapeHtml(SITE_NAME)}</span></a>
      <nav class="site-nav" aria-label="${escapeAttr(t.siteNav)}">
${navNew ? `        <a href="${escapeAttr(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.course)}</a>\n        <a href="${escapeAttr(relativeUrl(urlPath, topicsListPath(lang)))}">${escapeHtml(t.topics)}</a>\n` : ''}        <a href="${escapeAttr(relativeUrl(urlPath, grammarListPath(lang)))}">${escapeHtml(t.grammar)}</a>
        <a href="${escapeAttr(relativeUrl(urlPath, cheatListPath(lang)))}">${escapeHtml(t.cheats)}</a>
        <a href="${escapeAttr(relativeUrl(urlPath, switchPath))}" hreflang="${otherLang}" lang="${otherLang}">${escapeHtml(t.switchLabel)}</a>
      </nav>
    </div>
  </header>
  <main class="wrap">
    ${crumbsHtml}
    ${main}
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <p class="footer-note">${escapeHtml(t.footerNote)}</p>
      <nav class="footer-nav" aria-label="${escapeAttr(t.footerNav)}"><a href="${escapeAttr(prefix)}">${escapeHtml(t.home)}</a><a href="${escapeAttr(appHref(urlPath, '/'))}">${escapeHtml(t.trainer)}</a><a href="${escapeAttr(appHref(urlPath, '/grammar'))}">${escapeHtml(t.grammar)}</a><a href="${escapeAttr(appHref(urlPath, '/cheats'))}">${escapeHtml(t.cheats)}</a><a href="${escapeAttr(appHref(urlPath, '/levels'))}">${escapeHtml(t.levels)}</a><a href="${escapeAttr(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.course)}</a><a href="${escapeAttr(relativeUrl(urlPath, topicsListPath(lang)))}">${escapeHtml(t.topics)}</a><a href="${escapeAttr(relativeUrl(urlPath, wordsHubPath(lang)))}">${escapeHtml(t.wordsHub)}</a></nav>
    </div>
  </footer>
</body>
</html>
`
}

function renderPager({ ariaLabel, prev, next }) {
  if (!prev && !next) return ''
  const link = (item, cls) =>
    `<a class="pager-link ${cls}" href="${escapeHtml(item.href)}"><span class="pager-label">${escapeHtml(item.label)}</span><span class="pager-title">${escapeHtml(item.title)}</span></a>`
  return `<nav class="pager" aria-label="${escapeHtml(ariaLabel)}">${prev ? link(prev, 'prev') : ''}${next ? link(next, 'next') : ''}</nav>`
}

// --- Страницы ---

export function buildGrammarPage(data, ref, lang) {
  const t = TEXT[lang]
  const index = data.grammar.findIndex((g) => g.id === ref.id)
  if (index < 0) throw new Error(`build-seo: раздел ${ref.id} не найден в course.json`)
  const number = index + 1
  const urlPath = grammarPath(lang, ref.id)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(grammarPath('ru', ref.id), grammarPath('en', ref.id))
  const baseDescription = makeDescription(ref.body[lang])
  if (!baseDescription) throw new Error(`build-seo: пустое описание у раздела грамматики ${ref.id} (${lang})`)
  const description = extendDescription(baseDescription, t.grammarDescriptionTail(ref.title[lang], ref.level))
  const title = pageTitleText(grammarTitleSource(ref, lang), t.grammarDetailSuffix)
  const prefix = rootPrefix(urlPath)

  const topics = data.course.categories.filter((category) => grammarIdsOf(category).includes(ref.id))
  const topicsHtml = topics.length
    ? `<ul class="topic-list">${topics
        .map(
          (category) =>
            `<li><a href="${escapeHtml(appHref(urlPath, '/lesson/' + category.id + '/1'))}">${escapeHtml(t.toLesson(category.name[lang]))}</a></li>`,
        )
        .join('')}</ul>`
    : `<p class="muted">${escapeHtml(t.noTopics)}</p>`

  const primaryTopic = topics[0] ?? null
  const actionsHtml = primaryTopic
    ? `<p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/lesson/' + primaryTopic.id + '/1'))}">${escapeHtml(t.topicOpenLesson(1))}</a><a class="button button-secondary" href="${escapeHtml(appHref(urlPath, '/grammar/' + ref.id))}">${escapeHtml(t.openGrammar)}</a></p>`
    : `<p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/grammar/' + ref.id))}">${escapeHtml(t.openGrammar)}</a></p>`

  const prev = index > 0 ? data.grammar[index - 1] : null
  const next = index + 1 < data.grammar.length ? data.grammar[index + 1] : null
  const pagerHtml = renderPager({
    ariaLabel: t.pagerGrammar,
    prev: prev
      ? {
          href: relativeUrl(urlPath, grammarPath(lang, prev.id)),
          label: t.prevSection,
          title: `${index}. ${prev.title[lang]}`,
        }
      : null,
    next: next
      ? {
          href: relativeUrl(urlPath, grammarPath(lang, next.id)),
          label: t.nextSection,
          title: `${number + 1}. ${next.title[lang]}`,
        }
      : null,
  })

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.grammar, href: relativeUrl(urlPath, grammarListPath(lang)), path: grammarListPath(lang) },
    { name: ref.title[lang], href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'LearningResource',
      name: ref.title[lang],
      description,
      inLanguage: lang,
      educationalLevel: ref.level.toUpperCase(),
      learningResourceType: t.grammarResourceType,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
    },
  ]

  const main = `<article class="card">
      <header class="page-head">
        <p class="badges"><span class="badge badge-level">${ref.level.toUpperCase()}</span><span class="badge">${escapeHtml(t.grammar)}</span></p>
        <h1>${escapeHtml(ref.title[lang])}</h1>
        <p class="kk" lang="kk">${escapeHtml(ref.kk)}</p>
        ${actionsHtml}
      </header>
      <div class="prose">
${renderMarkdown(ref.body[lang], lang)}
      </div>
    </article>
    <section class="topics" aria-labelledby="topics-title">
      <h2 id="topics-title">${escapeHtml(t.topicsTitle)}</h2>
      ${topicsHtml}
    </section>
    ${pagerHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: grammarPath(otherLangOf(lang), ref.id),
    title,
    description,
    canonical,
    alternates,
    ogType: 'article',
    crumbs,
    jsonLd,
    main,
  })

  return {
    kind: 'grammar',
    lang,
    id: ref.id,
    number,
    level: ref.level,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

export function buildCheatPage(data, sheet, lang) {
  const t = TEXT[lang]
  const index = data.cheatIndex.findIndex((item) => item.id === sheet.id)
  if (index < 0) throw new Error(`build-seo: шпаргалка ${sheet.id} не найдена в index.json`)
  const urlPath = cheatPath(lang, sheet.id)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(cheatPath('ru', sheet.id), cheatPath('en', sheet.id))
  const summary = String(sheet.summary?.[lang] ?? '').trim()
  if (!summary) throw new Error(`build-seo: пустое описание у шпаргалки ${sheet.id} (${lang})`)
  const description = extendDescription(summary, t.cheatDescriptionTail(sheet.level))
  const title = pageTitleText(sheet.title[lang], t.cheatDetailSuffix)
  const prefix = rootPrefix(urlPath)

  const blocksHtml = sheet.blocks.map((block) => renderCheatBlock(block, lang)).join('\n')

  const prevItem = index > 0 ? data.cheatIndex[index - 1] : null
  const nextItem = index + 1 < data.cheatIndex.length ? data.cheatIndex[index + 1] : null
  const pagerHtml = renderPager({
    ariaLabel: t.pagerCheats,
    prev: prevItem
      ? {
          href: relativeUrl(urlPath, cheatPath(lang, prevItem.id)),
          label: t.prevCheat,
          title: prevItem.title[lang],
        }
      : null,
    next: nextItem
      ? {
          href: relativeUrl(urlPath, cheatPath(lang, nextItem.id)),
          label: t.nextCheat,
          title: nextItem.title[lang],
        }
      : null,
  })

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.cheats, href: relativeUrl(urlPath, cheatListPath(lang)), path: cheatListPath(lang) },
    { name: sheet.title[lang], href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'LearningResource',
      name: sheet.title[lang],
      description,
      inLanguage: lang,
      educationalLevel: sheet.level.toUpperCase(),
      learningResourceType: t.cheatResourceType,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
    },
  ]

  const main = `<article class="card">
      <header class="page-head">
        <p class="badges"><span class="badge badge-level">${escapeHtml(sheet.level.toUpperCase())}</span><span class="badge">${escapeHtml(t.cheats)}</span></p>
        <h1>${escapeHtml(sheet.title[lang])}</h1>
        <p class="kk" lang="kk">${escapeHtml(sheet.kk)}</p>
        <p class="summary">${escapeHtml(summary)}</p>
        <p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/cheats/' + sheet.id))}">${escapeHtml(t.openCheat)}</a></p>
      </header>
      <div class="cheat-blocks">
${blocksHtml}
      </div>
    </article>
    ${pagerHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: cheatPath(otherLangOf(lang), sheet.id),
    title,
    description,
    canonical,
    alternates,
    ogType: 'article',
    crumbs,
    jsonLd,
    main,
  })

  return {
    kind: 'cheat',
    lang,
    id: sheet.id,
    level: sheet.level,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

function otherLangOf(lang) {
  return lang === 'ru' ? 'en' : 'ru'
}

function renderCheatCell(cell, lang) {
  if (typeof cell === 'string') return `<span lang="kk">${escapeHtml(cell)}</span>`
  const kk = cell.kk ?? ''
  const translation = cell[lang] ?? cell.ru ?? cell.en ?? ''
  return `<span class="cell-kk" lang="kk">${escapeHtml(kk)}</span><span class="cell-tr">${escapeHtml(translation)}</span>`
}

export function renderCheatBlock(block, lang) {
  if (block.type === 'note') {
    return `<p class="note">${escapeHtml(block.text[lang] ?? '')}</p>`
  }
  if (block.type === 'list') {
    const items = block.items.map((item) => `<li>${renderCheatCell(item, lang)}</li>`).join('')
    return `<ul class="cheat-list">${items}</ul>`
  }
  if (block.type === 'table') {
    const caption = String(block.caption?.[lang] ?? '').trim()
    const head = (block.head?.[lang] ?? []).map((title) => `<th scope="col">${escapeHtml(title)}</th>`).join('')
    const rows = block.rows
      .map((row) => `<tr>${row.map((cell) => `<td>${renderCheatCell(cell, lang)}</td>`).join('')}</tr>`)
      .join('')
    // Обёртка таблицы фокусируется с клавиатуры и названа подписью блока на языке страницы;
    // без подписи имя собирается из шапки столбцов.
    const label =
      caption || tableRegionLabel(`<thead><tr>${head}</tr></thead>`, (TEXT[lang] ?? TEXT.ru).tableRegion)
    return `<section class="cheat-block">${caption ? `<h2>${escapeHtml(caption)}</h2>` : ''}<div class="table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(label)}"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div></section>`
  }
  throw new Error('build-seo: неизвестный тип блока шпаргалки: ' + String(block?.type))
}

export function buildGrammarListPage(data, lang) {
  const t = TEXT[lang]
  const urlPath = grammarListPath(lang)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(grammarListPath('ru'), grammarListPath('en'))
  const count = data.grammar.length
  const title = t.grammarListTitle(count)
  const description = t.grammarListDescription(count)
  const prefix = rootPrefix(urlPath)

  const groupsHtml = LEVELS.map((level) => {
    const items = data.grammar.filter((section) => section.level === level)
    if (!items.length) return ''
    const itemsHtml = items
      .map((section) => {
        const href = relativeUrl(urlPath, grammarPath(lang, section.id))
        return `<li class="item">
          <a class="item-link" href="${escapeHtml(href)}">
            <span class="item-head"><span class="item-title">${escapeHtml(section.title[lang])}</span><span class="badge badge-level">${escapeHtml(section.level.toUpperCase())}</span></span>
            <span class="kk" lang="kk">${escapeHtml(section.kk)}</span>
          </a>
          <p class="item-desc">${escapeHtml(makeDescription(section.body[lang]))}</p>
        </li>`
      })
      .join('\n        ')
    return `<section class="level-group" aria-labelledby="level-${level}">
        <h2 id="level-${level}">${escapeHtml(t.levelHeading(level.toUpperCase()))}</h2>
        <ul class="card-list">
        ${itemsHtml}
        </ul>
      </section>`
  })
    .filter(Boolean)
    .join('\n      ')

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.grammar, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: t.grammarH1,
      description,
      inLanguage: lang,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
    },
  ]

  const main = `<header class="page-head">
        <h1>${escapeHtml(t.grammarH1)}</h1>
        <p class="lead">${escapeHtml(t.grammarListLead(count))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/grammar'))}">${escapeHtml(t.grammarOpenApp)}</a></p>
      </header>
      ${groupsHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: grammarListPath(otherLangOf(lang)),
    title,
    description,
    canonical,
    alternates,
    ogType: 'website',
    crumbs,
    jsonLd,
    main,
  })

  return {
    kind: 'grammar-list',
    lang,
    id: null,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

export function buildCheatListPage(data, lang) {
  const t = TEXT[lang]
  const urlPath = cheatListPath(lang)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(cheatListPath('ru'), cheatListPath('en'))
  const count = data.cheatIndex.length
  const title = t.cheatsListTitle(count)
  const description = t.cheatsListDescription(count)
  const prefix = rootPrefix(urlPath)

  const groupsHtml = LEVELS.map((level) => {
    const items = data.cheatIndex.filter((item) => item.level === level)
    if (!items.length) return ''
    const itemsHtml = items
      .map((item) => {
        const href = relativeUrl(urlPath, cheatPath(lang, item.id))
        return `<li class="item">
          <a class="item-link" href="${escapeHtml(href)}">
            <span class="item-head"><span class="item-title">${escapeHtml(item.title[lang])}</span><span class="badge badge-level">${escapeHtml(item.level.toUpperCase())}</span></span>
            <span class="kk" lang="kk">${escapeHtml(item.kk)}</span>
          </a>
          <p class="item-desc">${escapeHtml(item.summary[lang])}</p>
        </li>`
      })
      .join('\n        ')
    return `<section class="level-group" aria-labelledby="level-${level}">
        <h2 id="level-${level}">${escapeHtml(t.levelHeading(level.toUpperCase()))}</h2>
        <ul class="card-list">
        ${itemsHtml}
        </ul>
      </section>`
  })
    .filter(Boolean)
    .join('\n      ')

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.cheats, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: t.cheatsH1,
      description,
      inLanguage: lang,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
    },
  ]

  const main = `<header class="page-head">
        <h1>${escapeHtml(t.cheatsH1)}</h1>
        <p class="lead">${escapeHtml(t.cheatsListLead(count))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/cheats'))}">${escapeHtml(t.cheatsOpenApp)}</a></p>
      </header>
      ${groupsHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: cheatListPath(otherLangOf(lang)),
    title,
    description,
    canonical,
    alternates,
    ogType: 'website',
    crumbs,
    jsonLd,
    main,
  })

  return {
    kind: 'cheat-list',
    lang,
    id: null,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

// --- Лендинг, темы и слова ---

const TRANSLITERATION = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i',
  к: 'k', қ: 'q', л: 'l', м: 'm', н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ұ: 'u', ү: 'u', ф: 'f', х: 'h', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', і: 'i', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
}

/** Стабильный ASCII-слаг казахского слова: «сәлеметсіз бе» → «salemetsiz-be». */
export function wordSlug(kk) {
  return String(kk)
    .toLowerCase()
    .split('')
    .map((ch) => (Object.hasOwn(TRANSLITERATION, ch) ? TRANSLITERATION[ch] : /[a-z0-9]/.test(ch) ? ch : '-'))
    .join('')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Слова темы с номером урока и стабильным слагом (повтор внутри темы получает суффикс -2, -3…). */
export function buildWordEntries(words, lessonSize) {
  const used = new Set()
  return words.map((word, index) => {
    const base = wordSlug(word.kk) || 'word-' + (index + 1)
    let slug = base
    let suffix = 2
    while (used.has(slug)) {
      slug = base + '-' + suffix
      suffix += 1
    }
    used.add(slug)
    return {
      word,
      index,
      slug,
      lesson: Math.floor(index / lessonSize) + 1,
    }
  })
}

/** Разделы грамматики темы; неизвестный id — ошибка данных, а не пропущенная ссылка. */
function grammarSectionsOf(data, category) {
  return grammarIdsOf(category).map((id) => {
    const section = data.grammar.find((item) => item.id === id)
    if (!section) throw new Error(`build-seo: тема ${category.id} ссылается на неизвестный раздел грамматики ${id}`)
    return section
  })
}

/** Ссылки на маршруты приложения внутри страницы (с текущей страницы). */
function startActionsHtml({ urlPath, t, startHref, testHref }) {
  return `<p class="actions"><a class="button" href="${escapeHtml(startHref)}">${escapeHtml(t.courseCtaStart)}</a><a class="button button-secondary" href="${escapeHtml(testHref)}">${escapeHtml(t.courseCtaTest)}</a></p>`
}

export function buildCoursePage(data, lang) {
  const t = TEXT[lang]
  const s = siteStats(data)
  const urlPath = coursePath(lang)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(coursePath('ru'), coursePath('en'))
  const title = t.courseTitle(s)
  const description = t.courseDescription(s)
  const prefix = rootPrefix(urlPath)
  const firstCategory = data.course.categories[0]
  if (!firstCategory) throw new Error('build-seo: в course.json нет тем')
  const faq = t.courseFaq(s, firstCategory.name[lang])
  const startHref = appHref(urlPath, '/lesson/' + firstCategory.id + '/1')
  const testHref = appHref(urlPath, '/test/a1')
  const actionsHtml = startActionsHtml({ urlPath, t, startHref, testHref })

  const insideHtml = t.courseInsideItems(s).map((item) => `<li>${escapeHtml(item)}</li>`).join('')
  const audienceHtml = t.courseAudienceItems.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
  const stepsHtml = t.courseLessonSteps.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
  const startHrefs = [startHref, testHref, relativeUrl(urlPath, topicsListPath(lang))]
  const startCtas = [t.courseCtaStart, t.courseCtaTest, t.courseLinkTopics]
  const startStepsHtml = t
    .courseStartSteps(s, firstCategory.name[lang])
    .map(
      (step, i) =>
        `<li><h3>${escapeHtml(step.title)}</h3><p>${escapeHtml(step.text)}</p><p class="list-links"><a href="${escapeHtml(startHrefs[i])}">${escapeHtml(startCtas[i])}</a></p></li>`,
    )
    .join('')
  const mapLinks = [
    { href: relativeUrl(urlPath, topicsListPath(lang)), label: t.courseMapTopics(s) },
    { href: relativeUrl(urlPath, grammarListPath(lang)), label: t.courseMapGrammar(s) },
    { href: relativeUrl(urlPath, cheatListPath(lang)), label: t.courseMapCheats(s) },
  ]
  const mapHtml = mapLinks
    .map((link) => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`)
    .join('')
  const faqHtml = faq
    .map((item) => `<article class="faq-item"><h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}</p></article>`)
    .join('\n        ')

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.course, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      name: t.courseH1,
      description,
      inLanguage: lang,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
      mainEntity: faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    },
  ]

  const main = `<article class="card">
      <header class="page-head">
        <p class="badges"><span class="badge">${escapeHtml(t.courseBadgeFree)}</span><span class="badge">${escapeHtml(t.courseBadgeLevels(s))}</span></p>
        <h1>${escapeHtml(t.courseH1)}</h1>
        <p class="lead">${escapeHtml(t.courseLead(s))}</p>
        ${actionsHtml}
        <p class="muted">${escapeHtml(t.courseCtaNote)}</p>
      </header>
      <section class="section">
        <h2>${escapeHtml(t.courseWhatH2)}</h2>
        <p>${escapeHtml(t.courseWhatText)}</p>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseInsideH2)}</h2>
        <ul class="check-list">${insideHtml}</ul>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseAudienceH2)}</h2>
        <ul class="check-list">${audienceHtml}</ul>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseLessonH2)}</h2>
        <p>${escapeHtml(t.courseLessonIntro(s))}</p>
        <ol class="step-list">${stepsHtml}</ol>
        <p>${escapeHtml(t.courseLessonOutro)}</p>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseTimeH2)}</h2>
        <p>${escapeHtml(t.courseTimeText)}</p>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseStartH2)}</h2>
        <ol class="start-list">${startStepsHtml}</ol>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.courseMapH2)}</h2>
        <ul class="topic-list">${mapHtml}</ul>
      </section>
      <section class="section faq" aria-labelledby="faq-title">
        <h2 id="faq-title">${escapeHtml(t.courseFaqH2)}</h2>
        ${faqHtml}
      </section>
      ${actionsHtml}
    </article>`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: coursePath(otherLangOf(lang)),
    title,
    description,
    canonical,
    alternates,
    ogType: 'website',
    crumbs,
    jsonLd,
    main,
    navNew: true,
  })

  return {
    kind: 'course',
    lang,
    id: null,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

export function buildTopicsListPage(data, lang) {
  const t = TEXT[lang]
  const s = siteStats(data)
  const urlPath = topicsListPath(lang)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(topicsListPath('ru'), topicsListPath('en'))
  const count = data.course.categories.length
  const title = t.topicsListTitle(count)
  const description = t.topicsDescription(count, s.words)
  const prefix = rootPrefix(urlPath)
  const firstCategory = data.course.categories[0]

  const groupsHtml = LEVELS.map((level) => {
    const items = data.course.categories.filter((category) => category.level === level)
    if (!items.length) return ''
    const itemsHtml = items
      .map((category) => {
        const href = relativeUrl(urlPath, topicPath(lang, category.id))
        const wordCount = data.words[category.id].length
        const grammarNames = grammarSectionsOf(data, category)
          .map((section) => section.title[lang])
          .join(', ')
        return `<li class="item">
          <a class="item-link" href="${escapeHtml(href)}">
            <span class="item-head"><span class="item-title">${escapeHtml(category.name[lang])}</span><span class="badge badge-level">${escapeHtml(category.level.toUpperCase())}</span></span>
            <span class="kk" lang="kk">${escapeHtml(category.kk)}</span>
          </a>
          <p class="item-desc">${escapeHtml(t.topicItemMeta(wordCount, s.lessonsPerTopic))} · ${escapeHtml(t.topicItemGrammar(grammarNames))}</p>
        </li>`
      })
      .join('\n        ')
    return `<section class="level-group" aria-labelledby="level-${level}">
        <h2 id="level-${level}">${escapeHtml(t.levelHeading(level.toUpperCase()))}</h2>
        <ul class="card-list">
        ${itemsHtml}
        </ul>
      </section>`
  })
    .filter(Boolean)
    .join('\n      ')

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.topics, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: t.topicsH1,
      description,
      inLanguage: lang,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: count,
        itemListElement: data.course.categories.map((category, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: category.name[lang],
          url: absoluteUrl(topicPath(lang, category.id)),
        })),
      },
    },
  ]

  const main = `<header class="page-head">
        <h1>${escapeHtml(t.topicsH1)}</h1>
        <p class="lead">${escapeHtml(t.topicsLead(count, s.words, s.lessonsPerTopic, s.wordsPerLesson))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/lesson/' + firstCategory.id + '/1'))}">${escapeHtml(t.courseCtaStart)}</a><a class="button button-secondary" href="${escapeHtml(appHref(urlPath, '/dict'))}">${escapeHtml(t.topicsOpenApp)}</a></p>
        <p class="list-links"><a href="${escapeHtml(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.topicAboutCourse)}</a><a href="${escapeHtml(relativeUrl(urlPath, grammarListPath(lang)))}">${escapeHtml(t.grammar)}</a><a href="${escapeHtml(relativeUrl(urlPath, cheatListPath(lang)))}">${escapeHtml(t.cheats)}</a><a href="${escapeHtml(relativeUrl(urlPath, wordsHubPath(lang)))}">${escapeHtml(t.wordsHub)}</a></p>
      </header>
      ${groupsHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: topicsListPath(otherLangOf(lang)),
    title,
    description,
    canonical,
    alternates,
    ogType: 'website',
    crumbs,
    jsonLd,
    main,
    navNew: true,
  })

  return {
    kind: 'topic-list',
    lang,
    id: null,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

export function buildTopicPage(data, category, lang) {
  const t = TEXT[lang]
  const s = siteStats(data)
  const index = data.course.categories.findIndex((item) => item.id === category.id)
  if (index < 0) throw new Error(`build-seo: тема ${category.id} не найдена в course.json`)
  if (!data.words[category.id]) throw new Error(`build-seo: нет слов темы ${category.id}`)
  const entries = buildWordEntries(data.words[category.id], data.course.lessonSize)
  const urlPath = topicPath(lang, category.id)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(topicPath('ru', category.id), topicPath('en', category.id))
  const level = category.level.toUpperCase()
  const count = entries.length
  const lessonsPerTopic = s.lessonsPerTopic
  const title = t.topicTitle(category.name[lang])
  const description = t.topicDescription(category.name[lang], level, count, lessonsPerTopic)
  const ogImage = topicOgImageUrl(lang, category.id)
  const ogImageAlt = t.topicOgImageAlt(category.name[lang], count)
  const prefix = rootPrefix(urlPath)
  const grammarSections = grammarSectionsOf(data, category)
  const cheats = data.cheatIndex.filter((item) => item.level === category.level)

  const rowsHtml = entries
    .map(({ word, slug }) => {
      const tr = word[lang]
      const href = relativeUrl(urlPath, wordPath(lang, category.id, slug))
      return `<tr><td><a href="${escapeHtml(href)}"><strong lang="kk">${escapeHtml(word.kk)}</strong></a></td><td>${escapeHtml(tr.w)}</td><td><span lang="kk">${escapeHtml(word.ex)}</span><span class="ex-tr">${escapeHtml(tr.ex)}</span></td></tr>`
    })
    // Без отступов и переносов между тегами: таблица темы — самая тяжёлая часть страницы (запас до лимита).
    .join('')

  const lessonHrefs = []
  for (let n = 1; n <= lessonsPerTopic; n++) {
    lessonHrefs.push(appHref(urlPath, '/lesson/' + category.id + '/' + n))
  }
  const lessonsHtml = lessonHrefs
    .map((href, i) => `<li><a href="${escapeHtml(href)}">${escapeHtml(t.topicLessonLabel(i + 1))}</a></li>`)
    .join('')
  const grammarHtml = grammarSections
    .map(
      (section) =>
        `<li><a href="${escapeHtml(relativeUrl(urlPath, grammarPath(lang, section.id)))}">${escapeHtml(section.title[lang])}</a></li>`,
    )
    .join('')
  const cheatsHtml = cheats
    .map(
      (item) =>
        `<li><a href="${escapeHtml(relativeUrl(urlPath, cheatPath(lang, item.id)))}">${escapeHtml(item.title[lang])}</a></li>`,
    )
    .join('')

  const prev = index > 0 ? data.course.categories[index - 1] : null
  const next = index + 1 < data.course.categories.length ? data.course.categories[index + 1] : null
  const pagerHtml = renderPager({
    ariaLabel: t.pagerTopics,
    prev: prev
      ? { href: relativeUrl(urlPath, topicPath(lang, prev.id)), label: t.topicPrev, title: prev.name[lang] }
      : null,
    next: next
      ? { href: relativeUrl(urlPath, topicPath(lang, next.id)), label: t.topicNext, title: next.name[lang] }
      : null,
  })

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.topics, href: relativeUrl(urlPath, topicsListPath(lang)), path: topicsListPath(lang) },
    { name: category.name[lang], href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: t.topicH1(category.name[lang]),
      description,
      inLanguage: lang,
      url: canonical,
      image: ogImage,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: count,
        itemListElement: entries.map((entry, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: entry.word.kk,
          description: entry.word[lang].w,
          url: absoluteUrl(wordPath(lang, category.id, entry.slug)),
        })),
      },
    },
  ]

  const main = `<article class="card">
      <header class="page-head">
        <p class="badges"><span class="badge badge-level">${escapeHtml(level)}</span><span class="badge">${escapeHtml(t.topicBadge)}</span></p>
        <h1>${escapeHtml(t.topicH1(category.name[lang]))}</h1>
        <p class="kk" lang="kk">${escapeHtml(category.kk)}</p>
        <p class="summary">${escapeHtml(t.topicLead(count, lessonsPerTopic, level))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(lessonHrefs[0])}">${escapeHtml(t.topicOpenLesson(1))}</a><a class="button button-secondary" href="${escapeHtml(appHref(urlPath, '/dict/' + category.id))}">${escapeHtml(t.topicTopicDict)}</a></p>
      </header>
      <h2>${escapeHtml(t.topicListH2)}</h2>
      <div class="table-wrap word-list"><table class="word-table"><thead><tr><th scope="col">${escapeHtml(t.topicColWord)}</th><th scope="col">${escapeHtml(t.topicColTranslation)}</th><th scope="col">${escapeHtml(t.topicColExample)}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
    </article>
    <section class="topics">
      <h2>${escapeHtml(t.topicLessonsH2)}</h2>
      <ul class="topic-list">${lessonsHtml}</ul>
    </section>
    <section class="topics">
      <h2>${escapeHtml(t.topicGrammarH2)}</h2>
      <ul class="topic-list">${grammarHtml}</ul>
    </section>
    <section class="topics">
      <h2>${escapeHtml(t.topicCheatsH2(level))}</h2>
      <ul class="topic-list">${cheatsHtml}</ul>
    </section>
    <p class="list-links"><a href="${escapeHtml(relativeUrl(urlPath, topicsListPath(lang)))}">${escapeHtml(t.topicAllTopics)}</a><a href="${escapeHtml(relativeUrl(urlPath, wordsHubPath(lang)))}">${escapeHtml(t.wordsHub)}</a><a href="${escapeHtml(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.topicAboutCourse)}</a></p>
    ${pagerHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: topicPath(otherLangOf(lang), category.id),
    title,
    description,
    canonical,
    alternates,
    ogType: 'article',
    crumbs,
    jsonLd,
    main,
    navNew: true,
    ogImage,
    ogImageAlt,
  })

  return {
    kind: 'topic',
    lang,
    id: category.id,
    level: category.level,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

export function buildWordPage(data, category, entries, index, lang) {
  const t = TEXT[lang]
  const s = siteStats(data)
  const entry = entries[index]
  if (!entry) throw new Error(`build-seo: нет слова №${index + 1} в теме ${category.id}`)
  const { word, slug, lesson } = entry
  const tr = word[lang]
  const urlPath = wordPath(lang, category.id, slug)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(wordPath('ru', category.id, slug), wordPath('en', category.id, slug))
  const level = category.level.toUpperCase()
  const title = wordTitleText(word.kk, tr.w)
  const description = extendDescription(
    truncateText(t.wordDescription(word.kk, tr.w, word.ex, tr.ex), DESCRIPTION_MAX),
    t.wordDescriptionTail(category.name[lang], lesson, s.lessonsPerTopic),
  )
  const prefix = rootPrefix(urlPath)
  const lessonHref = appHref(urlPath, '/lesson/' + category.id + '/' + lesson)
  const dictHref = appHref(urlPath, '/dict/all/all/' + encodeURIComponent(word.kk))
  const topicHref = relativeUrl(urlPath, topicPath(lang, category.id))

  const wordLabel = (item) => `${item.word.kk} — ${item.word[lang].w}`
  const prev = index > 0 ? entries[index - 1] : null
  const next = index + 1 < entries.length ? entries[index + 1] : null
  const pagerHtml = renderPager({
    ariaLabel: t.pagerWords,
    prev: prev
      ? { href: relativeUrl(urlPath, wordPath(lang, category.id, prev.slug)), label: t.wordPrev, title: wordLabel(prev) }
      : null,
    next: next
      ? { href: relativeUrl(urlPath, wordPath(lang, category.id, next.slug)), label: t.wordNext, title: wordLabel(next) }
      : null,
  })

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.topics, href: relativeUrl(urlPath, topicsListPath(lang)), path: topicsListPath(lang) },
    { name: category.name[lang], href: topicHref, path: topicPath(lang, category.id) },
    { name: word.kk, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'DefinedTerm',
      name: word.kk,
      alternateName: tr.w,
      description: `${tr.w}. ${word.ex} — ${tr.ex}`,
      inLanguage: 'kk',
      url: canonical,
      isPartOf: {
        '@type': 'DefinedTermSet',
        name: category.name[lang],
        url: absoluteUrl(topicPath(lang, category.id)),
        inLanguage: lang,
      },
    },
  ]

  const main = `<article class="card">
      <header class="page-head">
        <p class="badges"><span class="badge badge-level">${escapeHtml(level)}</span><span class="badge">${escapeHtml(t.wordBadge)}</span></p>
        <h1><span lang="kk">${escapeHtml(word.kk)}</span> — ${escapeHtml(tr.w)}</h1>
        <p class="summary">${escapeHtml(t.wordInTopic(category.name[lang]))} · ${escapeHtml(t.wordLessonInfo(lesson, s.lessonsPerTopic))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(lessonHref)}">${escapeHtml(t.topicOpenLesson(lesson))}</a><a class="button button-secondary" href="${escapeHtml(dictHref)}">${escapeHtml(t.wordDictCta)}</a></p>
      </header>
      <section class="section">
        <h2>${escapeHtml(t.wordTranslationsH2)}</h2>
        <ul class="cheat-list">
          <li><span class="cell-kk">${escapeHtml(t.wordLangRu)}</span><span class="cell-tr" lang="ru">${escapeHtml(word.ru.w)}</span></li>
          <li><span class="cell-kk">${escapeHtml(t.wordLangEn)}</span><span class="cell-tr" lang="en">${escapeHtml(word.en.w)}</span></li>
        </ul>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.wordExampleH2)}</h2>
        <p class="word-ex-kk" lang="kk">${escapeHtml(word.ex)}</p>
        <p>${escapeHtml(tr.ex)}</p>
      </section>
      <section class="section">
        <h2>${escapeHtml(t.wordTopicH2)}</h2>
        <p class="list-links"><a href="${escapeHtml(topicHref)}">${escapeHtml(category.name[lang])}</a><span class="muted">${escapeHtml(t.wordLevel(level))} · ${escapeHtml(t.wordLessonInfo(lesson, s.lessonsPerTopic))}</span></p>
        <p class="list-links"><a href="${escapeHtml(topicHref)}">${escapeHtml(t.wordTopicLink(category.name[lang]))}</a><a href="${escapeHtml(relativeUrl(urlPath, topicsListPath(lang)))}">${escapeHtml(t.topicAllTopics)}</a><a href="${escapeHtml(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.topicAboutCourse)}</a></p>
      </section>
    </article>
    ${pagerHtml}`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: wordPath(otherLangOf(lang), category.id, slug),
    title,
    description,
    canonical,
    alternates,
    ogType: 'article',
    crumbs,
    jsonLd,
    main,
    navNew: true,
  })

  return {
    kind: 'word',
    lang,
    id: category.id,
    slug,
    level: category.level,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

// --- Хаб «Все слова»: алфавитный указатель словарных статей (W10-11) ---

/** Алфавит казахского языка: порядок букв для группировки и сортировки указателя. */
const KAZAKH_ALPHABET = 'аәбвгғдеёжзийкқлмнңоөпрстуұүфхһцчшщъыіьэюя'

/** Ранг символа в казахском алфавите; прочие символы (пробел, дефис и т. п.) — после букв. */
function kazakhCharRank(ch) {
  const index = KAZAKH_ALPHABET.indexOf(ch)
  return index === -1 ? KAZAKH_ALPHABET.length + ch.codePointAt(0) : index
}

/**
 * Сравнение казахских слов по алфавиту: регистронезависимо, при равенстве — по коду символов.
 * Собственная таблица букв, а не localeCompare: порядок не зависит от версии ICU и не «прыгает» между сборками.
 */
export function compareKazakhWords(a, b) {
  const left = String(a).toLowerCase()
  const right = String(b).toLowerCase()
  const length = Math.min(left.length, right.length)
  for (let i = 0; i < length; i++) {
    const diff = kazakhCharRank(left[i]) - kazakhCharRank(right[i])
    if (diff !== 0) return diff
  }
  if (left.length !== right.length) return left.length - right.length
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Группы слов для алфавитного указателя: по первой букве казахского слова (в порядке алфавита),
 * внутри буквы — по казахскому слову. id секции — ASCII-слаг буквы с суффиксом при совпадении слогов (а/ә).
 */
export function wordsHubGroups(data) {
  const buckets = new Map()
  for (const category of data.course.categories) {
    const entries = buildWordEntries(data.words[category.id], data.course.lessonSize)
    for (const entry of entries) {
      const letter = entry.word.kk.trim().charAt(0).toLowerCase()
      if (!buckets.has(letter)) buckets.set(letter, [])
      buckets.get(letter).push({ categoryId: category.id, slug: entry.slug, word: entry.word })
    }
  }
  const usedIds = new Set()
  return [...buckets.keys()]
    .sort((a, b) => kazakhCharRank(a) - kazakhCharRank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map((letter) => {
      const base = 'letter-' + (wordSlug(letter) || 'x')
      let id = base
      let suffix = 2
      while (usedIds.has(id)) {
        id = base + '-' + suffix
        suffix += 1
      }
      usedIds.add(id)
      const entries = buckets.get(letter).sort((a, b) => compareKazakhWords(a.word.kk, b.word.kk))
      return { letter, title: letter.toUpperCase(), id, entries }
    })
}

/** Страница-указатель всех словарных статей языка: буквы, слово — перевод, ссылки на статьи. */
export function buildWordsHubPage(data, lang) {
  const t = TEXT[lang]
  const s = siteStats(data)
  const urlPath = wordsHubPath(lang)
  const canonical = absoluteUrl(urlPath)
  const alternates = makeAlternates(wordsHubPath('ru'), wordsHubPath('en'))
  const title = t.wordsHubTitle(s.words)
  const description = t.wordsHubDescription(s.words)
  const prefix = rootPrefix(urlPath)
  const groups = wordsHubGroups(data)
  const topicsHref = relativeUrl(urlPath, topicsListPath(lang))

  const alphaNavHtml = groups.map((group) => `<a href="#${group.id}">${escapeHtml(group.title)}</a>`).join('\n        ')

  const groupsHtml = groups
    .map((group) => {
      const rowsHtml = group.entries
        .map(({ categoryId, slug, word }) => {
          // Хаб лежит прямо над папками тем (/words/ и /en/words/), поэтому ссылка относительная от него:
          // это короче на «../words/» у каждого из 2700 слов и не ломает обход по относительным ссылкам.
          const href = categoryId + '/' + slug + '/'
          return `<li><a href="${escapeHtml(href)}" lang="kk">${escapeHtml(word.kk)}</a> ${escapeHtml(word[lang].w)}</li>`
        })
        .join('\n')
      return `<section class="letter-group" aria-labelledby="${group.id}">
        <h2 id="${group.id}">${escapeHtml(group.title)}</h2>
        <ul class="word-index">
${rowsHtml}
        </ul>
      </section>`
    })
    .join('\n      ')

  const crumbs = [
    { name: t.home, href: prefix, path: '/' },
    { name: t.wordsHub, href: urlPath, path: urlPath },
  ]

  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: t.wordsHubH1,
      description,
      inLanguage: lang,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/') },
    },
  ]

  const main = `<header class="page-head">
        <h1>${escapeHtml(t.wordsHubH1)}</h1>
        <p class="lead">${escapeHtml(t.wordsHubLead(s.words))}</p>
        <p class="actions"><a class="button" href="${escapeHtml(appHref(urlPath, '/dict/all/all/'))}">${escapeHtml(t.wordsHubOpenDict)}</a><a class="button button-secondary" href="${escapeHtml(topicsHref)}">${escapeHtml(t.topicAllTopics)}</a></p>
      </header>
      <nav class="alpha-nav" aria-label="${escapeHtml(t.wordsHubAlphaNav)}">
        ${alphaNavHtml}
      </nav>
      ${groupsHtml}
      <p class="list-links"><a href="${escapeHtml(topicsHref)}">${escapeHtml(t.topicAllTopics)}</a><a href="${escapeHtml(relativeUrl(urlPath, coursePath(lang)))}">${escapeHtml(t.topicAboutCourse)}</a></p>`

  const html = renderPage({
    lang,
    urlPath,
    switchPath: wordsHubPath(otherLangOf(lang)),
    title,
    description,
    canonical,
    alternates,
    ogType: 'website',
    crumbs,
    jsonLd,
    main,
    navNew: true,
  })

  return {
    kind: 'words-hub',
    lang,
    id: null,
    urlPath,
    filePath: filePathFor(urlPath),
    canonical,
    alternates,
    title,
    description,
    html,
  }
}

// --- Sitemap и сборка ---

/** Карта сайта: главная и индексируемые страницы. lastmod не ставим: дата сборки — не дата изменения. */
export function renderSitemap(pages) {
  const entries = [
    { loc: absoluteUrl('/'), alternates: null },
    ...pages.map((page) => ({ loc: page.canonical, alternates: page.alternates })),
  ]
  const urls = entries.map(({ loc, alternates }) => {
    const lines = [`    <loc>${escapeXml(loc)}</loc>`]
    if (alternates) {
      lines.push(`    <xhtml:link rel="alternate" hreflang="ru" href="${escapeXml(alternates.ru)}"/>`)
      lines.push(`    <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(alternates.en)}"/>`)
      lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(alternates['x-default'])}"/>`)
    }
    return `  <url>\n${lines.join('\n')}\n  </url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`
}

/**
 * Собирает все страницы и sitemap из data/, ничего не записывая на диск.
 * wordsInSitemap переопределяет WORDS_IN_SITEMAP для тестов: хаб «Все слова» — не статья слова
 * и остаётся в карте при любом значении.
 */
export function buildSite({ dataDir, shellAssets = null, wordsInSitemap = WORDS_IN_SITEMAP }) {
  const data = loadSiteData(dataDir)
  const pages = []
  for (const lang of LANGS) pages.push(buildGrammarListPage(data, lang))
  for (const lang of LANGS) pages.push(buildCheatListPage(data, lang))
  for (const ref of data.grammar) {
    for (const lang of LANGS) pages.push(buildGrammarPage(data, ref, lang))
  }
  const sheetsById = new Map(data.cheatsheets.map((sheet) => [sheet.id, sheet]))
  for (const item of data.cheatIndex) {
    const sheet = sheetsById.get(item.id)
    if (!sheet) throw new Error(`build-seo: нет файла шпаргалки ${item.id}.json`)
    for (const lang of LANGS) pages.push(buildCheatPage(data, sheet, lang))
  }
  for (const lang of LANGS) pages.push(buildCoursePage(data, lang))
  for (const lang of LANGS) pages.push(buildTopicsListPage(data, lang))
  for (const lang of LANGS) pages.push(buildWordsHubPage(data, lang))
  for (const category of data.course.categories) {
    for (const lang of LANGS) pages.push(buildTopicPage(data, category, lang))
  }
  for (const category of data.course.categories) {
    const entries = buildWordEntries(data.words[category.id], data.course.lessonSize)
    for (const lang of LANGS) {
      for (let index = 0; index < entries.length; index++) {
        pages.push(buildWordPage(data, category, entries, index, lang))
      }
    }
  }
  const sitemapPages = wordsInSitemap ? pages : pages.filter((page) => page.kind !== 'word')
  const sitemap = renderSitemap(sitemapPages)
  const resultPages = shellAssets
    ? pages.map((page) => ({
        ...page,
        html: injectShellWarm(page.html, { urlPath: page.urlPath, shellAssets }),
      }))
    : pages
  return { pages: resultPages, sitemap, sitemapCount: sitemapPages.length + 1, data }
}

/** Записывает страницы, sitemap.xml и общий seo.css в outDir. */
export function generateSite({ dataDir, outDir, shellAssets }) {
  const assets = shellAssets ?? discoverShellAssets(outDir)
  const { pages, sitemap, sitemapCount, data } = buildSite({ dataDir, shellAssets: assets })
  mkdirSync(outDir, { recursive: true })
  const files = []
  for (const page of pages) {
    const file = path.join(outDir, page.filePath)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, page.html, 'utf8')
    files.push(page.filePath)
  }
  writeFileSync(path.join(outDir, CSS_FILE), SEO_CSS, 'utf8')
  writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap, 'utf8')
  files.push(CSS_FILE, 'sitemap.xml')
  return { pages, sitemap, sitemapCount, files, data }
}

// --- Стили: один общий файл, без внешних шрифтов и картинок ---

export const SEO_CSS = `:root {
  color-scheme: light dark;
  --bg: #f4f7f9;
  --card: #fdfefe;
  --fg: #1c222b;
  --muted: #5a6573;
  --border: #d5dce3;
  --accent: #e1f2f7;
  --accent-fg: #0c5361;
  --primary: #0b7387;
  --primary-fg: #f7fbfc;
  --code-bg: #eef2f5;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #12171d;
    --card: #1b2129;
    --fg: #e8edf2;
    --muted: #9aa5b1;
    --border: #38414d;
    --accent: #12313a;
    --accent-fg: #c7ecf4;
    --primary: #45b3c8;
    --primary-fg: #0c161a;
    --code-bg: #232b34;
  }
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 17px;
  line-height: 1.6;
  overflow-wrap: break-word;
}
img { max-width: 100%; height: auto; }
a { color: var(--primary); text-underline-offset: 2px; }
a:hover { color: var(--fg); }
:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.wrap { width: 100%; max-width: 820px; margin: 0 auto; padding: 0 16px; }
.site-header { border-bottom: 1px solid var(--border); background: var(--card); }
.header-inner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding-top: 12px; padding-bottom: 12px; }
.brand { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; font-size: 1.15rem; text-decoration: none; color: var(--fg); }
.site-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; font-size: 0.95rem; }
.site-nav a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; white-space: nowrap; }
main.wrap { padding-top: 20px; padding-bottom: 36px; }
.breadcrumbs ol { list-style: none; display: flex; flex-wrap: wrap; margin: 0 0 14px; padding: 0; font-size: 0.875rem; color: var(--muted); }
.breadcrumbs li { min-width: 0; }
.breadcrumbs li + li::before { content: "/"; margin: 0 8px; color: var(--muted); }
.breadcrumbs a { color: var(--muted); }
.breadcrumbs [aria-current="page"] { color: var(--fg); overflow-wrap: anywhere; }
.card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 22px 18px; }
.page-head { margin-bottom: 14px; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: var(--accent); color: var(--accent-fg); font-size: 0.875rem; font-weight: 600; letter-spacing: 0.02em; }
h1 { margin: 0 0 6px; font-size: 1.75rem; line-height: 1.25; }
h2 { margin: 26px 0 10px; font-size: 1.3rem; line-height: 1.3; }
h3 { margin: 22px 0 8px; font-size: 1.1rem; }
p { margin: 0 0 12px; }
.kk { color: var(--muted); }
.lead, .summary { color: var(--muted); max-width: 70ch; }
.prose { margin-top: 8px; }
.prose > :first-child { margin-top: 0; }
.prose ul, .prose ol { margin: 0 0 12px; padding-left: 22px; }
.prose li { margin-bottom: 4px; }
.prose blockquote { margin: 14px 0; padding: 8px 14px; border-left: 4px solid var(--primary); background: var(--accent); border-radius: 0 8px 8px 0; }
.prose blockquote p:last-child { margin-bottom: 0; }
.prose strong { font-weight: 650; }
.table-wrap { width: 100%; max-width: 100%; overflow-x: auto; margin: 14px 0; border: 1px solid var(--border); border-radius: 10px; }
table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
th, td { padding: 8px 10px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
thead th { background: var(--accent); color: var(--accent-fg); font-weight: 600; }
tbody tr:last-child td { border-bottom: 0; }
tbody tr:nth-child(even) { background: var(--bg); }
code { background: var(--code-bg); padding: 1px 4px; border-radius: 4px; font-size: 0.92em; }
.cta { margin: 20px 0 0; }
.button { display: inline-flex; align-items: center; min-height: 44px; padding: 9px 16px; border-radius: 10px; background: var(--primary); color: var(--primary-fg); text-decoration: none; font-weight: 600; }
.button:hover { color: var(--primary-fg); filter: brightness(1.08); }
.topics { margin-top: 22px; }
.topics h2 { margin-top: 0; }
.topic-list { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; }
.topic-list a { display: inline-flex; align-items: center; min-height: 44px; padding: 6px 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--card); text-decoration: none; font-size: 0.9rem; }
.topic-list a:hover { background: var(--accent); }
.muted { color: var(--muted); }
.pager { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; margin-top: 24px; }
.pager-link { display: flex; flex-direction: column; gap: 2px; flex: 1 1 220px; min-width: 0; max-width: 100%; padding: 12px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); text-decoration: none; color: var(--fg); }
.pager-link.next { text-align: right; }
.pager-label { font-size: 0.875rem; color: var(--muted); }
.pager-title { font-weight: 600; }
.cheat-block { margin-top: 22px; }
.cheat-block h2 { margin-top: 0; }
.cheat-list { list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; margin: 14px 0; padding: 0; }
.cheat-list li { min-width: 0; padding: 8px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.cell-kk { display: block; font-weight: 600; }
.cell-tr { display: block; color: var(--muted); font-size: 0.875rem; }
.note { margin: 14px 0; padding: 10px 14px; border-left: 4px solid var(--primary); border-radius: 0 8px 8px 0; background: var(--accent); color: var(--accent-fg); }
.level-group { margin-top: 26px; }
.level-group h2 { margin-top: 0; }
.card-list { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.card-list .item { min-width: 0; padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); }
.item-link { display: flex; flex-direction: column; gap: 2px; min-width: 0; text-decoration: none; color: var(--fg); }
.item-link:hover .item-title { text-decoration: underline; }
.item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.item-title { font-weight: 600; }
.item-desc { margin: 6px 0 0; color: var(--muted); font-size: 0.92rem; }
.list-links { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 4px 0 0; font-size: 0.95rem; }
.list-links a { display: inline-flex; align-items: center; min-height: 44px; }
.alpha-nav { display: flex; flex-wrap: wrap; gap: 6px 4px; margin: 0 0 10px; }
.alpha-nav a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--card); color: var(--primary); font-weight: 600; text-decoration: none; }
.alpha-nav a:hover { background: var(--accent); color: var(--accent-fg); }
.letter-group { margin-top: 22px; }
.letter-group h2 { margin-top: 0; }
.word-index { list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 0 16px; margin: 0; padding: 0; }
.word-index li { min-width: 0; color: var(--muted); overflow-wrap: anywhere; }
.word-index a { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; color: var(--fg); font-weight: 600; text-decoration: none; }
.word-index a:hover { color: var(--primary); text-decoration: underline; }
.site-footer { border-top: 1px solid var(--border); padding: 18px 0 28px; color: var(--muted); font-size: 0.9rem; }
.footer-note { margin: 0; }
.footer-nav { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 8px; }
.footer-nav a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; padding: 10px 4px; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 14px 0 0; }
.button-secondary { background: transparent; color: var(--primary); border: 1px solid var(--primary); }
.button-secondary:hover { background: var(--accent); color: var(--primary); }
.section { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--border); }
.section > h2:first-child { margin-top: 0; }
.check-list, .step-list, .start-list { margin: 0 0 12px; padding-left: 22px; }
.check-list li, .step-list li, .start-list li { margin-bottom: 6px; }
.start-list h3 { margin: 0 0 2px; font-size: 1.05rem; }
.start-list p { margin: 0 0 4px; }
.faq-item { margin-top: 10px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--bg); }
.faq-item h3 { margin: 0 0 4px; font-size: 1.05rem; }
.faq-item p { margin: 0; color: var(--muted); }
.ex-tr { display: block; margin-top: 2px; color: var(--muted); font-size: 0.875rem; }
.word-table td:first-child { min-width: 90px; }
.word-table td:first-child a { color: var(--fg); text-decoration: none; }
.word-table td:first-child a:hover { text-decoration: underline; }
.word-ex-kk { margin: 0 0 4px; font-size: 1.15rem; font-weight: 600; }
.word-table td:nth-child(2) { min-width: 110px; }
@media (max-width: 719px) {
  .breadcrumbs li { display: inline-flex; align-items: center; }
  .breadcrumbs a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; }
  .word-list { overflow: visible; border: 0; border-radius: 0; }
  .word-table, .word-table tbody, .word-table tr, .word-table td { display: block; }
  .word-table thead { position: absolute; display: block; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  .word-table tbody tr { padding: 6px 0; border-bottom: 1px solid var(--border); background: transparent; }
  .word-table tbody tr:last-child { border-bottom: 0; }
  .word-table td { padding: 0; border: 0; }
  .word-table td:first-child a { display: inline-flex; align-items: center; justify-content: flex-start; min-height: 44px; min-width: 44px; color: var(--primary); text-decoration: underline; font-size: 1.0625rem; }
  .word-table td:nth-child(2) { font-size: 1rem; }
  .word-table td:nth-child(3) { font-size: 0.9375rem; }
}
@media (min-width: 720px) and (pointer: coarse) {
  .word-table td:first-child a { display: inline-flex; align-items: center; justify-content: flex-start; min-height: 44px; min-width: 44px; }
}
@media (max-width: 480px) {
  body { font-size: 16px; }
  h1 { font-size: 1.5rem; }
  .card { padding: 16px 14px; }
  .cheat-list { grid-template-columns: 1fr; }
  .pager-link { flex-basis: 100%; }
  .pager-link.next { text-align: left; }
  th, td { padding: 8px 4px; overflow-wrap: break-word; }
  table { font-size: 0.875rem; }
}
@media print {
  body { background: #fff; color: #000; font-size: 11pt; }
  .site-header, .site-footer, .breadcrumbs, .pager, .cta, .topics { display: none; }
  .actions { display: none; }
  .wrap { max-width: none; padding: 0; }
  .card { border: 0; border-radius: 0; padding: 0; background: #fff; }
  a { color: #000; }
  .table-wrap { overflow: visible; border: 1px solid #999; }
  .alpha-nav { display: none; }
  table { font-size: 9.5pt; }
  tr, blockquote, .note { break-inside: avoid; }
  h1, h2, h3 { break-after: avoid; }
}
`

// --- Запуск из командной строки ---

const isMain = Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const outDir = path.join(root, 'dist')
  const result = generateSite({ dataDir: path.join(root, 'data'), outDir })
  const ogImages = renderTopicOgImages({ data: result.data, outDir, rootDir: root })
  console.log(`build-seo: страниц ${result.pages.length}, адресов в sitemap ${result.sitemapCount}, OG-картинок тем ${ogImages.length}`)
}
