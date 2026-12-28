// Минимальный DOM-шиммер для клиентских поведенческих тестов ленивых диалогов.
// jsdom/happy-dom в зависимостях нет, поэтому react-dom/client монтируется в этот набор узлов,
// а клики доставляются через делегированный слушатель корневого контейнера.
import type { ReactNode } from 'react'
import type * as ReactModule from 'react'

type Listener = (event: SimulatedEvent) => void

interface SimulatedEvent {
  type: string
  target: FakeElement
  srcElement: FakeElement
  currentTarget: FakeElement
  relatedTarget: FakeNode | null
  bubbles: boolean
  cancelable: boolean
  defaultPrevented: boolean
  eventPhase: number
  isTrusted: boolean
  timeStamp: number
  preventDefault(): void
  stopPropagation(): void
  stopImmediatePropagation(): void
  persist(): void
}

class FakeStyle {
  private props = new Map<string, string>()
  setProperty(name: string, value: string): void {
    this.props.set(name, String(value))
  }
  removeProperty(name: string): void {
    this.props.delete(name)
  }
  get cssText(): string {
    return [...this.props].map(([key, value]) => key + ':' + value).join(';')
  }
  set cssText(value: string) {
    // Как в браузере: присваивание cssText заменяет все объявления разобранными из строки.
    this.props.clear()
    for (const chunk of String(value).split(';')) {
      const text = chunk.trim()
      if (!text) continue
      const colon = text.indexOf(':')
      if (colon <= 0) continue
      const name = text.slice(0, colon).trim()
      const val = text.slice(colon + 1).trim()
      if (name && val) this.props.set(name, val)
    }
  }
}

class FakeNode {
  nodeType: number
  nodeName: string
  ownerDocument: FakeDocument | null
  parentNode: FakeNode | null = null
  childNodes: FakeNode[] = []

  constructor(nodeType: number, nodeName: string, ownerDocument: FakeDocument | null) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.ownerDocument = ownerDocument
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }
  get nextSibling(): FakeNode | null {
    const parent = this.parentNode
    if (!parent) return null
    const index = parent.childNodes.indexOf(this)
    return parent.childNodes[index + 1] ?? null
  }
  get previousSibling(): FakeNode | null {
    const parent = this.parentNode
    if (!parent) return null
    const index = parent.childNodes.indexOf(this)
    return index > 0 ? parent.childNodes[index - 1] : null
  }
  appendChild(child: FakeNode): FakeNode {
    return this.insertBefore(child, null)
  }
  insertBefore(child: FakeNode, before: FakeNode | null): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    if (before == null) {
      this.childNodes.push(child)
    } else {
      const index = this.childNodes.indexOf(before)
      if (index < 0) this.childNodes.push(child)
      else this.childNodes.splice(index, 0, child)
    }
    // Журнал вставок: тесты проверяют, что индикатор роли status не появлялся даже на кадр.
    if (this.ownerDocument && this.ownerDocument.onInsert) this.ownerDocument.onInsert(child)
    return child
  }
  removeChild(child: FakeNode): FakeNode {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) {
      this.childNodes.splice(index, 1)
      child.parentNode = null
    }
    return child
  }
  contains(other: FakeNode | null): boolean {
    let node: FakeNode | null = other
    while (node) {
      if (node === this) return true
      node = node.parentNode
    }
    return false
  }
  get textContent(): string {
    if (this.nodeType === 3 || this.nodeType === 8) return (this as unknown as FakeText).data
    let out = ''
    for (const child of this.childNodes) {
      if (child.nodeType !== 8) out += child.textContent
    }
    return out
  }
  set textContent(value: string) {
    if (this.nodeType === 3 || this.nodeType === 8) {
      ;(this as unknown as FakeText).data = String(value)
      return
    }
    for (const child of this.childNodes) child.parentNode = null
    this.childNodes = []
    if (value !== '' && value != null) this.appendChild(new FakeText(String(value), this.ownerDocument))
  }
}

class FakeText extends FakeNode {
  data: string
  constructor(data: string, doc: FakeDocument | null) {
    super(3, '#text', doc)
    this.data = data
  }
  get nodeValue(): string {
    return this.data
  }
  set nodeValue(value: string) {
    this.data = String(value)
  }
  get length(): number {
    return this.data.length
  }
}

class FakeComment extends FakeNode {
  data: string
  constructor(data: string, doc: FakeDocument | null) {
    super(8, '#comment', doc)
    this.data = data
  }
  get nodeValue(): string {
    return this.data
  }
  set nodeValue(value: string) {
    this.data = String(value)
  }
}

class FakeElement extends FakeNode {
  tagName: string
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  attributes = new Map<string, string>()
  style = new FakeStyle()
  className = ''
  id = ''
  _listeners = new Map<string, Set<Listener>>()

