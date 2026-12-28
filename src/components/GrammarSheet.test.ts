// Фокус шторки грамматики: закрытие возвращает фокус на кнопку, открывшую шторку.
// Тяжёлый Radix Sheet в Node-шиммере не монтируется, поэтому ui/sheet подменён лёгкой
// реализацией того же контракта: при открытии фокус уходит внутрь шторки, Esc вызывает
// onOpenChange(false), при закрытии вызывается onCloseAutoFocus (без preventDefault — фокус в body).
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTestClients, mountClient } from './ui/test-dom'

interface FakeNodeLike {
  nodeName: string
  textContent: string
  parentNode: FakeNodeLike | null
  childNodes?: FakeNodeLike[]
  _listeners?: Map<string, Set<(event: unknown) => void>>
}

interface FakeDocumentLike {
  activeElement: FakeNodeLike
  body: FakeNodeLike
  documentElement: FakeNodeLike
}

function fakeDocument(): FakeDocumentLike {
  return (globalThis as unknown as { document: FakeDocumentLike }).document
}

/** Шиммер не реализует isConnected: смонтированный узел — тот, чья цепочка предков доходит до documentElement. */
function installIsConnected(): void {
  const doc = fakeDocument()
  const proto = Object.getPrototypeOf(doc.documentElement) as Record<string, unknown>
  if (Object.prototype.hasOwnProperty.call(proto, 'isConnected')) return
  const root = doc.documentElement
  Object.defineProperty(proto, 'isConnected', {
    configurable: true,
    get(this: FakeNodeLike): boolean {
      let node: FakeNodeLike | null = this
      while (node) {
        if (node === root) return true
        node = node.parentNode
      }
      return false
    },
  })
}

/** Подпись активного элемента: «BODY» или «ТЕГ:текст». */
function activeLabel(): string {
  const el = fakeDocument().activeElement
  return el.nodeName === 'BODY' ? 'BODY' : el.nodeName + ':' + el.textContent.trim()
}

/** Нажатие Esc в текущем фокусе: keydown всплывает к корню React, как в браузере. */
function pressEscape(): void {
  const target = fakeDocument().activeElement
  let root: FakeNodeLike | null = target
  while (root && !root._listeners?.has('keydown:false')) root = root.parentNode
  const listeners = root?._listeners?.get('keydown:false')
  if (!listeners) throw new Error('test: не найден корневой слушатель keydown')
  const event = {
    type: 'keydown',
    key: 'Escape',
    code: 'Escape',
    keyCode: 27,
    which: 27,
    charCode: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target,
    srcElement: target,
    currentTarget: root,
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
  }
  for (const listener of [...listeners]) listener(event)
}

/** Свежий экземпляр GrammarSheet с подменёнными зависимостями (i18n, data, примитивы, ui/sheet). */
async function freshGrammarSheet() {
  vi.resetModules()
  vi.doMock('@/app/i18n', () => ({
    useI18n: () => ({ lang: 'ru', t: (key: string) => key }),
  }))
  vi.doMock('@/app/data', () => ({
    dataClient: { grammar: async () => '' },
    useAsync: () => ({ data: '', loading: false, error: null, retry: () => {} }),
    useCourse: () => ({ grammar: [] }),
  }))
  vi.doMock('@/components/Markdown', () => ({ Markdown: () => null }))
  vi.doMock('@/components/ui/button', async () => {
    const React = await import('react')
    return {
      Button: ({ children, ...rest }: { children?: ReactNode } & Record<string, unknown>) =>
        React.createElement('button', rest, children),
    }
  })
  vi.doMock('@/components/ui/scroll-area', async () => {
    const React = await import('react')
    return {
      ScrollArea: ({ children }: { children?: ReactNode }) => React.createElement('div', null, children),
    }
  })
  vi.doMock('@/components/ui/skeleton', () => ({ Skeleton: () => null }))
  vi.doMock('@/components/ui/sheet', async () => {
    const React = await import('react')
    type ClosableEvent = { defaultPrevented: boolean; preventDefault: () => void }
    type SheetProps = {
      open?: boolean
      onOpenChange?: (open: boolean) => void
      children?: ReactNode
    }
    type ContentProps = {
      children?: ReactNode
      closeLabel?: string
      onCloseAutoFocus?: (event: ClosableEvent) => void
    }

    function firstButton(node: FakeNodeLike | null): { focus: () => void } | null {
      if (!node) return null
      if (node.nodeName === 'BUTTON') return node as unknown as { focus: () => void }
      for (const child of node.childNodes ?? []) {
        const found = firstButton(child)
        if (found) return found
      }
      return null
    }

    const Ctx = React.createContext<{ open: boolean; onOpenChange: (open: boolean) => void }>({
      open: false,
      onOpenChange: () => {},
    })

    function Sheet({ open, onOpenChange, children }: SheetProps) {
      const value = { open: !!open, onOpenChange: onOpenChange ?? (() => {}) }
      return React.createElement(Ctx.Provider, { value }, children)
    }

    function SheetContent({ children, closeLabel, onCloseAutoFocus }: ContentProps) {
      const { open, onOpenChange } = React.useContext(Ctx)
      const contentRef = React.useRef<FakeNodeLike | null>(null)
      const wasOpenRef = React.useRef(false)
      React.useEffect(() => {
        const wasOpen = wasOpenRef.current
        if (open && !wasOpen) {
          // Как Radix FocusScope: фокус переходит на первый табулируемый элемент шторки.
          firstButton(contentRef.current)?.focus()
        }
        if (!open && wasOpen) {
          // Как Radix FocusScope при размонтировании: спрашиваем onCloseAutoFocus,
          // а без preventDefault переводим фокус в body.
          const event: ClosableEvent = {
            defaultPrevented: false,
            preventDefault() {
              this.defaultPrevented = true
            },
          }
          onCloseAutoFocus?.(event)
          if (!event.defaultPrevented) {
            const doc = (globalThis as unknown as { document?: { body?: { focus?: () => void } } }).document
            doc?.body?.focus?.()
          }
        }
        wasOpenRef.current = open
      }, [open, onCloseAutoFocus])

      if (!open) return null
      return React.createElement(
        'div',
        {
          ref: contentRef,
          role: 'dialog',
          'data-testid': 'sheet-content',
          tabIndex: -1,
          onKeyDown: (event: { key: string }) => {
            if (event.key === 'Escape') onOpenChange(false)
          },
        },
        closeLabel ? React.createElement('button', { type: 'button' }, closeLabel) : null,
        children,
      )
    }

    const Simple = ({ children }: { children?: ReactNode }) => React.createElement('div', null, children)
    return { Sheet, SheetContent, SheetHeader: Simple, SheetTitle: Simple, SheetDescription: Simple }
  })
  const module = await import('./GrammarSheet')
  return { GrammarSheet: module.GrammarSheet }
}

