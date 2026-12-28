// Стража ленивых маршрутов App.tsx: каждый вызов lazy() обязан обёртывать загрузчик
// в keepPendingOnReload из '@/lib/chunk-reload' — иначе сбой чанка, запустивший
// автоперезагрузку, снова мелькнёт экраном ошибки (W8-09, Н-2). Исходник разбирается
// без комментариев и строковых литералов; разбор не зависит от форматирования, имён
// локальных констант и порядка маршрутов.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP = fileURLToPath(new URL('./App.tsx', import.meta.url))
const WRAPPER_MODULE = '@/lib/chunk-reload'
const WRAPPER_EXPORT = 'keepPendingOnReload'
/**
 * Замок намеренный: константа равна текущему числу ленивых маршрутов App.tsx (14 страниц
 * и ReminderWatcher). При добавлении или удалении маршрута константу нужно обновить в том же PR.
 */
const MIN_LAZY_ROUTES = 15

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
      // — не начало строки, иначе сканер съест остаток файла.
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

interface Span {
  start: number
  end: number
}

/** Диапазоны строковых, шаблонных и регулярных литералов: скобки и слова внутри них не код. */
function literalRanges(src: string): Span[] {
  const TICK = String.fromCharCode(96)
  const spans: Span[] = []
  const regexPrefix = /^[([{:;,=!&|?+*%^~>]$/
  const regexKeywords = new Set([
    'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'throw', 'else', 'do', 'yield', 'await',
  ])
  let i = 0
  let lastToken = ''
  while (i < src.length) {
    const ch = src[i] as string
    if (ch === "'" || ch === '"') {
      let end = i + 1
      let closed = false
      while (end < src.length) {
        const c = src[end] as string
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
        spans.push({ start: i, end: end + 1 })
        i = end + 1
        lastToken = 'str'
        continue
      }
      lastToken = ch
      i += 1
      continue
    }
    if (ch === TICK) {
      let end = i + 1
      while (end < src.length) {
        const c = src[end] as string
        if (c === '\\') {
          end += 2
          continue
        }
        if (c === TICK) break
        end += 1
      }
      const stop = Math.min(end + 1, src.length)
      spans.push({ start: i, end: stop })
      i = stop
      lastToken = 'str'
      continue
    }
    if (ch === '/') {
      const allowRegex = lastToken === '' || regexPrefix.test(lastToken) || regexKeywords.has(lastToken)
      if (allowRegex) {
        let end = i + 1
        let inClass = false
        while (end < src.length) {
          const c = src[end] as string
          if (c === '\\') {
            end += 2
            continue
          }
          if (c === '[') inClass = true
          else if (c === ']') inClass = false
          else if (c === '/' && !inClass) {
            end += 1
            break
          } else if (c === '\n') break
          end += 1
        }
        while (end < src.length && /[a-z]/i.test(src[end] as string)) end += 1
        spans.push({ start: i, end })
        i = end
        lastToken = '/re/'
        continue
      }
      lastToken = '/'
      i += 1
      continue
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      let end = i + 1
      while (end < src.length && /[A-Za-z0-9_$]/.test(src[end] as string)) end += 1
      lastToken = src.slice(i, end)
      i = end
      continue
    }
    if (!/\s/.test(ch)) lastToken = ch
    i += 1
  }
  return spans
}

/** Заменяет содержимое литералов пробелами (переводы строк сохраняются): код без строк. */
function maskLiterals(source: string, spans: Span[]): string {
  let out = ''
  let cursor = 0
  for (const span of spans) {
    out += source.slice(cursor, span.start)
    out += source.slice(span.start, span.end).replace(/[^\n]/g, ' ')
    cursor = span.end
  }
  return out + source.slice(cursor)
}

/** Локальное имя keepPendingOnReload из импорта @/lib/chunk-reload (с учётом as-алиаса). */
function importedWrapperName(code: string): string | null {
  const re = /\bimport\s*(?:type\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g
  for (const match of code.matchAll(re)) {
    if (match[3] !== WRAPPER_MODULE) continue
    for (const raw of (match[1] ?? '').split(',')) {
      const spec = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(raw.trim())
      if (spec && spec[1] === WRAPPER_EXPORT) return spec[2] ?? spec[1]
    }
  }
  return null
}

interface CallArgs {
  args: string[]
  close: number
}

/** Аргументы вызова по открывающей скобке в уже очищенном от литералов коде. */
function callArgsAt(src: string, openParen: number): CallArgs | null {
  if (src[openParen] !== '(') return null
  const args: string[] = []
  let depth = 0
  let start = openParen + 1
  for (let i = openParen; i < src.length; i += 1) {
    const ch = src[i] as string
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1
      if (depth === 0) {
        const tail = src.slice(start, i).trim()
        if (tail) args.push(tail)
        return { args, close: i }
      }
    } else if (ch === ',' && depth === 1) {
      args.push(src.slice(start, i).trim())
      start = i + 1
    }
  }
  return null
}

/** Параметры и тело стрелочной функции на верхнем уровне (без захвата => внутри параметров). */
function arrowParts(callback: string): { params: string; body: string } | null {
  let depth = 0
  for (let i = 0; i < callback.length - 1; i += 1) {
    const ch = callback[i] as string
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (ch === '=' && callback[i + 1] === '>' && depth === 0) {
      return { params: callback.slice(0, i).trim(), body: callback.slice(i + 2).trim() }
    }
  }
  return null
}

/** Тело стрелки в блочной записи { return expr }: раскрывает его до выражения expr. */
function unwrapBlockBody(body: string): string | null {
  if (!body.startsWith('{')) return body
  let depth = 0
  let close = -1
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i] as string
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        close = i
        break
      }
    }
  }
  if (close < 0 || body.slice(close + 1).trim() !== '') return null
  let inner = body.slice(1, close).trim().replace(/;\s*$/, '').trim()
  if (!/^return\b/.test(inner)) return null
  inner = inner.replace(/^return\b/, '').trim()
  return inner || null
}