  constructor(tag: string, doc: FakeDocument) {
    super(1, String(tag).toUpperCase(), doc)
    this.tagName = this.nodeName
  }
  setAttribute(name: string, value: string): void {
    const key = String(name)
    const text = String(value)
    this.attributes.set(key, text)
    if (key === 'id') this.id = text
    if (key === 'class') this.className = text
  }
  setAttributeNS(_namespace: string, name: string, value: string): void {
    this.setAttribute(name, value)
  }
  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? (this.attributes.get(name) as string) : null
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }
  addEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }): void {
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture)
    const key = type + ':' + capture
    let set = this._listeners.get(key)
    if (!set) {
      set = new Set<Listener>()
      this._listeners.set(key, set)
    }
    set.add(listener)
  }
  removeEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }): void {
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture)
    const set = this._listeners.get(type + ':' + capture)
    if (set) set.delete(listener)
  }
  getBoundingClientRect(): { x: number; y: number; width: number; height: number; top: number; left: number; right: number; bottom: number } {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this
  }
  blur(): void {}
}

class FakeDocument extends FakeNode {
  documentElement: FakeElement
  head: FakeElement
  body: FakeElement
  activeElement: FakeElement
  defaultView: Record<string, unknown> | null = null
  readyState = 'complete'
  /** Уведомление о вставке узла в дерево документа (тесты ловят мимолётные вставки). */
  onInsert: ((node: FakeNode) => void) | null = null

