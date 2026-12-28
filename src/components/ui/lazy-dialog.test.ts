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
    expect(wrapper).toContain('<Suspense fallback={null}>')
  })

  it('лёгкая обёртка диалога импортирует тяжёлый рантайм динамически и содержит локальную границу ошибок', () => {
    const wrapperFile = path.join(ROOT, 'src/components/ui/lazy-dialog.tsx')
    const src = sourceOf(wrapperFile)
    expect(src).toContain("import('./dialog-runtime')")
    expect(staticImports(wrapperFile).some((item) => item.resolved === DIALOG)).toBe(false)
    expect(src).toContain('<LazyBoundary')
    expect(src).toContain('<Suspense fallback={null}>')
    expect(src).toContain('preloadDialog')
    expect(src).toContain('CLOSE_ANIMATION_MS')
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
async function freshLazyDialog(options: { failNext?: boolean } = {}) {
  vi.resetModules()
  let calls = 0
  let failNext = options.failNext ?? false
  vi.doMock('./dialog-runtime', async () => {
    calls += 1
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
  return { ...module, calls: () => calls }
}

/** Свежий экземпляр шторки с подменённым тяжёлым чанком GrammarSheet; считать вызовы загрузчика. */
async function freshLazyGrammarSheet(options: { failNext?: boolean } = {}) {
  vi.resetModules()
  let calls = 0
  let failNext = options.failNext ?? false
  vi.doMock('@/components/GrammarSheet', async () => {
    calls += 1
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
  return { ...module, calls: () => calls }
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
})
