// Страж ленивой загрузки диалогов: Radix Dialog не попадает в главный чанк и чанки маршрутов,
// а его чанк запрашивается только при открытии. Статические проверки читают исходник без
// комментариев, поведенческие — SSR и лёгкий DOM-шиммер (react-dom/client в Node).
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { createElement as h, type ReactElement, type ReactNode } from 'react'
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTestClients, mountClient } from './test-dom'
import { intentWarm } from './intent-warm'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** Разрешает статический импорт в файл .ts/.tsx; внешние пакеты и стили — null. */
function resolveImport(fromFile: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = path.join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  else return null
  for (const candidate of [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (existsSync(candidate) && /\.tsx?$/.test(candidate)) return candidate
  }
  return null
}

/**
 * Убирает комментарии, сохраняя строки, шаблоны и переводы строк: статические проверки
 * не должны срабатывать на закомментированный код, но обязаны видеть реальные импорты.
 */
function stripComments(source: string): string {
  let out = ''
  let i = 0
  let lastToken = ''
  // '<' исключён: в TSX закрывающий тег </Tag> не должен включать режим регулярного выражения.
  const regexPrefix = /^[([{:;,=!&|?+*%^~>]$/
  const regexKeywords = new Set([
    'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'throw', 'else', 'do', 'yield', 'await',
  ])
  while (i < source.length) {
    const ch = source[i] as string
    const next = source[i + 1]
    if (ch === '/' && next === '/') {
      // Маркер комментария тоже заменяем пробелами: длина и границы токенов сохраняются.
      out += '  '
      i += 2
      while (i < source.length && source[i] !== '\n') {
        out += ' '
        i += 1
      }
      continue
    }
    if (ch === '/' && next === '*') {
      out += '  '
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      out += '  '
      i += 2
      continue
    }
    if (ch === '/') {
      // Регулярное выражение не должно включать режим строки на кавычках внутри себя.
      const allowRegex = lastToken === '' || regexPrefix.test(lastToken) || regexKeywords.has(lastToken)
      if (allowRegex) {
        out += ch
        i += 1
        let inClass = false
        while (i < source.length) {
          const c = source[i] as string
          out += c
          i += 1
          if (c === '\\') {
            if (i < source.length) {
              out += source[i] as string
              i += 1
            }
            continue
          }
          if (c === '[') inClass = true
          else if (c === ']') inClass = false
          else if (c === '/' && !inClass) break
        }
        while (i < source.length && /[a-z]/i.test(source[i] as string)) {
          out += source[i] as string
          i += 1
        }
        lastToken = '/re/'
        continue
      }
      out += ch
      i += 1
      lastToken = '/'
      continue
    }
    if (ch === "'" || ch === '"') {
      // Строка JS не переносит строку без экранирования: одиночная кавычка в JSX-тексте
      // (например, don't) — не начало строки, иначе сканер съест остаток файла.
      let end = i + 1
      let closed = false
      while (end < source.length) {
        const c = source[end] as string
        if (c === '\\') {
          end += 2
          continue
        }
        if (c === ch) {
          closed = true
          break
        }
        if (c === '\n') break
        end += 1
      }
      if (closed) {
        out += source.slice(i, end + 1)
        i = end + 1
        lastToken = 'str'
        continue
      }
      out += ch
      i += 1
      lastToken = ch
      continue
    }
    if (ch === '`') {
      // Шаблонная строка может занимать несколько строк: копируем до закрывающей кавычки.
      out += ch
      i += 1
      while (i < source.length) {
        const c = source[i] as string
        out += c
        i += 1
        if (c === '\\') {
          if (i < source.length) {
            out += source[i] as string
            i += 1
          }
          continue
        }
        if (c === '`') break
      }
      lastToken = 'str'
      continue
    }
    out += ch
    i += 1
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastToken = /^[A-Za-z_$]/.test(lastToken) || /^[A-Za-z0-9_$]+$/.test(lastToken) ? lastToken + ch : ch
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(lastToken)) lastToken = ch
    } else if (!/\s/.test(ch)) {
      lastToken = ch
    }
  }
  return out
}

const sourceCache = new Map<string, string>()
const importCache = new Map<string, { spec: string; resolved: string | null }[]>()

function sourceOf(file: string): string {
  let source = sourceCache.get(file)
  if (source === undefined) {
    source = stripComments(readFileSync(file, 'utf8'))
    sourceCache.set(file, source)
  }
  return source
}

/** Статические импорты модуля (динамический import() и import type не считаются). */
function staticImports(file: string): { spec: string; resolved: string | null }[] {
  const cached = importCache.get(file)
  if (cached) return cached
  const source = sourceOf(file)
  const out: { spec: string; resolved: string | null }[] = []
  for (const match of source.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) {
    const before = source.slice(0, match.index)
    const headStart = Math.max(before.lastIndexOf('import'), before.lastIndexOf('export'))
    const head = headStart >= 0 ? before.slice(headStart, match.index) : ''
    if (/^(?:import|export)\s+type\b/.test(head)) continue
    const spec = match[1] as string
    out.push({ spec, resolved: resolveImport(file, spec) })
  }
  for (const match of source.matchAll(/(?:^|\n)[ \t]*import\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1] as string
    out.push({ spec, resolved: resolveImport(file, spec) })
  }
  importCache.set(file, out)
  return out
}

/** Все модули, статически достижимые из точки входа (граф главного чанка или чанка маршрута). */
function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>()
  const stack = [entry]
  while (stack.length > 0) {
    const file = stack.pop() as string
    if (seen.has(file)) continue
    seen.add(file)
    for (const item of staticImports(file)) {
      if (item.resolved) stack.push(item.resolved)
    }
  }
  return seen
}

/** Импортирует ли модуль статически Dialog из radix-ui (Slot и прочие примитивы разрешены). */
function importsRadixDialog(file: string): boolean {
  const source = sourceOf(file)
  for (const match of source.matchAll(/(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+\w+)\s+from\s*['"]radix-ui['"]/g)) {
    if (/(?:^|\s)(?:Dialog|\*\s+as)/.test(match[0].replace(/\*\s+as\s+\w+/, '* as'))) {
      // Namespace-импорт тоже несёт Dialog; именованный — только если есть идентификатор Dialog.
      if (/\bDialog\b/.test(match[0]) || /\*\s+as\s+\w+/.test(match[0])) {
        const clause = match[0].slice(0, match[0].indexOf(' from'))
        if (/\{[^}]*\bDialog\b/.test(clause) || /\*\s+as\s+\w+/.test(clause)) return true
      }
    }
  }
  return false
}

const DIALOG = path.join(ROOT, 'src/components/ui/dialog.tsx')
const SHEET = path.join(ROOT, 'src/components/ui/sheet.tsx')
const GRAMMAR_SHEET = path.join(ROOT, 'src/components/GrammarSheet.tsx')

describe('статический страж: Radix Dialog вне главного чанка и чанков маршрутов', () => {
  it('граф импортов из main.tsx не тянет ui/dialog, ui/sheet и Dialog из radix-ui', { timeout: 15000 }, () => {
    const graph = staticGraph(path.join(ROOT, 'src/main.tsx'))
    // Санити: граф действительно прошёл по оболочке, ошибкам и главной.
    expect([...graph].some((f) => f.endsWith('ErrorBoundary.tsx'))).toBe(true)
    expect([...graph].some((f) => f.endsWith('SaveStatusBanner.tsx'))).toBe(true)
    expect([...graph].some((f) => f.endsWith('App.tsx'))).toBe(true)
    expect([...graph].some((f) => f.endsWith('lazy-dialog.tsx'))).toBe(true)
    expect(graph.size).toBeGreaterThan(20)

    const offenders = [...graph].filter((file) => {
      const imports = staticImports(file)
      if (imports.some((item) => item.resolved === DIALOG || item.resolved === SHEET)) return true
      return importsRadixDialog(file)
    })
    expect(offenders, 'модули главного чанка со статическим Radix Dialog').toEqual([])
    expect([...graph].some((f) => f.endsWith('dialog-runtime.tsx'))).toBe(false)
  })

  it('чанки маршрутов Session, LevelTest, GamePlay и Settings не импортируют ui/dialog и ui/sheet', { timeout: 15000 }, () => {
    const routeGraphs = ['Session.tsx', 'LevelTest.tsx', 'GamePlay.tsx', 'Settings.tsx'].map((route) => ({
      route,
      graph: staticGraph(path.join(ROOT, 'src/pages', route)),
    }))
    const bad = new Map<string, string[]>()
    for (const { route, graph } of routeGraphs) {
      for (const file of graph) {
        const imports = staticImports(file)
        const offender =
          imports.some((item) => item.resolved === DIALOG || item.resolved === SHEET) || importsRadixDialog(file)
        if (offender) bad.set(route, [...(bad.get(route) ?? []), file])
      }
    }
    expect(Object.fromEntries(bad)).toEqual({})
  })

  it('GrammarSheet грузится из Session отдельным ленивым чанком, только когда grammarId не null', () => {
    const session = staticGraph(path.join(ROOT, 'src/pages/Session.tsx'))
    expect([...session].some((f) => f.endsWith('lazy-grammar-sheet.tsx'))).toBe(true)
    expect(session.has(GRAMMAR_SHEET)).toBe(false)
    expect(session.has(SHEET)).toBe(false)

    const wrapperFile = path.join(ROOT, 'src/components/ui/lazy-grammar-sheet.tsx')
    const wrapper = sourceOf(wrapperFile)
    // Замена динамического импорта на статический меняет и вызов, и граф зависимостей.
    expect(wrapper).toMatch(/import\(\s*['"]@\/components\/GrammarSheet['"]\s*\)/)
    const wrapperImports = staticImports(wrapperFile)
    expect(wrapperImports.some((item) => item.resolved === GRAMMAR_SHEET)).toBe(false)
    expect(wrapperImports.some((item) => item.resolved === SHEET)).toBe(false)
    expect(wrapper).toContain('grammarId')
    expect(wrapper).toContain('<LazyBoundary')
    // Имя обработчика не важно — важна проводка onError к локальной границе.
    expect(wrapper).toMatch(/<LazyBoundary\b[^>]*\bonError=\{/)
    // Вместо тишины (fallback={null}) — видимый индикатор status.
    expect(wrapper).toContain('<Suspense fallback={<LazyLoadingStatus />}>')
    expect(wrapper).not.toContain('<Suspense fallback={null}>')
    expect(wrapper).toContain('preloadGrammarSheet')
  })

  it('лёгкая обёртка диалога импортирует тяжёлый рантайм динамически и содержит локальную границу ошибок', () => {
    const wrapperFile = path.join(ROOT, 'src/components/ui/lazy-dialog.tsx')
    const src = sourceOf(wrapperFile)
    expect(src).toContain("import('./dialog-runtime')")
    expect(staticImports(wrapperFile).some((item) => item.resolved === DIALOG)).toBe(false)
    expect(src).toContain('<LazyBoundary')
    expect(src).toContain('<Suspense fallback={<LazyLoadingStatus />}>')
    expect(src).not.toContain('<Suspense fallback={null}>')
    expect(src).toContain('preloadDialog')
    expect(src).toContain('CLOSE_ANIMATION_MS')
  })

  it('индикатор загрузки доступен и минимален: role=status, sr-only common.loading, без иконок и блокировки фокуса', () => {
    const src = sourceOf(path.join(ROOT, 'src/components/ui/lazy-dialog.tsx'))
    expect(src).toContain('role="status"')
    expect(src).toContain('sr-only')
    expect(src).toContain("translate(lang, 'common.loading')")
    expect(src).toContain('pointer-events-none')
    expect(src).toContain('motion-reduce:animate-none')
    // Иконка из lucide не тянется в главный чанк ради спиннера: он набран классами токенов.
    expect(src).not.toMatch(/from ['"]lucide-react['"]/)
    expect(src).not.toContain('tabIndex')
  })

  it('граница ошибок диалога пересоздаётся при новой попытке (key у LazyBoundary)', () => {
    const src = sourceOf(path.join(ROOT, 'src/components/ui/lazy-dialog.tsx'))
    const boundary = /<LazyBoundary\b[^>]*>/.exec(src)
    expect(boundary, 'LazyBoundary в разметке диалога').not.toBeNull()
    expect(boundary?.[0] ?? '', 'LazyBoundary должен иметь key, чтобы после сбоя монтировалась новая граница').toMatch(
      /\bkey=\{/,
    )
  })

  it('граница ошибок шторки пересоздаётся при новой попытке (key у LazyBoundary)', () => {
    const src = sourceOf(path.join(ROOT, 'src/components/ui/lazy-grammar-sheet.tsx'))
    const boundary = /<LazyBoundary\b[^>]*>/.exec(src)
    expect(boundary, 'LazyBoundary в разметке шторки').not.toBeNull()
    expect(boundary?.[0] ?? '', 'LazyBoundary шторки должен иметь key, чтобы после сбоя монтировалась новая граница').toMatch(
      /\bkey=\{/,
    )
  })
})

/** Открывающие теги <name …> с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

/** Локальное имя экспорта, импортированного из модуля (учитывает `as`-алиас). */
function importedLocalName(file: string, moduleSuffix: string, exported: string): string | null {
  const src = sourceOf(file)
  const re = new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*[\'"][^\'"]*' + moduleSuffix + '[\'"]', 'g')
  for (const match of src.matchAll(re)) {
    for (const part of (match[1] ?? '').split(',')) {
      const entry = part.trim()
      if (!entry) continue
      const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(entry)
      if (m && m[1] === exported) return m[2] ?? m[1]
    }
  }
  return null
}

/** Нормализует пробелы и переносы: стражи терпят форматирование выражения. */
function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

/** Парные элементы <name …>…</name> (и самозакрывающиеся): открывающий тег и содержимое. */
function elementsOf(text: string, name: string): { tag: string; body: string }[] {
  const out: { tag: string; body: string }[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    const tag = text.slice(m.index, i + 1)
    if (tag.endsWith('/>')) {
      out.push({ tag, body: '' })
    } else {
      const close = text.indexOf('</' + name + '>', i + 1)
      out.push({ tag, body: close < 0 ? '' : text.slice(i + 1, close) })
    }
    re.lastIndex = i + 1
  }
  return out
}

/** Элемент ищем по устойчивой семантике (i18n-ключ текста, aria-label, id), а не по имени обработчика. */
function elementWith(
  elements: { tag: string; body: string }[],
  needle: string,
  label: string,
): { tag: string; body: string } {
  const found = elements.filter((el) => el.tag.includes(needle) || el.body.includes(needle))
  expect(found.length, label + ': элемент с ' + needle).toBeGreaterThanOrEqual(1)
  return found[0] as { tag: string; body: string }
}

/** Аргументы spread-вызова helper(условие, warm) в теге: первая запятая верхнего уровня. */
function intentWarmArgs(tag: string, helper: string): { condition: string; warm: string } | null {
  const re = new RegExp('\\{\\s*\\.\\.\\.\\s*' + helper + '\\s*\\(', 'g')
  const m = re.exec(tag)
  if (!m) return null
  const start = m.index + m[0].length
  let depth = 1
  let i = start
  for (; i < tag.length && depth > 0; i++) {
    if (tag[i] === '(') depth += 1
    else if (tag[i] === ')') depth -= 1
  }
  if (depth !== 0) return null
  const body = tag.slice(start, i - 1)
  let nested = 0
  let comma = -1
  for (let j = 0; j < body.length; j++) {
    const ch = body[j]
    if (ch === '(' || ch === '[' || ch === '{') nested += 1
    else if (ch === ')' || ch === ']' || ch === '}') nested -= 1
    else if (ch === ',' && nested === 0) {
      comma = j
      break
    }
  }
  if (comma < 0) return null
  // Висячая запятая после функции прогрева (вызов в несколько строк) допустима.
  const warm = norm(body.slice(comma + 1).replace(/,\s*$/, ''))
  if (!/^[A-Za-z_$][\w$]*$/.test(warm)) return null
  return { condition: norm(body.slice(0, comma)), warm }
}

/**
 * Триггер греет чанк только через intentWarm(условие, warm): сырые onPointerEnter/onFocus/
 * onTouchStart запрещены (иначе условие легко потерять), условие должно совпадать с ожидаемым —
 * безусловный прогрев (true вместо условия) не пройдёт.
 */
function expectWarmTrigger(
  tag: string,
  opts: { helper: string | null; warm: string | null; condition: string; label: string },
): void {
  const { helper, warm, condition, label } = opts
  expect(helper, label + ': файл импортирует intentWarm').toBeTruthy()
  expect(warm, label + ': файл импортирует функцию прогрева').toBeTruthy()
  expect(tag, label + ': сырые onPointerEnter/onFocus/onTouchStart запрещены — только intentWarm').not.toMatch(
    /\bon(?:PointerEnter|Focus|TouchStart)\s*=/,
  )
  const args = intentWarmArgs(tag, helper as string)
  expect(args, label + ': нужен spread ' + helper + '(условие, ' + warm + ')').not.toBeNull()
  expect(args?.warm, label + ': функция прогрева').toBe(warm)
  expect(args?.condition, label + ': условие прогрева не должно быть безусловным').toBe(condition)
}

/** Триггер не должен греться: ни сырых атрибутов намерения, ни вызова хелпера/функции прогрева. */
function expectNoWarm(tag: string, tokens: (string | null)[], label: string): void {
  expect(tag, label + ': атрибуты намерения запрещены').not.toMatch(/\bon(?:PointerEnter|Focus|TouchStart)\s*=/)
  for (const token of tokens) {
    if (token) expect(tag, label + ': не должен использовать ' + token).not.toContain(token)
  }
}

describe('прогрев по намерению: триггеры греют чанк только по условию (intentWarm) и только там, где слой откроется', () => {
  const sessionFile = path.join(ROOT, 'src/pages/Session.tsx')
  const introFile = path.join(ROOT, 'src/components/LessonIntro.tsx')
  const levelFile = path.join(ROOT, 'src/pages/LevelTest.tsx')
  const gameFile = path.join(ROOT, 'src/pages/GamePlay.tsx')
  const explainFile = path.join(ROOT, 'src/components/ExplainPanel.tsx')

  it('Session: выход и «Вступление» греют диалог по условию; «Грамматика» при одном разделе — шторку; меню разделов не греет', () => {
    const src = sourceOf(sessionFile)
    const buttons = elementsOf(src, 'Button')
    const helper = importedLocalName(sessionFile, 'ui/intent-warm', 'intentWarm')
    const dlg = importedLocalName(sessionFile, 'ui/lazy-dialog', 'preloadDialog')
    const sheet = importedLocalName(sessionFile, 'ui/lazy-grammar-sheet', 'preloadGrammarSheet')

    // Выход из шапки: благодаря условию exitConfirms обработчиков нет, пока нет подтверждения.
    expectWarmTrigger(elementWith(buttons, "aria-label={t('lesson.exit')}", 'SessionHeader exit').tag, {
      helper,
      warm: dlg,
      condition: 'exitConfirms',
      label: 'SessionHeader exit',
    })
    // Условие подтверждения выхода вычисляется из состояния занятия, а не константой true.
    const exitConst =
      /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*[^\n]*!session\.intro\s*\|\|\s*session\.ok \+ session\.bad > 0/.exec(src)?.[1] ??
      null
    expect(exitConst, 'Session: needsExitConfirm учитывает интро и ответы').toBeTruthy()
    const headerCall = elementWith(elementsOf(src, 'SessionHeader'), 'SessionHeader', 'SessionHeader').tag
    expect(norm(headerCall), 'SessionHeader: exitConfirms получает условие, а не true').toContain(
      'exitConfirms={' + exitConst + '}',
    )
    const introCall = elementWith(elementsOf(src, 'LessonIntro'), 'LessonIntro', 'LessonIntro call').tag
    expect(norm(introCall), 'LessonIntro: exitConfirms получает условие').toContain('exitConfirms={' + exitConst + '}')
    expect(norm(introCall), 'LessonIntro: startConfirms только когда есть ответы').toContain(
      'startConfirms={!!session && session.ok + session.bad > 0}',
    )

    // «Грамматика» при одном разделе открывает шторку напрямую — прогрев по намерению нужен.
    const grammarButtons = buttons.filter((el) => el.tag.includes("aria-label={t('lesson.grammar')}"))
    expect(grammarButtons.length).toBeGreaterThanOrEqual(2)
    const direct = grammarButtons.find((el) => !el.tag.includes('aria-haspopup')) as { tag: string; body: string }
    expect(direct, 'SessionHeader: кнопка «Грамматика» при одном разделе').toBeTruthy()
    expectWarmTrigger(direct.tag, { helper, warm: sheet, condition: 'true', label: 'SessionHeader grammar' })

    // Меню разделов: пункты — Link на /grammar/<id>, шторка не открывается — прогрева нет (L1).
    const menu = grammarButtons.find((el) => el.tag.includes('aria-haspopup')) as { tag: string; body: string }
    expect(menu, 'SessionHeader: кнопка-меню разделов').toBeTruthy()
    expectNoWarm(menu.tag, [helper, sheet], 'SessionHeader menu button')
    const links = tagsOf(src, 'Link').filter((tag) => tag.includes('role="menuitem"'))
    expect(links.length).toBeGreaterThanOrEqual(1)
    for (const link of links) expectNoWarm(link, [helper, sheet], 'SessionHeader menu item')
    const withoutSheetImport = src.replace(/import\s*\{[^}]*\}\s*from\s*['"][^'"]*lazy-grammar-sheet['"]/, '')
    expect(sheet, 'Session импортирует preloadGrammarSheet').toBeTruthy()
    expect(
      countOf(withoutSheetImport, sheet as string),
      'Session: preloadGrammarSheet только на кнопке «Грамматика» при одном разделе',
    ).toBe(1)

    // «Вступление»: без ответов подтверждения нет — прогрев только при наличии ответов.
    expectWarmTrigger(elementWith(buttons, "t('lesson.intro.open')", 'Stage intro').tag, {
      helper,
      warm: dlg,
      condition: 'session.ok + session.bad > 0',
      label: 'Stage intro',
    })
  })

  it('LessonIntro: старт и выход греют диалог только по условию; «Продолжить» не греет', () => {
    const src = sourceOf(introFile)
    const buttons = elementsOf(src, 'Button')
    const helper = importedLocalName(introFile, 'ui/intent-warm', 'intentWarm')
    const dlg = importedLocalName(introFile, 'ui/lazy-dialog', 'preloadDialog')
    // Без пропсов прогрев выключен: значения по умолчанию — false.
    expect(src).toMatch(/startConfirms\s*=\s*false/)
    expect(src).toMatch(/exitConfirms\s*=\s*false/)
    const starts = buttons.filter(
      (el) => el.body.includes("t('lesson.intro.start')") || el.body.includes("t('lesson.draft.restart')"),
    )
    expect(starts).toHaveLength(2)
    for (const el of starts) {
      expectWarmTrigger(el.tag, { helper, warm: dlg, condition: 'startConfirms', label: 'LessonIntro start' })
    }
    const exits = buttons.filter((el) => el.body.includes("t('lesson.summary.toCourse')"))
    expect(exits).toHaveLength(2)
    for (const el of exits) {
      expectWarmTrigger(el.tag, { helper, warm: dlg, condition: 'exitConfirms', label: 'LessonIntro exit' })
    }
    const resume = elementWith(buttons, "t('lesson.draft.continue')", 'LessonIntro resume')
    expectNoWarm(resume.tag, [helper, dlg], 'LessonIntro resume')
  })

  it('LevelTest: выход из теста греет диалог только в фазе run', () => {
    const src = sourceOf(levelFile)
    const buttons = elementsOf(src, 'Button')
    const helper = importedLocalName(levelFile, 'ui/intent-warm', 'intentWarm')
    const dlg = importedLocalName(levelFile, 'ui/lazy-dialog', 'preloadDialog')
    expectWarmTrigger(elementWith(buttons, "aria-label={t('test.exit')}", 'TestHeader exit').tag, {
      helper,
      warm: dlg,
      condition: 'exitConfirms',
      label: 'TestHeader exit',
    })
    const headerCall = elementWith(elementsOf(src, 'TestHeader'), 'exitConfirms=', 'TestHeader').tag
    expect(norm(headerCall), 'TestHeader: exitConfirms только в фазе run').toContain("exitConfirms={phase === 'run'}")
  })

  it('GamePlay: выход, раунды и уровень греют диалог только при идущей партии; настройки — всегда', () => {
    const src = sourceOf(gameFile)
    const buttons = elementsOf(src, 'Button')
    const helper = importedLocalName(gameFile, 'ui/intent-warm', 'intentWarm')
    const dlg = importedLocalName(gameFile, 'ui/lazy-dialog', 'preloadDialog')
    expectWarmTrigger(elementWith(buttons, "{t('games.exit')}", 'GamePlay exit').tag, {
      helper,
      warm: dlg,
      condition: 'playing',
      label: 'GamePlay exit',
    })
    expectWarmTrigger(elementWith(buttons, "aria-label={t('games.settings')}", 'GamePlay settings').tag, {
      helper,
      warm: dlg,
      condition: 'true',
      label: 'GamePlay settings',
    })
    const triggers = elementsOf(src, 'SelectTrigger')
    expectWarmTrigger(elementWith(triggers, 'id="game-rounds"', 'game-rounds').tag, {
      helper,
      warm: dlg,
      condition: 'playing',
      label: 'game-rounds',
    })
    expectWarmTrigger(elementWith(triggers, 'id="game-level"', 'game-level').tag, {
      helper,
      warm: dlg,
      condition: 'playing',
      label: 'game-level',
    })
    const withoutDlgImport = src.replace(/import\s*\{[^}]*\}\s*from\s*['"][^'"]*lazy-dialog['"]/, '')
    expect(
      countOf(withoutDlgImport, dlg as string),
      'GamePlay: preloadDialog только в intentWarm (выход, настройки, раунды, уровень)',
    ).toBe(4)
  })

  it('ExplainPanel и AnswerHint: ссылки «См. раздел» греют шторку всегда', () => {
    const src = sourceOf(explainFile)
    const helper = importedLocalName(explainFile, 'ui/intent-warm', 'intentWarm')
    const sheet = importedLocalName(explainFile, 'ui/lazy-grammar-sheet', 'preloadGrammarSheet')
    const links = elementsOf(src, 'Button').filter((el) => el.body.includes("t('lesson.seeGrammar'"))
    expect(links).toHaveLength(2)
    for (const el of links) {
      expectWarmTrigger(el.tag, { helper, warm: sheet, condition: 'true', label: 'См. раздел' })
    }
  })
})

function renderAll(element: ReactElement): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ''
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    stream.on('finish', () => resolve(html))
    const { pipe } = renderToPipeableStream(element, {
      onAllReady() {
        pipe(stream)
      },
      onError(error) {
        reject(error)
      },
    })
  })
}

/** Ждёт очередь микротасков и макротасков: асинхронная загрузка мока должна проявиться до проверки счётчика. */
async function drainQueue(ms = 60): Promise<void> {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, ms))
  await Promise.resolve()
}

/** Свежий экземпляр обёртки с подменённым чанком рантайма; считать вызовы загрузчика. */
async function freshLazyDialog(options: { failNext?: boolean; hold?: boolean } = {}) {
  vi.resetModules()
  let calls = 0
  let failNext = options.failNext ?? false
  let releaseGate: (() => void) | null = null
  const gate = options.hold
    ? new Promise<void>((resolve) => {
        releaseGate = resolve
      })
    : null
  vi.doMock('./dialog-runtime', async () => {
    calls += 1
    if (gate) await gate
    if (failNext) {
      failNext = false
      throw new Error('сбой загрузки чанка диалога')
    }
    const React = await import('react')
    return {
      default: ({ children }: { children?: ReactNode }) =>
        React.createElement('div', { 'data-testid': 'dialog-runtime' }, children),
    }
  })
  const module = await import('./lazy-dialog')
  return { ...module, calls: () => calls, release: () => releaseGate?.() }
}

/** Свежий экземпляр шторки с подменённым тяжёлым чанком GrammarSheet; считать вызовы загрузчика. */
async function freshLazyGrammarSheet(options: { failNext?: boolean; hold?: boolean } = {}) {
  vi.resetModules()
  let calls = 0
  let failNext = options.failNext ?? false
  let releaseGate: (() => void) | null = null
  const gate = options.hold
    ? new Promise<void>((resolve) => {
        releaseGate = resolve
      })
    : null
  vi.doMock('@/components/GrammarSheet', async () => {
    calls += 1
    if (gate) await gate
    if (failNext) {
      failNext = false
      throw new Error('сбой загрузки чанка шторки')
    }
    const React = await import('react')
    return {
      GrammarSheet: ({ grammarId }: { grammarId: string | null }) =>
        React.createElement('div', { 'data-testid': 'grammar-sheet' }, grammarId ?? ''),
    }
  })
  const module = await import('./lazy-grammar-sheet')
  return { ...module, calls: () => calls, release: () => releaseGate?.() }
}

describe('поведение: чанк диалога не запрашивается закрытым и запрашивается после открытия', () => {
  it('закрытый диалог не загружает чанк ни синхронно, ни после микротасков и таймеров; открытый — загружает и показывает содержимое', async () => {
    const { Dialog, calls } = await freshLazyDialog()
    const closed = renderToStaticMarkup(h(Dialog, { open: false, onOpenChange: () => {} }, h('span', null, 'тело')))
    expect(closed).toBe('')
    expect(calls()).toBe(0)
    // При мутации «закрытый диалог рендерит lazy» фабрика вызывается в микротаске/таймере.
    await drainQueue()
    expect(calls()).toBe(0)

    const opened = await renderAll(h(Dialog, { open: true, onOpenChange: () => {} }, h('span', null, 'тело')))
    expect(calls()).toBe(1)
    expect(opened).toContain('data-testid="dialog-runtime"')
    expect(opened).toContain('тело')
  })

  it('preloadDialog по намерению загружает чанк заранее и не дублирует загрузку при открытии', async () => {
    const { Dialog, preloadDialog, calls } = await freshLazyDialog()
    preloadDialog()
    await vi.waitFor(() => expect(calls()).toBe(1))
    const opened = await renderAll(h(Dialog, { open: true, onOpenChange: () => {} }, h('span', null, 'тело')))
    expect(calls()).toBe(1)
    expect(opened).toContain('dialog-runtime')
  })

  it('сбой загрузки чанка не всплывает unhandled rejection; следующее открытие пробует загрузить его снова', async () => {
    const { Dialog, preloadDialog, calls } = await freshLazyDialog({ failNext: true })
    expect(() => preloadDialog()).not.toThrow()
    await vi.waitFor(() => expect(calls()).toBe(1))
    // Неудачная попытка не кэшируется: следующее открытие снова идёт за чанком.
    const opened = await renderAll(h(Dialog, { open: true, onOpenChange: () => {} }, h('span', null, 'тело')))
    expect(calls()).toBeGreaterThanOrEqual(2)
    expect(opened).toContain('dialog-runtime')
  })

  it('preloadGrammarSheet по намерению грузит чанк шторки заранее и не дублирует загрузку при открытии', async () => {
    const { LazyGrammarSheet, preloadGrammarSheet, calls } = await freshLazyGrammarSheet()
    preloadGrammarSheet()
    await vi.waitFor(() => expect(calls()).toBe(1))
    const opened = await renderAll(h(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(calls()).toBe(1)
    expect(opened).toContain('grammar-sheet')
    expect(opened).toContain('a1')
  })

  it('сбой прогрева шторки не всплывает unhandled rejection; следующее открытие пробует загрузить чанк снова', async () => {
    const { LazyGrammarSheet, preloadGrammarSheet, calls } = await freshLazyGrammarSheet({ failNext: true })
    expect(() => preloadGrammarSheet()).not.toThrow()
    await vi.waitFor(() => expect(calls()).toBe(1))
    await drainQueue()
    // Неудачная попытка не кэшируется: открытие шторки снова идёт за чанком.
    const opened = await renderAll(h(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(calls()).toBeGreaterThanOrEqual(2)
    expect(opened).toContain('grammar-sheet')
  })
})

describe('поведение в DOM: закрытый диалог и шторка не грузят чанк, анимация закрытия и восстановление после сбоя', () => {
  afterEach(async () => {
    vi.useRealTimers()
    await cleanupTestClients()
    vi.restoreAllMocks()
  })

  it('закрытый диалог не монтирует рантайм и не вызывает фабрику чанка даже после микротасков и таймеров', async () => {
    const { Dialog, calls } = await freshLazyDialog()
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(Dialog, { open: false, onOpenChange: () => {} }, create('span', null, 'тело')))
    await client.settle(40)
    expect(calls()).toBe(0)
    expect(client.hasTestId('dialog-runtime')).toBe(false)
    expect(client.text()).toBe('')
  })

  it('после закрытия диалог держит рантайм 320 мс (анимация закрытия) и размонтирует после', async () => {
    const { Dialog, calls } = await freshLazyDialog()
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(Dialog, { open: true, onOpenChange: () => {} }, create('span', null, 'тело')))
    expect(await client.waitFor(() => client.hasTestId('dialog-runtime'))).toBe(true)
    expect(calls()).toBe(1)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await client.render(create(Dialog, { open: false, onOpenChange: () => {} }, create('span', null, 'тело')))
    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(client.hasTestId('dialog-runtime'), 'рантайм ещё смонтирован до конца анимации').toBe(true)
    expect(client.text()).toContain('тело')

    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(client.hasTestId('dialog-runtime'), 'рантайм размонтирован после 320 мс').toBe(false)
    expect(client.text()).toBe('')
  })

  it('после сбоя загрузки и закрытия следующее открытие диалога снова грузит чанк и показывает содержимое', async () => {
    const { Dialog, calls } = await freshLazyDialog({ failNext: true })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = await mountClient()
    const create = client.React.createElement
    const openedChanges: boolean[] = []
    const onOpenChange = (value: boolean) => {
      openedChanges.push(value)
    }

    await client.render(create(Dialog, { open: true, onOpenChange }, create('span', null, 'тело')))
    expect(await client.waitFor(() => openedChanges.includes(false))).toBe(true)
    await client.settle(20)
    expect(calls()).toBe(1)
    expect(client.hasTestId('dialog-runtime')).toBe(false)
    expect(client.text()).toBe('')

    // Закрытие сбрасывает failed; повторное открытие монтирует границу заново и идёт за чанком.
    await client.render(create(Dialog, { open: false, onOpenChange }, create('span', null, 'тело')))
    await client.settle(10)
    await client.render(create(Dialog, { open: true, onOpenChange }, create('span', null, 'тело')))
    expect(await client.waitFor(() => client.hasTestId('dialog-runtime'))).toBe(true)
    expect(calls()).toBeGreaterThanOrEqual(2)
    expect(client.text()).toContain('тело')
    expect(consoleError).toHaveBeenCalled()
  })

  it('закрытая шторка грамматики не монтирует содержимое и не вызывает фабрику чанка', async () => {
    const { LazyGrammarSheet, calls } = await freshLazyGrammarSheet()
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(LazyGrammarSheet, { grammarId: null, onClose: () => {} }))
    await client.settle(40)
    expect(calls()).toBe(0)
    expect(client.hasTestId('grammar-sheet')).toBe(false)
    expect(client.text()).toBe('')
  })

  it('открытая шторка грамматики загружает чанк и показывает содержимое', async () => {
    const { LazyGrammarSheet, calls } = await freshLazyGrammarSheet()
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(await client.waitFor(() => client.hasTestId('grammar-sheet'))).toBe(true)
    expect(calls()).toBe(1)
    expect(client.text()).toContain('a1')
  })

  it('после закрытия шторка грамматики держит содержимое 320 мс (анимация закрытия) и размонтирует после', async () => {
    const { LazyGrammarSheet } = await freshLazyGrammarSheet()
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(await client.waitFor(() => client.hasTestId('grammar-sheet'))).toBe(true)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await client.render(create(LazyGrammarSheet, { grammarId: null, onClose: () => {} }))
    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(client.hasTestId('grammar-sheet'), 'шторка ещё смонтирована до конца анимации').toBe(true)

    await client.act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(client.hasTestId('grammar-sheet'), 'шторка размонтирована после 320 мс').toBe(false)
    expect(client.text()).toBe('')
  })

  it('сбой загрузки чанка шторки вызывает onClose, ничего не рендерит, не повторяет загрузку и не даёт unhandled rejection', async () => {
    const { LazyGrammarSheet, calls } = await freshLazyGrammarSheet({ failNext: true })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => {
      rejections.push(reason)
    }
    process.on('unhandledRejection', onRejection)
    try {
      const client = await mountClient()
      const create = client.React.createElement
      let closeCalls = 0
      const onClose = () => {
        closeCalls += 1
      }

      await client.render(create(LazyGrammarSheet, { grammarId: 'a1', onClose }))
      expect(await client.waitFor(() => closeCalls > 0)).toBe(true)
      await client.settle(30)

      // Сбой закрывает шторку через onClose; failed-гард не даёт ей остаться смонтированной
      // и не запускает повторную загрузку, пока шторку не закроют.
      expect(closeCalls).toBe(1)
      expect(calls()).toBe(1)
      expect(client.hasTestId('grammar-sheet')).toBe(false)
      expect(client.text()).toBe('')
      expect(rejections).toEqual([])
      expect(consoleError).toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })

  it('после сбоя загрузки и закрытия следующее открытие шторки снова грузит чанк и открывает её', async () => {
    const { LazyGrammarSheet, calls } = await freshLazyGrammarSheet({ failNext: true })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = await mountClient()
    const React = client.React
    const create = React.createElement
    let closeCalls = 0

    // Как Session: onClose переводит grammarId в null, а кнопка открывает шторку заново.
    function Harness() {
      const [grammarId, setGrammarId] = React.useState<string | null>('a1')
      return create(
        'div',
        null,
        create(LazyGrammarSheet, {
          grammarId,
          onClose: () => {
            closeCalls += 1
            setGrammarId(null)
          },
        }),
        grammarId === null
          ? create('button', { type: 'button', onClick: () => setGrammarId('a1') }, 'открыть')
          : null,
      )
    }

    await client.render(create(Harness))
    expect(await client.waitFor(() => closeCalls > 0)).toBe(true)
    await client.settle(20)
    expect(closeCalls).toBe(1)
    expect(calls()).toBe(1)
    expect(client.hasTestId('grammar-sheet')).toBe(false)
    expect(client.hasButton('открыть')).toBe(true)

    // Закрытие сбрасывает failed; повторное открытие снова идёт за чанком и открывает шторку.
    await client.clickButton('открыть')
    expect(await client.waitFor(() => client.hasTestId('grammar-sheet'))).toBe(true)
    expect(calls()).toBeGreaterThanOrEqual(2)
    expect(client.text()).toContain('a1')
    expect(closeCalls).toBe(1)
    expect(consoleError).toHaveBeenCalled()
  })

  it('наведение, фокус и касание триггера прогревают чанк диалога без открытия; без намерения чанк не грузится', async () => {
    for (const intent of ['pointerEnter', 'focus', 'touchStart'] as const) {
      const { Dialog, preloadDialog, calls } = await freshLazyDialog()
      const client = await mountClient()
      const create = client.React.createElement
      await client.render(
        create(
          'div',
          null,
          create(
            'button',
            {
              type: 'button',
              onClick: () => {},
              onPointerEnter: preloadDialog,
              onFocus: preloadDialog,
              onTouchStart: preloadDialog,
            },
            'Выйти',
          ),
          create(Dialog, { open: false, onOpenChange: () => {} }, create('span', null, 'тело')),
        ),
      )
      const mark = client.insertMark()
      await client.settle(30)
      expect(calls(), intent + ': без намерения чанк не грузится').toBe(0)
      if (intent === 'pointerEnter') await client.pointerEnter('Выйти')
      else if (intent === 'focus') await client.focus('Выйти')
      else await client.touchStart('Выйти')
      expect(await client.waitFor(() => calls() === 1), intent + ': прогрев по намерению').toBe(true)
      await client.settle(20)
      expect(calls(), intent + ': одна загрузка на вкладку').toBe(1)
      expect(client.hasTestId('dialog-runtime'), intent + ': диалог остаётся закрытым').toBe(false)
      expect(client.rolesInsertedSince(mark), intent + ': индикатор без открытия не показывается').not.toContain(
        'status',
      )
      await client.unmount()
    }
  })

  it('пока чанк диалога грузится, виден индикатор role=status с подписью common.loading, а после монтирования он исчезает', async () => {
    const { Dialog, calls, release } = await freshLazyDialog({ hold: true })
    const client = await mountClient()
    const create = client.React.createElement
    const activeTag = () =>
      (globalThis as unknown as { document: { activeElement: { nodeName: string } } }).document.activeElement.nodeName
    const activeBefore = activeTag()
    await client.render(create(Dialog, { open: true, onOpenChange: () => {} }, create('span', null, 'тело')))
    expect(calls()).toBe(1)
    expect(client.hasRole('status'), 'индикатор виден, пока чанк грузится').toBe(true)
    expect(client.text()).toContain('Загрузка…')
    expect(client.hasTestId('dialog-runtime')).toBe(false)
    expect(activeTag(), 'индикатор не перехватывает фокус').toBe(activeBefore)

    await client.act(async () => {
      release()
    })
    expect(await client.waitFor(() => client.hasTestId('dialog-runtime'))).toBe(true)
    expect(client.hasRole('status'), 'индикатор исчез после монтирования').toBe(false)
    expect(client.text()).not.toContain('Загрузка…')
    expect(client.text()).toContain('тело')
  })

  it('подпись индикатора следует языку документа: в EN — Loading…', async () => {
    const { Dialog, release } = await freshLazyDialog({ hold: true })
    const client = await mountClient()
    const doc = (globalThis as unknown as {
      document: { documentElement: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void } }
    }).document
    doc.documentElement.setAttribute('lang', 'en')
    try {
      const create = client.React.createElement
      await client.render(create(Dialog, { open: true, onOpenChange: () => {} }, create('span', null, 'тело')))
      expect(client.hasRole('status')).toBe(true)
      expect(client.text()).toContain('Loading…')
      await client.act(async () => {
        release()
      })
      expect(await client.waitFor(() => client.hasTestId('dialog-runtime'))).toBe(true)
      expect(client.hasRole('status')).toBe(false)
    } finally {
      doc.documentElement.removeAttribute('lang')
    }
  })

  it('пока чанк шторки грузится, виден индикатор, после монтирования шторки он исчезает', async () => {
    const { LazyGrammarSheet, calls, release } = await freshLazyGrammarSheet({ hold: true })
    const client = await mountClient()
    const create = client.React.createElement
    await client.render(create(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(calls()).toBe(1)
    expect(client.hasRole('status')).toBe(true)
    expect(client.text()).toContain('Загрузка…')
    expect(client.hasTestId('grammar-sheet')).toBe(false)
    await client.act(async () => {
      release()
    })
    expect(await client.waitFor(() => client.hasTestId('grammar-sheet'))).toBe(true)
    expect(client.hasRole('status')).toBe(false)
    expect(client.text()).toContain('a1')
  })

  it('при уже загруженном чанке диалог открывается без индикатора даже на один коммит', async () => {
    const { Dialog, preloadDialog, calls } = await freshLazyDialog()
    const client = await mountClient()
    const create = client.React.createElement
    preloadDialog()
    expect(await client.waitFor(() => calls() === 1)).toBe(true)
    await client.settle(20)
    const mark = client.insertMark()
    await client.render(create(Dialog, { open: true, onOpenChange: () => {} }, create('span', null, 'тело')))
    expect(client.hasTestId('dialog-runtime')).toBe(true)
    expect(client.rolesInsertedSince(mark), 'роль status не должна появляться при прогретом чанке').not.toContain('status')
    expect(client.hasRole('status')).toBe(false)
    expect(client.text()).toContain('тело')
    expect(calls()).toBe(1)
  })

  it('при уже загруженном чанке шторка открывается без индикатора', async () => {
    const { LazyGrammarSheet, preloadGrammarSheet, calls } = await freshLazyGrammarSheet()
    const client = await mountClient()
    const create = client.React.createElement
    preloadGrammarSheet()
    expect(await client.waitFor(() => calls() === 1)).toBe(true)
    await client.settle(20)
    const mark = client.insertMark()
    await client.render(create(LazyGrammarSheet, { grammarId: 'a1', onClose: () => {} }))
    expect(client.hasTestId('grammar-sheet')).toBe(true)
    expect(client.rolesInsertedSince(mark), 'роль status не должна появляться при прогретом чанке').not.toContain('status')
    expect(client.hasRole('status')).toBe(false)
    expect(calls()).toBe(1)
  })
})


describe('intentWarm: прогрев по намерению включается только по условию', () => {
  afterEach(async () => {
    await cleanupTestClients()
    vi.restoreAllMocks()
  })

  it('enabled=false — обработчиков нет и warm не вызывается; enabled=true — наведение, фокус и касание вызывают warm', () => {
    const warm = vi.fn()
    const off = intentWarm(false, warm)
    expect(off.onPointerEnter).toBeUndefined()
    expect(off.onFocus).toBeUndefined()
    expect(off.onTouchStart).toBeUndefined()
    expect(warm).not.toHaveBeenCalled()
    const on = intentWarm(true, warm)
    expect(warm, 'создание обработчиков не греет чанк заранее').not.toHaveBeenCalled()
    on.onPointerEnter?.()
    on.onFocus?.()
    on.onTouchStart?.()
    expect(warm).toHaveBeenCalledTimes(3)
  })

  it('в DOM-шиммере выключенный intentWarm молчит на наведение, фокус и касание, а включённый — греет', async () => {
    const client = await mountClient()
    const create = client.React.createElement
    const warm = vi.fn()
    function Trigger({ enabled, fn }: { enabled: boolean; fn: () => void }) {
      return create('button', { type: 'button', ...intentWarm(enabled, fn) }, 'Триггер')
    }

    await client.render(create(Trigger, { enabled: false, fn: warm }))
    await client.pointerEnter('Триггер')
    await client.focus('Триггер')
    await client.touchStart('Триггер')
    expect(warm, 'безусловный прогрев при выключенном условии недопустим').not.toHaveBeenCalled()

    await client.render(create(Trigger, { enabled: true, fn: warm }))
    await client.pointerEnter('Триггер')
    expect(warm, 'наведение').toHaveBeenCalledTimes(1)
    await client.focus('Триггер')
    expect(warm, 'фокус').toHaveBeenCalledTimes(2)
    await client.touchStart('Триггер')
    expect(warm, 'касание').toHaveBeenCalledTimes(3)
  })
})
