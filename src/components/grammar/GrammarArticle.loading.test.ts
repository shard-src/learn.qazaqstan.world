// Стража W14-06 (L4 ревью #149): загрузочное состояние статьи грамматики.
// Пагинация (nav) не появляется, пока статья не отрисована целиком:
// - при загрузке данных (loading) nav нет;
// - при данных и теле статьи, которое ещё показывает внутренний скелетон Markdown
//   ([role="status"]), nav нет; после исчезновения скелетона nav появляется с prev/next;
// - при смене раздела или языка готовность тела сбрасывается и nav снова скрыт;
// - при повторной загрузке с прежними данными (loading при data) nav нет;
// - в ошибке загрузки nav нет (известная граница review-w14-05 / L1).
// Markdown грузит marked отдельным чанком и в Node-шиммере ведёт себя иначе, поэтому модуль
// подменён честным управляемым моком: он показывает [role="status"], пока тело не готово,
// и снимает его по команде теста. Остальные компоненты (GrammarHead, Link, Button, Skeleton)
// настоящие; DOM-шиммер test-dom дополнен в этом тесте только querySelector('[role="status"]')
// и минимальным MutationObserver поверх мутаций шиммера (в продукте они есть в браузере).
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { cleanupTestClients, mountClient, type TestClient } from '@/components/ui/test-dom'
import type { GrammarRef, Lang } from '@/lib/types'
import { GrammarArticle } from './GrammarArticle'
import type { GrammarNeighbour } from './list'

const state = vi.hoisted(() => ({
  async: { data: null as string | null, loading: false, error: false, retry: () => {} },
  mdReady: false,
  mdListeners: new Set<() => void>(),
}))

vi.mock('@/app/data', () => ({
  dataClient: { grammar: vi.fn() },
  useAsync: () => state.async,
}))

vi.mock('@/components/Markdown', async () => {
  const React = await import('react')
  return {
    Markdown: ({ text }: { text?: string }) => {
      const [, force] = React.useReducer((n: number) => n + 1, 0)
      React.useEffect(() => {
        const listener = () => force()
        state.mdListeners.add(listener)
        return () => {
          state.mdListeners.delete(listener)
        }
      }, [])
      if (!state.mdReady) {
        return React.createElement(
          'div',
          { role: 'status' },
          React.createElement('span', null, 'body-skeleton'),
        )
      }
      return React.createElement(
        'div',
        { 'data-body-ready': 'true' },
        React.createElement('strong', null, text ?? ''),
      )
    },
  }
})

interface FakeEl {
  nodeType: number
  nodeName: string
  childNodes: FakeEl[]
  parentNode: FakeEl | null
  getAttribute(name: string): string | null
  contains?(node: FakeEl | null): boolean
  textContent: string
}

interface ObserverEntry {
  callback: () => void
  target: FakeEl
  active: boolean
}

function fakeBody(): FakeEl {
  return (globalThis as unknown as { document: { body: FakeEl } }).document.body
}