describe('шторка грамматики: возврат фокуса на открывшую кнопку', () => {
  afterEach(async () => {
    await cleanupTestClients()
    vi.restoreAllMocks()
  })

  it('повторное открытие с другой кнопки до размонтирования возвращает фокус на последнюю нажавшую; Esc закрывает и не оставляет фокус в body', async () => {
    const { GrammarSheet } = await freshGrammarSheet()
    const client = await mountClient()
    installIsConnected()
    const React = client.React
    const create = React.createElement

    // Как Session: grammarId хранится в состоянии, шторка остаётся смонтированной и при null
    // (в приложении — 320 мс анимации закрытия), поэтому повторное открытие идёт без перемонтирования.
    function Harness() {
      const [grammarId, setGrammarId] = React.useState<string | null>(null)
      return create(
        'div',
        null,
        create('button', { type: 'button', onClick: () => setGrammarId('a1') }, 'Грамматика'),
        create('button', { type: 'button', onClick: () => setGrammarId('b1') }, 'См. раздел'),
        create(GrammarSheet, { grammarId, onClose: () => setGrammarId(null) }),
      )
    }

    await client.render(create(Harness))
    expect(activeLabel(), 'до открытия фокус ни на одной кнопке').toBe('BODY')

    // 1-е открытие — кнопка «Грамматика» в шапке (клик в браузере сначала фокусирует кнопку).
    await client.focus('Грамматика')
    await client.clickButton('Грамматика')
    expect(client.hasTestId('sheet-content'), 'шторка открылась').toBe(true)
    expect(activeLabel(), 'при открытии фокус внутри шторки').toBe('BUTTON:common.close')

    // Открытая шторка перерисовывается (например, пришли данные раздела): фокус уже внутри неё,
    // и это не должно перезаписывать запомненную кнопку-открывашку.
    await client.render(create(Harness))
    expect(client.hasTestId('sheet-content'), 'шторка осталась открыта после перерисовки').toBe(true)
    expect(activeLabel(), 'перерисовка не перехватывает фокус').toBe('BUTTON:common.close')

    // Esc закрывает шторку и возвращает фокус на нажавшую кнопку, а не в body.
    await client.act(async () => {
      pressEscape()
    })
    expect(client.hasTestId('sheet-content'), 'Esc закрыл шторку').toBe(false)
    expect(activeLabel(), 'фокус вернулся на «Грамматика», не ушёл в body').toBe('BUTTON:Грамматика')

    // 2-е открытие — другая кнопка «См. раздел», шторка ещё не размонтирована после закрытия.
    await client.focus('См. раздел')
    await client.clickButton('См. раздел')
    expect(client.hasTestId('sheet-content'), 'шторка открылась повторно').toBe(true)
    // Куда именно Radix ставит фокус при быстром повторном открытии (внутрь шторки или на
    // триггер), зависит от его FocusScope: мок фокусирует первый элемент шторки, реальный
    // Radix оставляет фокус на триггере. Общее для обоих — фокус не уходит в body.
    expect(activeLabel(), 'при повторном открытии фокус не уходит в body').not.toBe('BODY')

    await client.render(create(Harness))
    expect(client.hasTestId('sheet-content'), 'шторка осталась открыта после перерисовки').toBe(true)

    await client.act(async () => {
      pressEscape()
    })
    expect(client.hasTestId('sheet-content'), 'Esc снова закрыл шторку').toBe(false)
    expect(activeLabel(), 'фокус вернулся на последнюю нажавшую кнопку «См. раздел»').toBe('BUTTON:См. раздел')
  })
})
