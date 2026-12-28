// Страж ленивой загрузки диалогов: Radix Dialog не попадает в главный чанк и чанки маршрутов,
// а его чанк запрашивается только при открытии. Поведенческие проверки идут через SSR (Node).
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { createElement as h, type ReactElement, type ReactNode } from 'react'
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'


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

const sourceCache = new Map<string, string>()
const importCache = new Map<string, { spec: string; resolved: string | null }[]>()

function sourceOf(file: string): string {
  let source = sourceCache.get(file)
  if (source === undefined) {
    source = readFileSync(file, 'utf8')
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

    const wrapper = readFileSync(path.join(ROOT, 'src/components/ui/lazy-grammar-sheet.tsx'), 'utf8')
    expect(wrapper).toContain("import('@/components/GrammarSheet')")
    expect(wrapper).toContain('grammarId')
    expect(wrapper).toContain('<LazyBoundary')
    expect(wrapper).toContain('onError={handleLoadError}')
  })

  it('лёгкая обёртка диалога импортирует тяжёлый рантайм динамически и содержит локальную границу ошибок', () => {
    const src = readFileSync(path.join(ROOT, 'src/components/ui/lazy-dialog.tsx'), 'utf8')
    expect(src).toContain("import('./dialog-runtime')")
    expect(staticImports(path.join(ROOT, 'src/components/ui/lazy-dialog.tsx')).some((item) => item.resolved === DIALOG)).toBe(false)
    expect(src).toContain('<LazyBoundary')
    expect(src).toContain('<Suspense fallback={null}>')
    expect(src).toContain('preloadDialog')
    expect(src).toContain('CLOSE_ANIMATION_MS')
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

describe('поведение: чанк диалога не запрашивается закрытым и запрашивается после открытия', () => {
  it('закрытый диалог не загружает чанк и ничего не рендерит; открытый — загружает и показывает содержимое', async () => {
    const { Dialog, calls } = await freshLazyDialog()
    const closed = renderToStaticMarkup(h(Dialog, { open: false, onOpenChange: () => {} }, h('span', null, 'тело')))
    expect(closed).toBe('')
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
