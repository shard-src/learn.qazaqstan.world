import { describe, expect, it } from 'vitest'
import type { MatchTask, MorphTask, QuizTask, SentenceTask, Task } from '@/lib/tasks'
import type { Word } from '@/lib/types'
import { reviewCounts, reviewLines, summaryActions, summaryNextStep } from './session-summary'

const COURSE = {
  lessonsPerCategory: 4,
  categories: [{ id: 'greetings' }, { id: 'family' }, { id: 'home' }],
}

describe('итог занятия: выбор следующего шага', () => {
  it('обычный урок ведёт на следующий урок той же темы', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE)).toEqual({
      action: 'nextLesson',
      to: '/lesson/greetings/2',
      labelKey: 'lesson.summary.nextLesson',
    })
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 3 }, COURSE).to).toBe('/lesson/greetings/4')
  })

  it('последний урок темы ведёт на первый урок следующей темы', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 4 }, COURSE)).toEqual({
      action: 'nextTopic',
      to: '/lesson/family/1',
      labelKey: 'lesson.summary.nextTopic',
    })
    expect(summaryNextStep({ kind: 'lesson', catId: 'family', number: 4 }, COURSE).to).toBe('/lesson/home/1')
  })

  it('последний урок последней темы возвращает в курс', () => {
    expect(summaryNextStep({ kind: 'lesson', catId: 'home', number: 4 }, COURSE)).toEqual({
      action: 'exit',
      to: '/',
      labelKey: 'lesson.summary.toCourse',
    })
  })

  it('неизвестная тема не ломает выбор: остаётся возврат в курс', () => {
    const step = summaryNextStep({ kind: 'lesson', catId: 'missing', number: 4 }, COURSE)
    expect(step.action).toBe('exit')
    expect(step.to).toBe('/')
  })

  it('урок с большим числом ошибок всё равно предлагает следующий урок, а не повтор', () => {
    // Повтор ошибок — вторичное действие; выбор главного шага от числа ошибок не зависит.
    const step = summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 2 }, COURSE)
    expect(step.action).toBe('nextLesson')
    expect(step.to).toBe('/lesson/greetings/3')
  })

  it('итог тренировки предлагает пройти ещё раз, пока есть новые задания', () => {
    for (const catId of ['all', 'greetings']) {
      expect(summaryNextStep({ kind: 'practice', catId, number: 0 }, COURSE)).toEqual({
        action: 'again',
        to: '',
        labelKey: 'lesson.summary.again',
      })
    }
  })

  it('когда новых заданий для повтора нет, тренировка возвращает в тренажёр', () => {
    expect(summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true })).toEqual({
      action: 'exit',
      to: '/practice',
      labelKey: 'lesson.summary.toPractice',
    })
  })

  it('все ветки дают ровно один шаг с непустой подписью', () => {
    const steps = [
      summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE),
      summaryNextStep({ kind: 'lesson', catId: 'greetings', number: 4 }, COURSE),
      summaryNextStep({ kind: 'lesson', catId: 'home', number: 4 }, COURSE),
      summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE),
      summaryNextStep({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true }),
    ]
    for (const step of steps) {
      expect(step.labelKey.length).toBeGreaterThan(0)
      if (step.action === 'again') expect(step.to).toBe('')
      else expect(step.to.startsWith('/')).toBe(true)
    }
  })
})

describe('итог занятия: главное и вторичные действия не дублируются', () => {
  it('у обычного урока главный шаг — следующий урок, а повтор и возврат остаются вторичными', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE)
    expect(actions.primary.action).toBe('nextLesson')
    expect(actions.again).toBe(true)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(false)
  })

  it('у последнего урока курса возврат становится главным и не повторяется вторичной кнопкой', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'home', number: 4 }, COURSE)
    expect(actions.primary).toMatchObject({ action: 'exit', labelKey: 'lesson.summary.toCourse' })
    expect(actions.exit).toBe(false)
    expect(actions.again).toBe(true)
  })

  it('у тренировки повтор — главный шаг, поэтому вторичной кнопки «Пройти ещё раз» нет', () => {
    const actions = summaryActions({ kind: 'practice', catId: 'all', number: 0 }, COURSE)
    expect(actions.primary.action).toBe('again')
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(false)
  })

  it('у тренировки без новых заданий сообщение заменяет повтор, а возврат — главный шаг', () => {
    const actions = summaryActions({ kind: 'practice', catId: 'all', number: 0 }, COURSE, { noNewTasks: true })
    expect(actions.primary).toMatchObject({ action: 'exit', labelKey: 'lesson.summary.toPractice' })
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(false)
    expect(actions.noNewTasks).toBe(true)
  })

  it('когда у урока нет новых заданий для повтора, повтора нет ни главным, ни вторичным', () => {
    const actions = summaryActions({ kind: 'lesson', catId: 'greetings', number: 1 }, COURSE, { noNewTasks: true })
    expect(actions.primary.action).toBe('nextLesson')
    expect(actions.again).toBe(false)
    expect(actions.exit).toBe(true)
    expect(actions.noNewTasks).toBe(true)
  })
})

