import { createElement as h, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { cleanupTestClients, mountClient } from '@/components/ui/test-dom'
import type { Lang } from '@/lib/types'
import type { PracticeMode } from '@/lib/tasks'
import { MODES, PracticeModes } from './Practice'

const QUICK_MINUTES = 3

interface FakeEl {
  nodeName: string
  childNodes: FakeEl[]
  textContent: string
  parentNode?: FakeEl | null
  getAttribute?(name: string): string | null
}

const body = () => (globalThis as unknown as { document: { body: FakeEl } }).document.body
const attr = (el: FakeEl, name: string) => (el.getAttribute ? el.getAttribute(name) : null)

function all(root: FakeEl, predicate: (el: FakeEl) => boolean): FakeEl[] {
  const found: FakeEl[] = []
  const visit = (node: FakeEl) => {
    if (predicate(node)) found.push(node)
    for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return found
}

const classesOf = (el: FakeEl) => (attr(el, 'class') ?? '').split(/\s+/).filter(Boolean)
const checkIcons = (root: FakeEl) => all(root, (el) => (attr(el, 'class') ?? '').includes('lucide-check'))

/** Утилиты, которые скрывают элемент на какой-либо ширине или визуально. */
const HIDING_UTILITIES = ['hidden', 'sr-only', 'invisible', 'opacity-0']

/** Проверяет токен класса без привязки к брейкпоинту: hidden, sm:hidden, md:hidden, max-md:hidden, lg:sr-only и т. п. */
function isHidingToken(token: string): boolean {
  const utility = (token.split(':').pop() ?? '').replace(/^!|!$/g, '')
  if (HIDING_UTILITIES.includes(utility)) return true
  return /\[(?:display\s*:\s*none|opacity\s*:\s*0(?:%|px)?)\]/.test(token)
}

/** Базовый display-токен: описание не должно быть inline (тогда не работают отступы и переносы). */
const hasBaseDisplay = (tokens: string[]) => tokens.includes('block') || tokens.includes('flex')

/** Скрывающие классы у самого описания и у всех его предков (вплоть до контейнера документа). */
function hidingTokensInChain(el: FakeEl): string[] {
  const found: string[] = []
  let current: FakeEl | null | undefined = el
  while (current) {
    for (const token of classesOf(current)) {
      if (isHidingToken(token)) found.push(token)
    }
    current = current.parentNode
  }
  return found
}

function Harness({ initial }: { initial: PracticeMode }) {
  const [mode, setMode] = useState<PracticeMode>(initial)
  return h(PracticeModes, { mode, onSelect: setMode, quickMinutes: QUICK_MINUTES })
}

afterEach(async () => {
  await cleanupTestClients()
})

async function mount(lang: Lang = 'ru') {
  const client = await mountClient()
  await client.render(h(I18nProvider, { lang, children: h(Harness, { initial: 'mix' }) }))
  const buttons = () => all(body(), (el) => el.nodeName === 'BUTTON')
  const buttonFor = (id: PracticeMode, language: Lang = lang) => {
    const name = translate(language, `practice.mode.${id}`)
    return buttons().find((button) => button.textContent.startsWith(name))
  }
  return { client, buttons, buttonFor }
}

describe('тренажёр: список режимов на мобильном', () => {
  it('у всех 10 режимов описание есть в разметке и не скрыто классом hidden', async () => {
    const { buttons } = await mount('ru')
    expect(buttons()).toHaveLength(MODES.length)
    expect(MODES).toHaveLength(10)
    for (const { id } of MODES) {
      const name = translate('ru', `practice.mode.${id}`)
      const desc = translate('ru', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttons().find((el) => el.textContent.startsWith(name))
      expect(button, 'кнопка режима ' + id).toBeDefined()
      expect(button?.textContent, 'описание режима ' + id).toContain(desc)
      const descEl = all(button as FakeEl, (el) => el.textContent === desc)[0]
      expect(descEl, 'элемент описания режима ' + id).toBeDefined()
      const cls = classesOf(descEl as FakeEl)
      expect(cls, 'классы описания ' + id).toEqual(expect.arrayContaining(['mt-1', 'block', 'text-caption', 'text-muted-foreground']))
      expect(cls, 'описание не скрыто на мобильном: ' + id).not.toContain('hidden')
      expect(cls, 'описание не показывается только с sm: ' + id).not.toContain('sm:block')
    }
  })

  it('описание каждого из 10 режимов видимо на всех ширинах: без скрывающих классов и с block/flex', async () => {
    const { buttons } = await mount('ru')
    expect(buttons()).toHaveLength(MODES.length)
    expect(MODES).toHaveLength(10)
    for (const { id } of MODES) {
      const name = translate('ru', `practice.mode.${id}`)
      const desc = translate('ru', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttons().find((el) => el.textContent.startsWith(name)) as FakeEl
      expect(button, 'кнопка режима ' + id).toBeDefined()
      const descEl = all(button, (el) => el.textContent === desc)[0]
      expect(descEl, 'элемент описания режима ' + id).toBeDefined()
      const tokens = classesOf(descEl as FakeEl)
      expect(
        tokens.filter(isHidingToken),
        `описание режима ${id} не должно скрываться ни на одной ширине: ${tokens.join(' ')}`,
      ).toEqual([])
      expect(
        hasBaseDisplay(tokens),
        `описание режима ${id} должно иметь block или flex: ${tokens.join(' ')}`,
      ).toBe(true)
      expect(
        hidingTokensInChain(descEl as FakeEl),
        `предки описания режима ${id} не должны содержать скрывающих классов: ${tokens.join(' ')}`,
      ).toEqual([])
    }
  })

  it('у «Тренировки дня» видна оценка времени «~ N мин»', async () => {
    const { buttonFor } = await mount('ru')
    const quick = buttonFor('quick') as FakeEl
    expect(quick.textContent).toContain('~ 3 мин')
    expect(translate('ru', 'practice.mode.quick.desc', { n: QUICK_MINUTES })).toContain('~ 3 мин')
  })

  it('на английском интерфейсе описания режимов тоже видны', async () => {
    const { buttons, buttonFor } = await mount('en')
    expect(buttons()).toHaveLength(10)
    for (const { id } of MODES) {
      const desc = translate('en', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttonFor(id, 'en') as FakeEl
      expect(button, 'кнопка режима ' + id).toBeDefined()
      expect(button.textContent).toContain(desc)
    }
  })

  it('список режимов на мобильном — одна колонка, на sm+ прежние 2 и 3 колонки', async () => {
    await mount('ru')
    const group = all(body(), (el) => attr(el, 'role') === 'group')[0]
    expect(group, 'группа режимов').toBeDefined()
    const cls = classesOf(group as FakeEl)
    expect(cls).toContain('grid')
    expect(cls.filter((token) => /^grid-cols-\d+$/.test(token)), 'колонки по умолчанию (мобильный)').toEqual(['grid-cols-1'])
    expect(cls).toContain('sm:grid-cols-2')
    expect(cls).toContain('lg:grid-cols-3')
    expect(cls).toContain('gap-2')
    expect(cls).toContain('sm:gap-3')
  })

  it('кнопка режима — тач-цель ≥ 44 px, без truncate и без скрытия', async () => {
    const { buttons } = await mount('ru')
    for (const button of buttons()) {
      const cls = classesOf(button)
      expect(cls).toContain('min-h-touch')
      expect(cls).not.toContain('min-h-0')
      expect(cls).not.toContain('hidden')
      expect(cls).not.toContain('truncate')
    }
  })

  it('выбранный режим отмечен aria-pressed и галочкой, клик переносит выбор', async () => {
    const { client, buttonFor } = await mount('ru')
    const mix = buttonFor('mix') as FakeEl
    expect(attr(mix, 'aria-pressed')).toBe('true')
    expect(checkIcons(mix)).toHaveLength(1)
    for (const { id } of MODES.filter((item) => item.id !== 'mix')) {
      const button = buttonFor(id) as FakeEl
      expect(attr(button, 'aria-pressed'), 'aria-pressed режима ' + id).toBe('false')
      expect(checkIcons(button), 'галочка режима ' + id).toHaveLength(0)
    }

    await client.clickButton(translate('ru', 'practice.mode.cards'))
    const cards = buttonFor('cards') as FakeEl
    const mixAfter = buttonFor('mix') as FakeEl
    expect(attr(cards, 'aria-pressed')).toBe('true')
    expect(checkIcons(cards)).toHaveLength(1)
    expect(attr(mixAfter, 'aria-pressed')).toBe('false')
    expect(checkIcons(mixAfter)).toHaveLength(0)
  })
})
