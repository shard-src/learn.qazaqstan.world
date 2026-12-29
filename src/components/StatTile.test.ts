import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StatTile } from './StatTile'

// Контракт плитки: значение переносится (wrap-anywhere), а в центрированных
// плитках (items-center в className) дополнительно получает симметричное -mx-1,
// чтобы в обычном масштабе строка не переносилась и текст оставался по центру.
// Наборы токенов сравниваются без учёта порядка (как в allowlist-страже /progress).
const BASE = ['num', 'flex', 'min-w-0', 'items-center', 'gap-2', 'wrap-anywhere', 'text-heading', 'sm:text-title']

function tokens(html: string): string[][] {
  return [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1].split(/\s+/).filter(Boolean))
}

function sorted(list: string[]): string[] {
  return [...list].sort()
}

// Разметка StatTile: [0] — корень .clay, [1] — span значения, [2] — span подписи.
function valueTokens(html: string): string[] {
  return tokens(html)[1]
}

describe('StatTile', () => {
  it('в обычной плитке значение переносится и не получает лишних полей', () => {
    const html = renderToStaticMarkup(h(StatTile, { value: '1 / 2', label: 'Подпись' }))
    expect(sorted(valueTokens(html))).toEqual(sorted(BASE))
  })

  it('в центрированной плитке значение получает симметричное -mx-1', () => {
    const html = renderToStaticMarkup(
      h(StatTile, { value: '34 / 68', label: 'Подпись', className: 'items-center text-center' }),
    )
    expect(sorted(valueTokens(html))).toEqual(sorted([...BASE, '-mx-1']))
  })

  it('вариантный префикс items-center не включает центрированный режим', () => {
    const html = renderToStaticMarkup(h(StatTile, { value: '1', label: 'Подпись', className: 'md:items-center' }))
    expect(sorted(valueTokens(html))).toEqual(sorted(BASE))
  })

  it('className дописывается к корню плитки, конфликтующие отступы схлопываются (tailwind-merge)', () => {
    const html = renderToStaticMarkup(
      h(StatTile, { value: '1', label: 'Подпись', className: 'items-center text-center py-2' }),
    )
    // py-2 из className заменяет базовый py-3, остальные токены корня сохраняются.
    expect(sorted(tokens(html)[0])).toEqual(
      sorted(['clay', 'flex', 'h-full', 'min-w-0', 'flex-col', 'gap-1', 'px-2.5', 'py-2', 'sm:px-4', 'items-center', 'text-center']),
    )
  })

  it('значение и подпись выводятся в разметке', () => {
    const html = renderToStaticMarkup(h(StatTile, { value: 42, label: 'Дней подряд' }))
    expect(html).toContain('>42<')
    expect(html).toContain('Дней подряд')
  })
})