function installDomSupport(): void {
  const g = globalThis as unknown as Record<string, unknown>
  if (g.__w1406Dom) return
  g.__w1406Dom = true
  const body = fakeBody()
  const elementProto = Object.getPrototypeOf(body) as Record<string, unknown>
  const nodeProto = Object.getPrototypeOf(elementProto) as Record<string, unknown>
  const observers: ObserverEntry[] = []
  const pending: FakeEl[] = []
  let scheduled = false

  const within = (root: FakeEl, node: FakeEl | null): boolean => {
    let current = node
    while (current) {
      if (current === root) return true
      current = current.parentNode
    }
    return false
  }

  const flush = () => {
    scheduled = false
    const targets = pending.splice(0)
    for (const observer of [...observers]) {
      if (!observer.active) continue
      if (targets.some((target) => target === observer.target || within(observer.target, target))) {
        observer.callback()
      }
    }
  }

  const schedule = () => {
    if (scheduled) return
    scheduled = true
    Promise.resolve().then(flush)
  }

  const findStatus = (root: FakeEl): FakeEl | null => {
    for (const child of root.childNodes ?? []) {
      if (child.nodeType === 1) {
        if (child.getAttribute('role') === 'status') return child
        const deep = findStatus(child)
        if (deep) return deep
      }
    }
    return null
  }

  if (!elementProto.querySelector) {
    Object.defineProperty(elementProto, 'querySelector', {
      configurable: true,
      writable: true,
      value(this: FakeEl, selector: string): FakeEl | null {
        if (selector !== '[role="status"]') {
          throw new Error('test: querySelector поддерживает только [role="status"], получено ' + selector)
        }
        return findStatus(this)
      },
    })
  }

  for (const method of ['appendChild', 'insertBefore', 'removeChild'] as const) {
    const original = nodeProto[method] as ((this: FakeEl, ...args: unknown[]) => unknown) | undefined
    if (typeof original !== 'function') throw new Error('test: в шиммере нет метода ' + method)
    nodeProto[method] = function wrapped(this: FakeEl, ...args: unknown[]): unknown {
      const result = original.apply(this, args)
      pending.push(this)
      schedule()
      return result
    }
  }

  class TestMutationObserver {
    private entry: ObserverEntry | null = null
    private callback: () => void
    constructor(callback: () => void) {
      this.callback = callback
    }
    observe(target: FakeEl): void {
      const entry: ObserverEntry = { callback: this.callback, target, active: true }
      this.entry = entry
      observers.push(entry)
    }
    disconnect(): void {
      if (this.entry) this.entry.active = false
    }
  }
  g.MutationObserver = TestMutationObserver
  const win = (g.window as Record<string, unknown> | undefined) ?? undefined
  if (win) win.MutationObserver = TestMutationObserver
}

function allElements(root: FakeEl): FakeEl[] {
  const out: FakeEl[] = []
  const visit = (node: FakeEl) => {
    for (const child of node.childNodes ?? []) {
      if (child.nodeType === 1) {
        out.push(child)
        visit(child)
      }
    }
  }
  visit(root)
  return out
}

function find(root: FakeEl, predicate: (el: FakeEl) => boolean): FakeEl | null {
  return allElements(root).find(predicate) ?? null
}

function navs(): FakeEl[] {
  return allElements(fakeBody()).filter((el) => el.nodeName === 'NAV')
}

function navLinks(): string[] {
  const nav = navs()[0]
  if (!nav) return []
  return allElements(nav)
    .filter((el) => el.nodeName === 'A')
    .map((el) => el.getAttribute('href') ?? '')
}

function skeletonEls(): FakeEl[] {
  return allElements(fakeBody()).filter((el) => el.getAttribute('data-slot') === 'skeleton')
}

function grammarRef(id: string, ru: string): GrammarRef {
  return { id, kk: 'Кітап', title: { ru, en: ru + ' EN' }, level: 'a1' }
}

const ALPHA = grammarRef('alpha', 'Альфа')
const BETA = grammarRef('beta', 'Бета')
const GAMMA = grammarRef('gamma', 'Гамма')

function neighbour(section: GrammarRef, number: number): GrammarNeighbour {
  return { section, number }
}

function propsFor(section: GrammarRef, prev: GrammarNeighbour | null, next: GrammarNeighbour | null) {
  return { section, number: 2, categories: [], prev, next, onBack: () => {} }
}

function view(lang: Lang, props: ReturnType<typeof propsFor>) {
  return createElement(I18nProvider, { lang, children: createElement(GrammarArticle, props) })
}

async function readyClient(): Promise<TestClient> {
  const client = await mountClient()
  installDomSupport()
  return client
}

/** Команда моку Markdown: тело статьи отрисовано / снова показывает внутренний скелетон. */
async function setMarkdownReady(client: TestClient, ready: boolean): Promise<void> {
  await client.act(async () => {
    state.mdReady = ready
    for (const listener of [...state.mdListeners]) listener()
    await Promise.resolve()
  })
  await client.settle(5)
}

afterEach(async () => {
  await cleanupTestClients()
  state.mdReady = false
  state.async = { data: null, loading: false, error: false, retry: () => {} }
})

