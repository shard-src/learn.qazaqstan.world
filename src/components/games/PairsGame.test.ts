import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { Lang, Word } from '@/lib/types'
import { PairsGame } from './PairsGame'

const noop = () => {}

const words: Word[] = [
  {
    id: 'family:әке',
    catId: 'family',
    kk: 'әке',
    ex: 'Менің әкем — дәрігер.',
    ru: { w: 'отец', ex: 'Мой отец — врач.' },
    en: { w: 'father', ex: 'My father is a doctor.' },
  },
  {
    id: 'family:ана',
    catId: 'family',
    kk: 'ана',
    ex: 'Анам үйде.',
    ru: { w: 'мать', ex: 'Мама дома.' },
    en: { w: 'mother', ex: 'Mom is at home.' },
  },
  {
    id: 'home:үй',
    catId: 'home',
    kk: 'үй',
    ex: 'Бұл — біздің үй.',
    ru: { w: 'дом', ex: 'Это наш дом.' },
    en: { w: 'house', ex: 'This is our house.' },
  },
  {
    id: 'food:нан',
    catId: 'food',
    kk: 'нан',
    ex: 'Нан — тәтті.',
    ru: { w: 'хлеб', ex: 'Хлеб вкусный.' },
    en: { w: 'bread', ex: 'Bread is tasty.' },
  },
]

function render(lang: Lang): string {
  return renderToStaticMarkup(
    h(I18nProvider, { lang, children: h(PairsGame, { words, lang, rounds: 2, onFinish: noop, onScore: noop }) }),
  )
}

interface CardButton {
  text: string
  lang: string | null
  classes: string[]
}

function buttons(html: string): CardButton[] {
  const out: CardButton[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const attrs = m[1] ?? ''
    const text = (m[2] ?? '').replace(/<[^>]*>/g, '').trim()
    const lang = /\blang="([^"]*)"/.exec(attrs)?.[1] ?? null
    const className = /\bclass="([^"]*)"/.exec(attrs)?.[1] ?? ''
    out.push({ text, lang, classes: className.split(/\s+/).filter(Boolean) })
  }
  return out
}

function checkCards(lang: Lang) {
  const html = render(lang)
  const kkTexts = new Set(words.map((w) => w.kk))
  const trTexts = new Set(words.map((w) => w[lang].w))
  const cards = buttons(html)
  expect(cards).toHaveLength(4)
  const kk = cards.filter((card) => kkTexts.has(card.text))
  const tr = cards.filter((card) => trTexts.has(card.text))
  expect(kk).toHaveLength(2)
  expect(tr).toHaveLength(2)
  for (const card of kk) {
    expect(card.lang, 'казахская карточка: ' + card.text).toBe('kk')
    expect(card.classes, 'казахская карточка: ' + card.text).toContain('kk')
  }
  for (const card of tr) {
    expect(card.lang, 'перевод: ' + card.text).toBeNull()
    expect(card.classes, 'перевод: ' + card.text).not.toContain('kk')
  }
  // Разметка ограничена казахскими карточками: подсказка и корень игры без lang="kk".
  expect(html.match(/lang="kk"/g)).toHaveLength(2)
  expect(html).not.toMatch(/^<section[^>]*lang=/)
}

describe('игра «Пары»: lang="kk" только у казахских карточек', () => {
  it('на русском интерфейсе казахские карточки помечены, переводы — нет', () => {
    checkCards('ru')
  })

  it('на английском интерфейсе казахские карточки помечены, переводы — нет', () => {
    checkCards('en')
  })
})
