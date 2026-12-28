import '@/i18n/lesson'
import { describe, expect, it } from 'vitest'
import { messages } from '@/i18n'
import type { AnswerExplanation, AnswerIssueKind } from './answer-check'
import { answerHintText, answerReason, explanationReason, type Translate } from './answer-reason'

const LANGS = ['ru', 'en'] as const
type TestLang = (typeof LANGS)[number]

const ALL_KINDS: readonly AnswerIssueKind[] = [
  'empty',
  'layout',
  'space',
  'ending',
  'typo',
  'form',
  'word',
  'translation',
  'choice',
]

function base(over: Partial<AnswerExplanation> = {}): AnswerExplanation {
  return {
    ok: false,
    kind: null,
    expected: 'үй',
    actual: 'уй',
    right: 'үй',
    given: 'уй',
    layout: false,
    close: false,
    distance: 1,
    ...over,
  }
}

/** Переводчик для теста: записывает запрошенные ключи и падает на несуществующем ключе. */
function makeT(lang: TestLang) {
  const keys: string[] = []
  const t: Translate = (key) => {
    keys.push(key)
    const entry = messages[key]
    if (!entry) throw new Error(`Нет ключа i18n: ${key}`)
    return entry[lang]
  }
  return { t, keys }
}

const CASES: readonly { name: string; result: AnswerExplanation; key: string }[] = [
  { name: 'layout', result: base({ kind: 'layout' }), key: 'lesson.issue.layout' },
  { name: 'typo', result: base({ kind: 'typo', close: true }), key: 'lesson.issue.typo' },
  { name: 'space missing', result: base({ kind: 'space', space: 'missing' }), key: 'lesson.issue.space.missing' },
  { name: 'space extra', result: base({ kind: 'space', space: 'extra' }), key: 'lesson.issue.space.extra' },
  { name: 'space misplaced', result: base({ kind: 'space', space: 'misplaced' }), key: 'lesson.issue.space.misplaced' },
  { name: 'ending', result: base({ kind: 'ending', ending: { right: 'ге', wrong: 'га' } }), key: 'lesson.issue.ending' },
  { name: 'form', result: base({ kind: 'form' }), key: 'lesson.issue.form' },
  { name: 'word', result: base({ kind: 'word' }), key: 'lesson.issue.word' },
  { name: 'translation', result: base({ kind: 'translation' }), key: 'lesson.issue.translation' },
  { name: 'choice', result: base({ kind: 'choice' }), key: 'lesson.issue.choice' },
  { name: 'empty', result: base({ kind: 'empty' }), key: 'lesson.issue.empty' },
]

describe('answerReason', () => {
  it('покрывает все виды ошибок AnswerIssueKind', () => {
    expect(new Set(CASES.map((c) => c.result.kind))).toEqual(new Set(ALL_KINDS))
  })

  it('space без поля space считает пробел пропущенным', () => {
    for (const lang of LANGS) {
      const { t, keys } = makeT(lang)
      expect(answerReason(base({ kind: 'space' }), t)).toBe(messages['lesson.issue.space.missing'][lang])
      expect(keys).toEqual(['lesson.issue.space.missing'])
    }
  })

  for (const lang of LANGS) {
    for (const c of CASES) {
      it(`${lang}: ${c.name} → ${c.key}`, () => {
        const { t, keys } = makeT(lang)
        const text = answerReason(c.result, t)
        expect(keys).toEqual([c.key])
        expect(messages[c.key]).toBeDefined()
        expect(messages[c.key][lang]).toBeTruthy()
        expect(text).toBe(messages[c.key][lang])
        expect(text).not.toBe(messages['lesson.why'][lang])
        expect(text).not.toBe('')
      })
    }
  }

  it('неизвестный вид ошибки уходит в общий вопрос', () => {
    for (const lang of LANGS) {
      const { t, keys } = makeT(lang)
      expect(answerReason(base({ kind: 'unknown' as AnswerIssueKind }), t)).toBe(messages['lesson.why'][lang])
      expect(keys).toEqual(['lesson.why'])
    }
  })
})

describe('answerHintText', () => {
  it('добавляет чипы окончания «ваше → нужное» для ru и en', () => {
    for (const lang of LANGS) {
      const { t } = makeT(lang)
      const text = answerHintText(base({ kind: 'ending', ending: { right: 'ге', wrong: 'га' } }), t)
      expect(text).toContain(messages['lesson.issue.ending'][lang])
      expect(text).toContain(`${messages['lesson.issue.endingYours'][lang]}: га`)
      expect(text).toContain(`${messages['lesson.issue.endingRight'][lang]}: ге`)
      expect(text).toContain('→')
    }
  })

  it('пустое окончание озвучивается как «без окончания»', () => {
    for (const lang of LANGS) {
      const { t } = makeT(lang)
      const text = answerHintText(base({ kind: 'ending', ending: { right: 'лар', wrong: '' } }), t)
      expect(text).toContain(`${messages['lesson.issue.endingYours'][lang]}: ${messages['lesson.issue.noEnding'][lang]}`)
      expect(text).toContain(`${messages['lesson.issue.endingRight'][lang]}: лар`)
    }
  })

  it('для верного ответа пустой текст', () => {
    const { t, keys } = makeT('ru')
    expect(answerHintText(base({ ok: true, kind: null }), t)).toBe('')
    expect(keys).toEqual([])
  })

  it('для обычной ошибки совпадает с короткой причиной', () => {
    for (const lang of LANGS) {
      const { t } = makeT(lang)
      expect(answerHintText(base({ kind: 'typo', close: true }), t)).toBe(messages['lesson.issue.typo'][lang])
    }
  })
})

describe('explanationReason', () => {
  const issues = [
    {
      title: 'Не хватает блока',
      rule: 'Порядок слов',
      wrong: 'бар',
      right: 'жоқ',
      reason: 'После слова «бар» нужно отрицание.',
      grammar: ['wordorder'],
    },
    { title: 'Лишнее слово', rule: null, wrong: 'ала', right: null, reason: 'Слово «ала» здесь лишнее.', grammar: [] },
  ]

  it('озвучивает все замечания и подсказку, а не только первое', () => {
    for (const lang of LANGS) {
      const { t } = makeT(lang)
      const text = explanationReason({ issues, hint: 'Смотрите на порядок слов.' }, t)
      expect(text).toContain(issues[0].title)
      expect(text).toContain(issues[0].rule)
      expect(text).toContain(`${issues[0].wrong} → ${issues[0].right}`)
      expect(text).toContain(issues[0].reason)
      expect(text).toContain(issues[1].title)
      expect(text).toContain(issues[1].wrong)
      expect(text).toContain(issues[1].reason)
      expect(text).toContain(`${messages['lesson.hint'][lang]}: Смотрите на порядок слов.`)
      expect(text).not.toContain('null')
    }
  })

  it('без заголовка замечания берёт общий вопрос', () => {
    const { t } = makeT('ru')
    const text = explanationReason({ issues: [{ reason: 'Причина.' }] }, t)
    expect(text).toContain(messages['lesson.why'].ru)
    expect(text).toContain('Причина.')
    expect(text).not.toContain(messages['lesson.hint'].ru)
  })

  it('пустой разбор даёт пустую строку', () => {
    const { t } = makeT('ru')
    expect(explanationReason({ issues: [], hint: '' }, t)).toBe('')
  })
})