  constructor() {
    super(9, '#document', null)
    this.documentElement = new FakeElement('html', this)
    this.head = new FakeElement('head', this)
    this.body = new FakeElement('body', this)
    this.documentElement.appendChild(this.head)
    this.documentElement.appendChild(this.body)
    this.activeElement = this.body
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this)
  }
  createElementNS(_namespace: string, tag: string): FakeElement {
    return new FakeElement(tag, this)
  }
  createTextNode(text: string): FakeText {
    return new FakeText(String(text), this)
  }
  createComment(text: string): FakeComment {
    return new FakeComment(String(text), this)
  }
  getElementById(id: string): FakeElement | null {
    return findElement(this, (element) => element.getAttribute('id') === id)
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

function findElement(root: FakeNode, predicate: (element: FakeElement) => boolean): FakeElement | null {
  if (root instanceof FakeElement && predicate(root)) return root
  for (const child of root.childNodes) {
    const found = findElement(child, predicate)
    if (found) return found
  }
  return null
}

let installed = false
let activeDocument: FakeDocument | null = null
const insertWatchers = new Set<(node: FakeNode) => void>()

/** Устанавливает глобальные window/document и классы узлов; повторный вызов ничего не меняет. */
export function installTestDom(): void {
  if (installed) return
  installed = true
  const doc = new FakeDocument()
  const win: Record<string, unknown> = {
    document: doc,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle() {
      return { getPropertyValue: () => '', display: 'block' }
    },
    navigator: { userAgent: 'node' },
    // Делегируем в globalThis динамически: vi.useFakeTimers подменяет именно globalThis.setTimeout.
    setTimeout: (handler: (...args: unknown[]) => void, timeout?: number, ...args: unknown[]) =>
      (globalThis as unknown as { setTimeout: (h: (...a: unknown[]) => void, t?: number, ...rest: unknown[]) => unknown }).setTimeout(handler, timeout, ...args),
    clearTimeout: (id: unknown) => (globalThis as unknown as { clearTimeout: (handle: unknown) => void }).clearTimeout(id),
    requestAnimationFrame: (callback: (time: number) => void) =>
      (globalThis as unknown as { setTimeout: (h: () => void, t?: number) => unknown }).setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (id: unknown) => (globalThis as unknown as { clearTimeout: (handle: unknown) => void }).clearTimeout(id),
    performance: globalThis.performance,
    location: { href: 'http://localhost/', reload() {} },
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class FakeIFrame extends FakeElement {},
    SVGElement: class FakeSVGElement extends FakeElement {},
    Text: FakeText,
    Comment: FakeComment,
  }
  doc.defaultView = win
  doc.onInsert = (node) => {
    for (const watcher of [...insertWatchers]) watcher(node)
  }
  const scope = globalThis as unknown as Record<string, unknown>
  scope.window = win
  scope.document = doc
  scope.Node = FakeNode
  scope.Element = FakeElement
  scope.HTMLElement = FakeElement
  scope.HTMLIFrameElement = win.HTMLIFrameElement
  scope.SVGElement = win.SVGElement
  scope.Text = FakeText
  scope.Comment = FakeComment
  scope.IS_REACT_ACT_ENVIRONMENT = true
  activeDocument = doc
}

export interface TestClient {
  React: typeof ReactModule
  act<T>(callback: () => T | Promise<T>): Promise<T>
  render(element: ReactNode): Promise<void>
  clickButton(label: string): Promise<void>
  /** Наведение указателя на кнопку: pointerover → onPointerEnter. */
  pointerEnter(label: string): Promise<void>
  /** Фокус на кнопке: focusin → onFocus (без реального focus-события). */
  focus(label: string): Promise<void>
  /** Касание кнопки: touchstart → onTouchStart. */
  touchStart(label: string): Promise<void>
  /** Метка журнала вставок узлов: роли, вставленные после неё, — ролиInsertedSince. */
  insertMark(): number
  /** Роли элементов, вставленных в DOM после метки (включая мимолётные за один коммит). */
  rolesInsertedSince(mark: number): string[]
  hasButton(label: string): boolean
  hasTestId(testId: string): boolean
  hasRole(role: string): boolean
  hasAttribute(name: string, value: string): boolean
  text(): string
  /** Ждёт условие, прокручивая act и настоящие таймеры (только без vi.useFakeTimers). */
  waitFor(predicate: () => boolean, timeoutMs?: number): Promise<boolean>
  /** Даёт React и промисам отработать ms миллисекунд (только без vi.useFakeTimers). */
  settle(ms?: number): Promise<void>
  unmount(): Promise<void>
}

const clients = new Set<TestClient>()

/** Размонтирует все клиенты, созданные mountClient (для afterEach). */
export async function cleanupTestClients(): Promise<void> {
  for (const client of [...clients]) await client.unmount()
}

function findButton(root: FakeNode, label: string): FakeElement | null {
  const exact = findElement(root, (element) => element.nodeName === 'BUTTON' && element.textContent.trim() === label)
  if (exact) return exact
  return findElement(root, (element) => element.nodeName === 'BUTTON' && element.textContent.includes(label))
}

/** Монтирует react-dom/client в шиммер и возвращает управление рендером, кликами и проверками. */
export async function mountClient(): Promise<TestClient> {
  installTestDom()
  const doc = activeDocument
  if (!doc) throw new Error('test-dom: документ не установлен')
  const React = (await import('react')) as typeof ReactModule
  const { createRoot } = await import('react-dom/client')
  const container = doc.createElement('div')
  doc.body.appendChild(container)
  const root = createRoot(container as unknown as Element)
  const act = React.act as <T>(callback: () => T | Promise<T>) => Promise<T>

  function dispatch(target: FakeElement, type: string, extra: Record<string, unknown> = {}): void {
    const listeners = container._listeners.get(type + ':false')
    if (!listeners || listeners.size === 0) {
      throw new Error('test-dom: у корня нет слушателей ' + type + ' — React не смонтировался')
    }
    const event: SimulatedEvent = {
      type,
      target,
      srcElement: target,
      currentTarget: container,
      relatedTarget: null,
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      eventPhase: 3,
      isTrusted: true,
      timeStamp: Date.now(),
      preventDefault() {
        this.defaultPrevented = true
      },
      stopPropagation() {},
      stopImmediatePropagation() {},
      persist() {},
      ...extra,
    }
    for (const listener of [...listeners]) listener(event)
  }

  function requireButton(label: string): FakeElement {
    const target = findButton(container, label)
    if (!target) throw new Error('test-dom: кнопка «' + label + '» не найдена; текст: ' + container.textContent)
    return target
  }

  async function render(element: ReactNode): Promise<void> {
    await act(async () => {
      root.render(element)
    })
  }

  async function clickButton(label: string): Promise<void> {
    const target = requireButton(label)
    await act(async () => {
      dispatch(target, 'click')
    })
  }

  async function pointerEnter(label: string): Promise<void> {
    const target = requireButton(label)
    await act(async () => {
      // React синтезирует onPointerEnter из pointerover с пустым relatedTarget.
      dispatch(target, 'pointerover', { relatedTarget: null })
    })
  }

  async function focus(label: string): Promise<void> {
    const target = requireButton(label)
    await act(async () => {
      target.focus()
      dispatch(target, 'focusin', { relatedTarget: null })
    })
  }

  async function touchStart(label: string): Promise<void> {
    const target = requireButton(label)
    await act(async () => {
      dispatch(target, 'touchstart', { touches: [], changedTouches: [] })
    })
  }

  async function settle(ms = 25): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })
  }

  async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<boolean> {
    const started = Date.now()
    for (;;) {
      if (predicate()) return true
      if (Date.now() - started > timeoutMs) return false
      await settle(5)
    }
  }

  // Журнал вставок: роли элементов, попавших в DOM (ловит индикатор, мелькнувший на один коммит).
  const insertedRoles: string[] = []
  const watcher = (node: FakeNode): void => {
    if (!(node instanceof FakeElement)) return
    const role = node.getAttribute('role')
    if (role) insertedRoles.push(role)
  }
  insertWatchers.add(watcher)

  let unmounted = false
  async function unmount(): Promise<void> {
    if (unmounted) return
    unmounted = true
    clients.delete(client)
    insertWatchers.delete(watcher)
    await act(async () => {
      root.unmount()
    })
    if (container.parentNode) container.parentNode.removeChild(container)
  }

  const client: TestClient = {
    React,
    act,
    render,
    clickButton,
    pointerEnter,
    focus,
    touchStart,
    insertMark: () => insertedRoles.length,
    rolesInsertedSince: (mark) => insertedRoles.slice(mark),
    hasButton: (label) => findButton(container, label) !== null,
    hasTestId: (testId) => findElement(container, (element) => element.getAttribute('data-testid') === testId) !== null,
    hasRole: (role) => findElement(container, (element) => element.getAttribute('role') === role) !== null,
    hasAttribute: (name, value) => findElement(container, (element) => element.getAttribute(name) === value) !== null,
    text: () => container.textContent,
    waitFor,
    settle,
    unmount,
  }
  clients.add(client)
  return client
}
