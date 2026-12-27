#!/usr/bin/env node
// Визуальная и техническая проверка страниц в Chromium через Playwright.
//
// Запуск (нужны собранное приложение и запущенный preview):
//   npm run build
//   npx vite preview --port 4391
//   npm run visual-check -- --base http://localhost:4391/ --routes /,/levels,/progress
//
// Параметры:
//   --base <url>            адрес preview (по умолчанию http://localhost:4173/)
//   --routes /,/levels,...  маршруты приложения (по умолчанию /)
//   --viewports <список>    desktop,tablet,mobile,small (по умолчанию desktop,tablet,mobile)
//   --out <dir>             каталог для скриншотов и report.json (по умолчанию .visual-check)
//   --theme light|dark      тема оформления (по умолчанию light)
//
// Что проверяется на каждом маршруте и разрешении:
//   1) горизонтальный скролл страницы (scrollWidth > ширина вьюпорта);
//   2) элементы, выходящие за левую или правую границу вьюпорта (кроме содержимого
//      контейнеров с overflow-x: auto/scroll/hidden — они прокручиваются или обрезаны намеренно);
//   3) на мобильных (mobile, small): тач-цели меньше 44×44 px — кнопки, ссылки-блоки, поля,
//      переключатели; инлайновые ссылки внутри текста не проверяются (исключение WCAG 2.5.8),
//      элементы с data-touch="exempt" пропускаются — их вывел из-под правила автор разметки;
//   4) ошибки в консоли и необработанные исключения страницы;
//   5) тема: класс dark на <html> соответствует --theme.
//
// Результат: скриншоты <маршрут>__<разрешение>__<тема>.png (видимая часть) и ...__full.png
// (вся страница), а также report.json. Код возврата: 0 — нарушений нет, 1 — есть, 2 — ошибка запуска.

import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, touch: false, mobile: false, checkTouch: false },
  tablet: { width: 768, height: 1024, touch: true, mobile: false, checkTouch: false },
  mobile: { width: 390, height: 844, touch: true, mobile: true, checkTouch: true },
  small: { width: 360, height: 740, touch: true, mobile: true, checkTouch: true },
}
const DEFAULT_VIEWPORTS = ['desktop', 'tablet', 'mobile']
const TOUCH_MIN = 44
// Селектор интерактивных элементов для проверки тач-целей.
const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="link"], [role="option"], [role="menuitem"], [tabindex]:not([tabindex="-1"])'