/**
 * Проверяет колбэк lazy(): это () => keepPendingOnReload(() => import(...)) или та же
 * обёртка в блоке { return keepPendingOnReload(...) }. Возвращает причину нарушения или null.
 */
function checkLazyCallback(callback: string, wrapper: string): string | null {
  const parts = arrowParts(callback)
  if (!parts) return 'аргумент lazy() должен быть стрелочной функцией'
  if (!/^(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)$/.test(parts.params)) {
    return 'не разобраны параметры стрелочной функции'
  }
  const body = unwrapBlockBody(parts.body)
  if (body === null) return 'тело lazy() должно сразу возвращать ' + wrapper + '(...)'
  if (!body.startsWith(wrapper) || /[\w$]/.test(body[wrapper.length] ?? '')) {
    return 'загрузчик lazy() не обёрнут в ' + wrapper + '(...)'
  }
  let open = wrapper.length
  while (open < body.length && /\s/.test(body[open] as string)) open += 1
  if (body[open] !== '(') return wrapper + ' должен вызываться сразу в теле lazy()'
  const call = callArgsAt(body, open)
  if (!call || call.args.length !== 1) return wrapper + ' должен получать ровно один загрузчик'
  if (!/\bimport\s*\(/.test(call.args[0] as string)) {
    return 'аргумент ' + wrapper + ' не содержит динамический import()'
  }
  if (body.slice(call.close + 1).trim() !== '') {
    return 'после ' + wrapper + '(...) в теле lazy() не должно быть других выражений'
  }
  return null
}

interface AppGuardResult {
  wrapperLocal: string | null
  lazyCalls: number
  wrapped: number
  violations: string[]
}

function lineOf(source: string, pos: number): number {
  return source.slice(0, pos).split('\n').length
}

function snippetAt(source: string, pos: number): string {
  const start = source.lastIndexOf('\n', pos - 1) + 1
  const end = source.indexOf('\n', pos)
  return source.slice(start, end < 0 ? source.length : end).trim().slice(0, 160)
}

/** Стража: каждый вызов lazy(...) в исходнике обёрнут в keepPendingOnReload с динамическим import(). */
function guardAppSource(source: string): AppGuardResult {
  const code = stripComments(source)
  const masked = maskLiterals(code, literalRanges(code))
  const wrapperLocal = importedWrapperName(code)
  const violations: string[] = []
  if (!wrapperLocal) violations.push('файл не импортирует ' + WRAPPER_EXPORT + ' из ' + WRAPPER_MODULE)
  let lazyCalls = 0
  let wrapped = 0
  for (const match of masked.matchAll(/\blazy\s*\(/g)) {
    const pos = match.index ?? 0
    lazyCalls += 1
    const openParen = masked.indexOf('(', pos + 'lazy'.length)
    const call = openParen >= 0 ? callArgsAt(masked, openParen) : null
    let problem: string | null
    if (!wrapperLocal) problem = 'нет импорта ' + WRAPPER_EXPORT
    else if (!call || call.args.length !== 1) problem = 'lazy() должен вызываться с одним аргументом-загрузчиком'
    else problem = checkLazyCallback(call.args[0] as string, wrapperLocal)
    if (problem) {
      violations.push('строка ' + lineOf(source, pos) + ': ' + problem + ' — ' + snippetAt(source, pos))
    } else {
      wrapped += 1
    }
  }
  return { wrapperLocal, lazyCalls, wrapped, violations }
}

/**
 * Переименовывает импорт обёртки в alias по разбору исходника: меняет спецификатор
 * keepPendingOnReload в импорте из @/lib/chunk-reload (с as-алиасом или без) и все вызовы
 * её локального имени. Форматирование не важно: переносы строк в импорте, кавычки,
 * пробелы перед скобкой и в списке имён, висячая запятая и порядок имён сохраняются.
 */
function aliasWrapperImport(source: string, alias: string): string {
  const code = stripComments(source)
  const masked = maskLiterals(code, literalRanges(code))
  const edits: { start: number; end: number; text: string }[] = []
  let localName: string | null = null
  const importRe = /\bimport\s*(?:type\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g
  for (const match of code.matchAll(importRe)) {
    if (match[3] !== WRAPPER_MODULE) continue
    const spec = new RegExp('\\b' + WRAPPER_EXPORT + '\\b(?:\\s+as\\s+([A-Za-z_$][\\w$]*))?').exec(match[1] ?? '')
    if (!spec) continue
    const start = (match.index ?? 0) + match[0].indexOf('{') + 1 + spec.index
    edits.push({ start, end: start + spec[0].length, text: WRAPPER_EXPORT + ' as ' + alias })
    localName = spec[1] ?? WRAPPER_EXPORT
    break
  }
  if (localName === null) return source
  const escaped = localName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const callRe = new RegExp('(?<![.\\w$])' + escaped + '(?=\\s*\\()', 'g')
  for (const match of masked.matchAll(callRe)) {
    const start = match.index ?? 0
    edits.push({ start, end: start + localName.length, text: alias })
  }
  let out = source
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return out
}

const IMPORT_HEAD = "import { lazy } from 'react'\nimport { keepPendingOnReload } from '@/lib/chunk-reload'\n"

function routeSource(name: string, target: string, component: string, wrap = true): string {
  const loader = "() => import('" + target + "').then((m) => ({ default: m." + component + ' }))'
  return 'const ' + name + ' = lazy(' + (wrap ? '() => keepPendingOnReload(' + loader + ')' : loader) + ')'
}

describe('App.tsx: каждый ленивый маршрут обёрнут в keepPendingOnReload', () => {
  const source = readFileSync(APP, 'utf8')
  const result = guardAppSource(source)

  it('App.tsx импортирует keepPendingOnReload из @/lib/chunk-reload (локальное имя может быть алиасом)', () => {
    // Локальное имя binding-а — не контракт: важен сам импорт из @/lib/chunk-reload,
    // и что все lazy() обёрнуты именно этим именем (проверяется ниже).
    expect(result.wrapperLocal).not.toBeNull()
    expect(result.wrapperLocal).toMatch(/^[A-Za-z_$][\w$]*$/)
  })

  it('алиас импорта обёртки (keepPendingOnReload as keepReload) на реальном App.tsx — чисто', () => {
    const aliased = aliasWrapperImport(source, 'keepReload')
    const aliasedResult = guardAppSource(aliased)
    // Локальное имя обёртки разобрано из импорта @/lib/chunk-reload (as-алиас), а не найдено подстрокой.
    expect(aliasedResult.wrapperLocal, 'алиас импорта должен стать локальным именем обёртки').toBe('keepReload')
    // Обёртка применена к каждому маршруту: иначе checkLazyCallback вернул бы нарушение в violations.
    expect(aliasedResult.lazyCalls).toBe(result.lazyCalls)
    expect(aliasedResult.violations).toEqual([])
    expect(aliasedResult.wrapped).toBe(aliasedResult.lazyCalls)
  })

  it('все вызовы lazy() обёрнуты keepPendingOnReload и содержат динамический import()', () => {
    expect(result.violations).toEqual([])
    expect(result.wrapped).toBe(result.lazyCalls)
    expect(result.lazyCalls).toBeGreaterThanOrEqual(MIN_LAZY_ROUTES)
  })
})

describe('стража App.tsx: снятие обёртки с любого маршрута ловится', () => {
  const routes = [
    ['SessionPage', '@/pages/Session', 'SessionPage'],
    ['LevelTestPage', '@/pages/LevelTest', 'LevelTestPage'],
    ['GamePlayPage', '@/pages/GamePlay', 'GamePlayPage'],
    ['ReminderWatcher', '@/components/ReminderWatcher', 'ReminderWatcher'],
  ] as const

  for (const [name, target, component] of routes) {
    it('без keepPendingOnReload у ' + name + ' — нарушение', () => {
      const bare = guardAppSource(IMPORT_HEAD + routeSource(name, target, component, false))
      expect(bare.lazyCalls).toBe(1)
      expect(bare.wrapped).toBe(0)
      expect(bare.violations.length).toBeGreaterThan(0)
    })

    it('с keepPendingOnReload у ' + name + ' — чисто', () => {
      const wrapped = guardAppSource(IMPORT_HEAD + routeSource(name, target, component))
      expect(wrapped.violations).toEqual([])
      expect(wrapped.lazyCalls).toBe(1)
      expect(wrapped.wrapped).toBe(1)
    })
  }

  it('обёртка снаружи lazy() не считается защитой', () => {
    const source =
      IMPORT_HEAD +
      "const X = keepPendingOnReload(() => lazy(() => import('@/pages/X').then((m) => ({ default: m.X }))))"
    const result = guardAppSource(source)
    expect(result.violations.length).toBeGreaterThan(0)
    expect(result.wrapped).toBe(0)
  })

  it('keepPendingOnReload без динамического import() — нарушение', () => {
    const result = guardAppSource(IMPORT_HEAD + "const X = lazy(() => keepPendingOnReload(() => Promise.resolve({ default: X })))")
    expect(result.violations.length).toBeGreaterThan(0)
    expect(result.wrapped).toBe(0)
  })

  it('отсутствие импорта keepPendingOnReload — нарушение', () => {
    const source =
      "import { lazy } from 'react'\n" +
      "const X = lazy(() => keepPendingOnReload(() => import('@/pages/X').then((m) => ({ default: m.X }))))"
    const result = guardAppSource(source)
    expect(result.wrapperLocal).toBeNull()
    expect(result.violations.length).toBeGreaterThan(0)
    expect(result.wrapped).toBe(0)
  })
})

describe('стража App.tsx: безобидные правки её не роняют', () => {
  it('однострочный и многострочный вызовы, пробелы и переносы', () => {
    const multiline = [
      IMPORT_HEAD,
      'const SessionPage = lazy(',
      '  () =>',
      '    keepPendingOnReload(',
      "      () => import('@/pages/Session').then((m) => ({ default: m.SessionPage })),",
      '    ),',
      ')',
      '',
    ].join('\n')
    for (const source of [IMPORT_HEAD + routeSource('SessionPage', '@/pages/Session', 'SessionPage'), multiline]) {
      const result = guardAppSource(source)
      expect(result.violations).toEqual([])
      expect(result.lazyCalls).toBe(1)
      expect(result.wrapped).toBe(1)
    }
  })

  it('блочное тело стрелки { return keepPendingOnReload(...) }', () => {
    const source =
      IMPORT_HEAD +
      "const X = lazy(() => {\n  return keepPendingOnReload(() => import('@/pages/X').then((m) => ({ default: m.X })))\n})"
    const result = guardAppSource(source)
    expect(result.violations).toEqual([])
    expect(result.wrapped).toBe(1)
  })

  it('переименование локальной константы', () => {
    const result = guardAppSource(IMPORT_HEAD + routeSource('AnyLocalName', '@/pages/Session', 'SessionPage'))
    expect(result.violations).toEqual([])
    expect(result.wrapped).toBe(1)
  })

  it('перестановка маршрутов местами', () => {
    const a = routeSource('SessionPage', '@/pages/Session', 'SessionPage')
    const b = routeSource('LevelTestPage', '@/pages/LevelTest', 'LevelTestPage')
    const forward = guardAppSource(IMPORT_HEAD + a + '\n' + b)
    const reversed = guardAppSource(IMPORT_HEAD + b + '\n' + a)
    expect(forward.violations).toEqual([])
    expect(reversed.violations).toEqual([])
    expect(forward.lazyCalls).toBe(2)
    expect(reversed.lazyCalls).toBe(2)
  })

  it('добавление нового маршрута с обёрткой', () => {
    const source =
      IMPORT_HEAD +
      [
        routeSource('SessionPage', '@/pages/Session', 'SessionPage'),
        routeSource('LevelTestPage', '@/pages/LevelTest', 'LevelTestPage'),
        routeSource('NewRoutePage', '@/pages/NewRoute', 'NewRoutePage'),
      ].join('\n')
    const result = guardAppSource(source)
    expect(result.violations).toEqual([])
    expect(result.lazyCalls).toBe(3)
    expect(result.wrapped).toBe(3)
  })

  it('комментарии с lazy( и keepPendingOnReload не участвуют в разборе', () => {
    const source =
      IMPORT_HEAD +
      [
        "// const Commented = lazy(() => import('@/pages/Old').then((m) => ({ default: m.Old })))",
        "/* keepPendingOnReload(() => import('@/pages/Old')) */",
        routeSource('SessionPage', '@/pages/Session', 'SessionPage'),
      ].join('\n')
    const result = guardAppSource(source)
    expect(result.violations).toEqual([])
    expect(result.lazyCalls).toBe(1)
    expect(result.wrapped).toBe(1)
  })

  it('алиас импорта keepPendingOnReload as keepChunk', () => {
    const source =
      "import { lazy } from 'react'\nimport { keepPendingOnReload as keepChunk } from '@/lib/chunk-reload'\n" +
      "const X = lazy(() => keepChunk(() => import('@/pages/X').then((m) => ({ default: m.X }))))"
    const result = guardAppSource(source)
    expect(result.wrapperLocal).toBe('keepChunk')
    expect(result.violations).toEqual([])
    expect(result.wrapped).toBe(1)
  })
})
