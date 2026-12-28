import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import '@/i18n/lesson'
import { ExplainPanel, FeedbackPanel, type Explanation, type Issue } from './ExplainPanel'

type Heading = { tag: string; classes: string[]; text: string }

/** Заголовки разметки: имя тега, список классов и текст без вложенных тегов. */
function headings(html: string): Heading[] {
  return [...html.matchAll(/<(h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/gi)].map((m) => {
    const cls = /\bclass="([^"]*)"/.exec(m[2])
    return {
      tag: m[1].toLowerCase(),
      classes: cls ? cls[1].split(/\s+/).filter(Boolean) : [],
      text: m[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    }
  })
}

/** Требование к панели: есть h2 с классом text-heading, тегов h3 нет; лишние атрибуты и классы не важны. */
function expectHeading(html: string): Heading {
  const hs = headings(html)
  const h2 = hs.find((item) => item.tag === 'h2' && item.classes.includes('text-heading'))
  expect(h2, 'нужен заголовок h2 с классом text-heading').toBeTruthy()
  expect(hs.filter((item) => item.tag === 'h3'), 'в панели не должно быть h3').toEqual([])
  return h2!
}

function issue(): Issue {
  return {
    type: 'ending',
    pos: 0,
    wrong: '-ды',
    right: '-ді',
    wrongLabel: null,
    rightLabel: null,
    rule: null,
    reason: 'Нужно другое окончание.',
    grammar: [],
    title: 'Не то окончание',
  }
}

describe('панель обратной связи: заголовок h2, без пропуска уровня h1 → h2', () => {
  it('FeedbackPanel во всех тонах рисует h2.text-heading и не содержит h3', () => {
    const tones = [
      ['ok', 'Верно!'],
      ['bad', 'Не совсем так'],
      ['neutral', 'Вы не знали это слово'],
    ] as const
    for (const [tone, title] of tones) {
      const html = renderToStaticMarkup(h(FeedbackPanel, { tone, title }, h('p', null, 'пояснение')))
      const h2 = expectHeading(html)
      expect(h2.text).toContain(title)
    }
  })

  it('ExplainPanel в ветках «верно» и «ошибка» рисует h2.text-heading и не содержит h3', () => {
    const error: Explanation = {
      ok: false,
      title: 'Почему это неверно',
      issues: [issue()],
      hint: '',
      solution: 'балаға',
      prompt: 'ребёнку',
    }
    const right: Explanation = { ok: true, title: '', issues: [], hint: '', solution: 'сәлем', prompt: '' }
    for (const result of [error, right]) {
      const html = renderToStaticMarkup(
        h(I18nProvider, {
          lang: 'ru',
          children: h(ExplainPanel, {
            result,
            lang: 'ru',
            grammar: [],
            onOpenGrammar: () => {},
            showSolution: false,
            onToggleSolution: () => {},
          }),
        }),
      )
      expectHeading(html)
    }
  })
})
