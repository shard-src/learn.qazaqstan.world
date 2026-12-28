import '@/i18n/lesson'
import { describe, expect, it } from 'vitest'
import { explainPanelSummary, type Explanation, type Issue } from './ExplainPanel'
import { translate } from '@/app/i18n'
import type { GrammarRef } from '@/lib/types'

const grammar: GrammarRef[] = [
  { id: 'cases', kk: 'Септік', title: { ru: 'Падежи', en: 'Cases' }, level: 'a1' },
  { id: 'possessive', kk: 'Тәуелдік', title: { ru: 'Притяжательность', en: 'Possession' }, level: 'a1' },
]

function issue(grammarIds: string[]): Issue {
  return {
    type: 'ending',
    pos: 0,
    wrong: '-ды',
    right: '-ді',
    wrongLabel: null,
    rightLabel: null,
    rule: null,
    reason: 'Нужно другое окончание.',
    grammar: grammarIds,
    title: 'Не то окончание',
  }
}

function explanation(issues: Issue[], title = 'Почему это неверно'): Explanation {
  return { ok: false, title, issues, hint: '', solution: 'балаға', prompt: 'ребёнку' }
}

describe('сводка панели объяснений для live-области', () => {
  it('называет заголовок панели, разделы грамматики и кнопку «Показать ответ»', () => {
    const text = explainPanelSummary(
      explanation([issue(['cases'])]),
      grammar,
      'ru',
      (key, vars) => translate('ru', key, vars),
    )
    expect(text).toBe('Почему это неверно. См. раздел «Падежи». Показать ответ')
  })

  it('на английском — английские подписи и названия разделов', () => {
    const text = explainPanelSummary(
      explanation([issue(['possessive'])], 'Why this is wrong'),
      grammar,
      'en',
      (key, vars) => translate('en', key, vars),
    )
    expect(text).toBe('Why this is wrong. See “Possession”. Show answer')
  })

  it('повторяющиеся ссылки на раздел не дублируются, порядок — как в замечаниях', () => {
    const text = explainPanelSummary(
      explanation([issue(['cases', 'possessive']), issue(['cases'])]),
      grammar,
      'ru',
      (key, vars) => translate('ru', key, vars),
    )
    expect(text.match(/См\. раздел/g)).toHaveLength(2)
    expect(text.indexOf('«Падежи»')).toBeLessThan(text.indexOf('«Притяжательность»'))
  })

  it('без ссылок на грамматику остаются заголовок и «Показать ответ»', () => {
    const text = explainPanelSummary(
      explanation([issue([])]),
      grammar,
      'ru',
      (key, vars) => translate('ru', key, vars),
    )
    expect(text).toBe('Почему это неверно. Показать ответ')
  })

  it('неизвестный раздел подписывается своим id, пустой заголовок панели — «Почему это неверно»', () => {
    const text = explainPanelSummary(
      explanation([issue(['wordorder'])], ''),
      grammar,
      'ru',
      (key, vars) => translate('ru', key, vars),
    )
    expect(text).toBe('Почему это неверно. См. раздел «wordorder». Показать ответ')
  })
})