function fail(message) {
  console.error('visual-check: ' + message)
  process.exit(2)
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) fail('непонятный аргумент: ' + token)
    const eq = token.indexOf('=')
    if (eq !== -1) {
      args[token.slice(2, eq)] = token.slice(eq + 1)
    } else {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) fail('у параметра ' + token + ' нет значения')
      args[token.slice(2)] = value
      i++
    }
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const base = (args.base ?? 'http://localhost:4173/').replace(/\/*$/, '/')
const theme = args.theme ?? 'light'
if (theme !== 'light' && theme !== 'dark') fail('--theme должен быть light или dark, получено: ' + theme)
const outDir = path.resolve(args.out ?? '.visual-check')
const routes = (args.routes ?? '/')
  .split(',')
  .map((route) => route.trim())
  .filter(Boolean)
  .map((route) => (route.startsWith('/') ? route : '/' + route))
if (routes.length === 0) fail('список маршрутов пуст')
const viewportNames = (args.viewports ?? DEFAULT_VIEWPORTS.join(','))
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean)
for (const name of viewportNames) {
  if (!VIEWPORTS[name]) fail('неизвестное разрешение ' + name + '; доступны: ' + Object.keys(VIEWPORTS).join(', '))
}

function routeUrl(route) {
  return base + '#' + route
}

function fileSafe(route) {
  if (route === '/') return 'home'
  return route
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'root'
}

// Выполняется в браузере: собирает нарушения раскладки и тач-целей.
function inspectPage(options) {
  const { viewportWidth, viewportHeight, checkTouch, touchMin, interactive, theme } = options
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'BR'])
  const round = (n) => Math.round(n * 10) / 10
  const rectOf = (el) => {
    const r = el.getBoundingClientRect()
    return {
      left: round(r.left),
      top: round(r.top),
      right: round(r.right),
      bottom: round(r.bottom),
      width: round(r.width),
      height: round(r.height),
    }
  }
  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
  const describe = (el) => {
    const tag = el.tagName.toLowerCase()
    const id = el.id ? '#' + el.id : ''
    let cls = ''
    if (typeof el.className === 'string' && el.className.trim()) {
      cls = '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
    }
    const label = clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent)
    return tag + id + cls + (label ? ' «' + label.slice(0, 48) + '»' : '')
  }
  const isVisible = (el, cs, rect) => {
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false
    if (parseFloat(cs.opacity) === 0) return false
    if (rect.width <= 1 || rect.height <= 1) return false
    return true
  }
  // Элемент внутри контейнера с прокруткой/обрезкой по горизонтали: его позиция — забота контейнера.
  const clippedByAncestor = (el) => {
    let parent = el.parentElement
    while (parent && parent !== document.body && parent !== document.documentElement) {
      const cs = getComputedStyle(parent)
      if (cs.overflowX !== 'visible') return true
      parent = parent.parentElement
    }
    return false
  }

  const violations = []
  const doc = document.documentElement
  const widths = { innerWidth: window.innerWidth, clientWidth: doc.clientWidth, scrollWidth: doc.scrollWidth, bodyScrollWidth: document.body.scrollWidth }

  // 1. Горизонтальный скролл страницы.
  const scrollWidth = Math.max(doc.scrollWidth, document.body.scrollWidth)
  if (scrollWidth > viewportWidth + 1) {
    violations.push({
      type: 'horizontal-scroll',
      message: 'страница шире вьюпорта: ' + scrollWidth + ' px при ширине ' + viewportWidth + ' px',
      details: widths,
    })
  }

  // 2. Элементы за пределами вьюпорта по горизонтали.
  const all = document.body.querySelectorAll('*')
  for (const el of all) {
    if (SKIP_TAGS.has(el.tagName)) continue
    if (el.ownerSVGElement) continue // потомков svg проверяем по самому svg
    const cs = getComputedStyle(el)
    const rect = rectOf(el)
    if (!isVisible(el, cs, rect)) continue
    if (clippedByAncestor(el)) continue
    if (rect.left < -1 || rect.right > viewportWidth + 1) {
      violations.push({
        type: 'offscreen',
        message: 'элемент выходит за вьюпорт по горизонтали: left ' + rect.left + ', right ' + rect.right + ' при ширине ' + viewportWidth,
        element: describe(el),
        rect,
      })
    }
  }

  // 3. Тач-цели меньше 44×44 px (только на мобильных).
  if (checkTouch) {
    const seen = new Set()
    for (const el of document.querySelectorAll(interactive)) {
      if (seen.has(el)) continue
      seen.add(el)
      if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') continue
      // Явное исключение автора разметки: элемент с data-touch="exempt" или внутри него.
      if (el.closest('[data-touch="exempt"]')) continue
      const cs = getComputedStyle(el)
      const rect = rectOf(el)
      if (!isVisible(el, cs, rect)) continue
      if (clippedByAncestor(el)) continue
      // Инлайновая ссылка внутри текста — исключение WCAG 2.5.8 (Inline).
      if (el.tagName === 'A' && cs.display === 'inline') continue
      // Флажок/радиокнопка: целью считается связанный <label>, если он есть.
      let target = el
      let targetRect = rect
      if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
        const label = el.closest('label')
        if (label) {
          target = label
          targetRect = rectOf(label)
        }
      }
      if (targetRect.width < touchMin - 0.5 || targetRect.height < touchMin - 0.5) {
        violations.push({
          type: 'touch-target',
          message: 'тач-цель меньше ' + touchMin + '×' + touchMin + ' px: ' + targetRect.width + '×' + targetRect.height + ' px',
          element: describe(target),
          rect: targetRect,
        })
      }
    }
  }

  // 4. Тема: класс dark на <html> должен соответствовать запрошенной.
  const isDark = doc.classList.contains('dark')
  if (isDark !== (theme === 'dark')) {
    violations.push({
      type: 'theme',
      message: 'тема не совпадает с --theme ' + theme + ': класс dark на <html> ' + (isDark ? 'есть' : 'отсутствует'),
    })
  }

  return {
    violations,
    viewport: { width: window.innerWidth, height: window.innerHeight, scrollWidth, clientWidth: widths.clientWidth },
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    title: document.title,
    url: location.href,
  }
}

mkdirSync(outDir, { recursive: true })
const report = {
  base,
  theme,
  startedAt: new Date().toISOString(),
  routes,
  viewports: viewportNames.map((name) => ({ name, ...VIEWPORTS[name] })),
  pages: [],
}

let browser
try {
  browser = await chromium.launch()
} catch (error) {
  fail('не удалось запустить Chromium: ' + (error?.message ?? error))
}

for (const viewportName of viewportNames) {
  const vp = VIEWPORTS[viewportName]
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    locale: 'ru-RU',
    colorScheme: theme,
    hasTouch: vp.touch,
    isMobile: vp.mobile,
  })

  for (const route of routes) {
    const page = await context.newPage()
    const consoleErrors = []
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push('console.error: ' + message.text())
    })
    page.on('pageerror', (error) => {
      consoleErrors.push('pageerror: ' + error.message)
    })

    const url = routeUrl(route)
    const entry = {
      route,
      url,
      viewport: viewportName,
      width: vp.width,
      height: vp.height,
      status: 'ok',
      title: '',
      pointerCoarse: false,
      screenshots: [],
      consoleErrors,
      violations: [],
    }
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 30000 })
      await page.waitForSelector('#main', { timeout: 15000 })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(500)
      await page.evaluate(() => window.scrollTo(0, 0))

      const result = await page.evaluate(inspectPage, {
        viewportWidth: vp.width,
        viewportHeight: vp.height,
        checkTouch: vp.checkTouch,
        touchMin: TOUCH_MIN,
        interactive: INTERACTIVE,
        theme,
      })
      entry.title = result.title
      entry.pointerCoarse = result.coarsePointer
      entry.violations.push(...result.violations)
      for (const text of consoleErrors) entry.violations.push({ type: 'console-error', message: text })

      const shotName = fileSafe(route) + '__' + viewportName + '__' + theme
      const viewportShot = shotName + '.png'
      const fullShot = shotName + '__full.png'
      await page.screenshot({ path: path.join(outDir, viewportShot) })
      await page.screenshot({ path: path.join(outDir, fullShot), fullPage: true })
      entry.screenshots = [viewportShot, fullShot]
    } catch (error) {
      entry.violations.push({ type: 'navigation', message: 'страница не открылась: ' + (error?.message ?? error) })
    }
    if (entry.violations.length > 0) entry.status = 'violations'
    report.pages.push(entry)
    await page.close()
  }
  await context.close()
}
await browser.close()

const byType = {}
for (const page of report.pages) {
  for (const violation of page.violations) byType[violation.type] = (byType[violation.type] ?? 0) + 1
}
const totalViolations = report.pages.reduce((sum, page) => sum + page.violations.length, 0)
report.finishedAt = new Date().toISOString()
report.summary = { pages: report.pages.length, violations: totalViolations, byType }

const reportPath = path.join(outDir, 'report.json')
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')

// Краткая сводка в консоль.
console.log('visual-check: ' + base + ' · тема ' + theme + ' · ' + report.pages.length + ' проверок')
for (const page of report.pages) {
  const vp = VIEWPORTS[page.viewport]
  const state = page.status === 'ok' ? 'ок' : page.violations.length + ' наруш.'
  console.log(
    '  ' + page.viewport.padEnd(8) + ' ' + String(vp.width + '×' + vp.height).padEnd(10) + ' ' + page.route.padEnd(16) + ' ' + state,
  )
}
if (totalViolations > 0) {
  console.log('Нарушения:')
  for (const page of report.pages) {
    for (const violation of page.violations) {
      const where = page.viewport + ' ' + page.width + '×' + page.height + ' ' + page.route
      console.log('  [' + violation.type + '] ' + where + ': ' + violation.message + (violation.element ? ' — ' + violation.element : ''))
    }
  }
}
console.log(
  'Итого: ' +
    report.pages.length +
    ' проверок, ' +
    (totalViolations === 0
      ? 'нарушений нет.'
      : 'нарушений: ' + totalViolations + ' (' + Object.entries(byType).map(([type, n]) => type + ': ' + n).join(', ') + ').') +
    ' Отчёт: ' +
    reportPath,
)
process.exit(totalViolations > 0 ? 1 : 0)
