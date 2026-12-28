import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import '@/i18n/lesson'
import { ExplainPanel, FeedbackPanel, type Explanation, type Issue } from './ExplainPanel'

const H3 = /<h3\b/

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
      expect(html).toContain('<h2 class="text-heading">' + title + '</h2>')
      expect(html).not.toMatch(H3)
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
      expect(html).toMatch(/<h2 class="text-heading">/)
      expect(html).not.toMatch(H3)
    }
  })
})