describe('итог занятия: «Слова для повторения» без дублей', () => {
  const word = (kk: string, n: number, catId = 'greetings'): Word => ({
    id: catId + ':' + kk.toLowerCase(),
    catId,
    kk,
    ex: kk + ' мысалы ' + n,
    ru: { w: 'перевод ' + n, ex: 'пример перевода ' + n },
    en: { w: 'translation ' + n, ex: 'example ' + n },
  })
  const w1 = word('сәлем', 1)
  const w2 = word('рақмет', 2)
  const cardTask = (key: string, w: Word): Task => ({ key, stage: 'words', kind: 'card', word: w })
  const choiceTask = (key: string, w: Word): Task => ({
    key,
    stage: 'check',
    kind: 'choice',
    word: w,
    dir: 'fromKk',
    options: [w],
    correct: 0,
  })
  const sentenceTask = (key: string, w: Word): SentenceTask => {
    const part = { text: w.ex, punct: '.' }
    return { key, stage: 'sentences', kind: 'sentence', word: w, parts: [part], bank: [part] }
  }
  const matchTask = (key: string, words: Word[]): MatchTask => ({ key, stage: 'words', kind: 'match', words })
  const morphTask = (key: string, blocks: string[], prompt: string): MorphTask => ({
    key,
    stage: 'morph',
    kind: 'morph',
    item: { blocks, wrong: [], ru: { prompt, hint: '' }, en: { prompt: 'prompt ' + prompt, hint: '' } },
    bank: blocks,
  })
  const quizTask = (key: string): QuizTask => ({
    key,
    stage: 'grammar',
    kind: 'quiz',
    item: {
      options: { kk: ['а', 'ә'] },
      correct: 0,
      ru: { q: 'сұрақ', why: 'себеп' },
      en: { q: 'question', why: 'why' },
    },
  })

  it('два ошибочных задания одного слова (карточка и выбор) дают одну строку', () => {
    const lines = reviewLines([cardTask('c1', w1), choiceTask('c2', w1)], 'ru')
    expect(lines).toEqual([{ kk: 'сәлем', text: 'перевод 1' }])
  })

  it('разные слова дают две строки, порядок — по первому появлению ошибки', () => {
    const lines = reviewLines([cardTask('c1', w2), cardTask('c2', w1), choiceTask('c3', w2)], 'ru')
    expect(lines).toEqual([
      { kk: 'рақмет', text: 'перевод 2' },
      { kk: 'сәлем', text: 'перевод 1' },
    ])
  })

  it('разные строки одного слова (слово и его пример из предложения) не считаются дублем', () => {
    const lines = reviewLines([cardTask('c1', w1), sentenceTask('s1', w1)], 'ru')
    expect(lines).toEqual([
      { kk: 'сәлем', text: 'перевод 1' },
      { kk: w1.ex, text: w1.ru.ex },
    ])
  })

  it('match и morph дедуплицируются по своей отображаемой строке', () => {
    const m1 = matchTask('m1', [w1, w2])
    const m2 = matchTask('m2', [w1, w2])
    expect(reviewLines([m1, m2], 'ru')).toEqual([{ kk: 'сәлем, рақмет', text: 'перевод 1, перевод 2' }])
    // Другой порядок слов в «Парах» — другая отображаемая строка, её оставляем.
    expect(reviewLines([m1, matchTask('m3', [w2, w1])], 'ru')).toEqual([
      { kk: 'сәлем, рақмет', text: 'перевод 1, перевод 2' },
      { kk: 'рақмет, сәлем', text: 'перевод 2, перевод 1' },
    ])
    const p1 = morphTask('p1', ['сәлем', 'де'], 'Приветствие')
    const p2 = morphTask('p2', ['сәлем', 'де'], 'Приветствие')
    expect(reviewLines([p1, p2, morphTask('p3', ['сәлем', 'де'], 'Прощание')], 'ru')).toEqual([
      { kk: 'сәлем де', text: 'Приветствие' },
      { kk: 'сәлем де', text: 'Прощание' },
    ])
  })

  it('quiz исключается из списка', () => {
    expect(reviewLines([quizTask('q1'), cardTask('c1', w1), quizTask('q2')], 'ru')).toEqual([
      { kk: 'сәлем', text: 'перевод 1' },
    ])
  })

  it('перевод берётся на языке интерфейса', () => {
    expect(reviewLines([cardTask('c1', w1), sentenceTask('s1', w1)], 'en')).toEqual([
      { kk: 'сәлем', text: 'translation 1' },
      { kk: w1.ex, text: w1.en.ex },
    ])
  })

  it('число для кнопки и «и ещё N» считаются по уникальным строкам', () => {
    const words = Array.from({ length: 10 }, (_, i) => word('сөз' + i, i + 1))
    const mistakes: Task[] = [
      cardTask('c0', words[0]),
      choiceTask('c0b', words[0]),
      ...words.slice(1).map((w, i) => cardTask('c' + (i + 1), w)),
      cardTask('c0c', words[0]),
    ]
    const lines = reviewLines(mistakes, 'ru')
    expect(lines).toHaveLength(10)
    expect(lines.map((line) => line.kk)).toEqual(words.map((w) => w.kk))
    expect(reviewCounts(lines, 8)).toEqual({ total: 10, shown: 8, hidden: 2 })
    expect(reviewCounts(lines.slice(0, 3), 8)).toEqual({ total: 3, shown: 3, hidden: 0 })
  })
})