describe('стража W14-06: статья грамматики не показывает пагинацию до готовности тела', () => {
  it('при загрузке данных пагинации нет, а скелетоны статьи помечены aria-hidden', async () => {
    state.async = { data: null, loading: true, error: false, retry: () => {} }
    const client = await readyClient()
    await client.render(view('ru', propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))))
    expect(navs()).toEqual([])
    const skeletons = skeletonEls()
    expect(skeletons.length).toBeGreaterThanOrEqual(1)
    for (const skeleton of skeletons) {
      expect(skeleton.getAttribute('aria-hidden'), 'скелетон загрузки статьи должен быть скрыт от скринридера').toBe('true')
    }
    const status = find(fakeBody(), (el) => el.getAttribute('role') === 'status')
    expect(status).not.toBeNull()
  })

  it('данные есть, но тело статьи ещё в скелетоне Markdown — пагинации нет; после отрисовки появляются обе ссылки', async () => {
    state.async = { data: 'Текст раздела', loading: false, error: false, retry: () => {} }
    state.mdReady = false
    const client = await readyClient()
    await client.render(view('ru', propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))))
    expect(navs()).toEqual([])
    await setMarkdownReady(client, true)
    expect(navs().length).toBe(1)
    const hrefs = navLinks()
    expect(hrefs.length).toBe(2)
    expect(hrefs).toEqual(expect.arrayContaining(['#/grammar/alpha', '#/grammar/gamma']))
  })

  it('без соседей пагинация не появляется даже у готовой статьи', async () => {
    state.async = { data: 'Текст раздела', loading: false, error: false, retry: () => {} }
    state.mdReady = true
    const client = await readyClient()
    await client.render(view('ru', propsFor(BETA, null, null)))
    await client.settle(5)
    expect(navs()).toEqual([])
  })

  it('смена раздела сбрасывает готовность тела: пагинация скрыта, пока не отрисован новый раздел', async () => {
    state.async = { data: 'Текст Альфа', loading: false, error: false, retry: () => {} }
    state.mdReady = true
    const client = await readyClient()
    await client.render(view('ru', propsFor(ALPHA, null, neighbour(BETA, 2))))
    await client.settle(5)
    expect(navs().length).toBe(1)

    await setMarkdownReady(client, false)
    state.async = { data: 'Текст Бета', loading: false, error: false, retry: () => {} }
    await client.render(view('ru', propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))))
    expect(navs()).toEqual([])

    await setMarkdownReady(client, true)
    expect(navs().length).toBe(1)
    expect(navLinks()).toEqual(expect.arrayContaining(['#/grammar/alpha', '#/grammar/gamma']))
  })

  it('смена языка сбрасывает готовность тела: пагинация скрыта, пока не отрисована новая локаль', async () => {
    state.async = { data: 'Текст раздела', loading: false, error: false, retry: () => {} }
    state.mdReady = true
    const client = await readyClient()
    const props = propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))
    await client.render(view('ru', props))
    await client.settle(5)
    expect(navs().length).toBe(1)

    await setMarkdownReady(client, false)
    state.async = { data: 'Section text', loading: false, error: false, retry: () => {} }
    await client.render(view('en', props))
    expect(navs()).toEqual([])

    await setMarkdownReady(client, true)
    expect(navs().length).toBe(1)
    expect(navLinks()).toEqual(expect.arrayContaining(['#/grammar/alpha', '#/grammar/gamma']))
  })

  it('повторная загрузка с прежними данными (loading при data) скрывает пагинацию', async () => {
    state.async = { data: 'Текст раздела', loading: false, error: false, retry: () => {} }
    state.mdReady = true
    const client = await readyClient()
    const props = propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))
    await client.render(view('ru', props))
    await client.settle(5)
    expect(navs().length).toBe(1)

    // useAsync сохраняет прежние данные при повторной загрузке (loading: true, data остаётся).
    state.async = { data: 'Текст раздела', loading: true, error: false, retry: () => {} }
    await client.render(view('ru', props))
    expect(navs()).toEqual([])
  })

  it('в ошибке загрузки пагинации нет', async () => {
    state.async = { data: null, loading: false, error: true, retry: () => {} }
    const client = await readyClient()
    await client.render(view('ru', propsFor(BETA, neighbour(ALPHA, 1), neighbour(GAMMA, 3))))
    expect(client.hasButton(translate('ru', 'common.retry'))).toBe(true)
    expect(navs()).toEqual([])
  })
})
