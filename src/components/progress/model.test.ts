import { describe, expect, it } from 'vitest'
import { blankState, completeLesson } from '@/lib/store'
import type { Course } from '@/lib/types'
import { activityDays, exportFileName, goalChoices, summarizeLessons, summarizeWords } from './model'

// Полдень местного времени: соседние дни не зависят от часового пояса.
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h, 0, 0, 0).getTime()
const NOW = at(2026, 1, 10)

const COURSE: Course = {
  version: 1,
  lessonSize: 2,
  lessonsPerCategory: 2,
  categories: [
    { id: 'a', icon: 'A', grammar: 'g', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
    { id: 'b', icon: 'B', grammar: 'g', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a1' },
  ],
  grammar: [],
}

describe('summarizeWords', () => {
  it('распределяет слова по статусам и считает выученное по темам', () => {
    const state = blankState({
      words: {
        'a:1': { l: 1, n: 1, c: 1, w: 0, due: NOW + 1000, t: NOW }, // изучается
        'a:2': { l: 3, n: 2, c: 2, w: 0, due: NOW + 1000, t: NOW }, // выучено
        'b:1': { l: 4, n: 3, c: 2, w: 1, due: NOW - 1000, t: NOW }, // ждёт повторения
        'a:3': { l: 0, n: 0, c: 0, w: 0, due: 0, t: 0 }, // ещё не начинали
        'z:1': { l: 5, n: 1, c: 1, w: 0, due: NOW + 1000, t: NOW }, // чужая тема
      },
    })
    const s = summarizeWords(state, COURSE, NOW)
    expect(s.total).toBe(8)
    expect(s.perCategory).toBe(4)
    expect(s.fresh).toBe(5)
    expect(s.learning).toBe(1)
    expect(s.learned).toBe(1)
    expect(s.due).toBe(1)
    expect(s.known).toBe(2)
    expect(s.knownByCat).toEqual({ a: 1, b: 1 })
    // Четыре статуса вместе дают все слова курса.
    expect(s.fresh + s.learning + s.learned + s.due).toBe(s.total)
  })

  it('на пустом состоянии всё новое', () => {
    const s = summarizeWords(blankState(), COURSE, NOW)
    expect(s).toMatchObject({ fresh: 8, learning: 0, learned: 0, due: 0, known: 0 })
    expect(s.knownByCat).toEqual({ a: 0, b: 0 })
  })
})

describe('summarizeLessons', () => {
  it('считает пройденные уроки, лучший результат и следующий урок', () => {
    let state = blankState()
    state = completeLesson(state, 'a', 0, 80)
    // Запись без завершения: урок не засчитан, но результат виден.
    state = { ...state, lessons: { ...state.lessons, 'a-2': { done: false, best: 30 } } }
    state = completeLesson(state, 'b', 0, 90)
    state = completeLesson(state, 'b', 1, 70)

    expect(summarizeLessons(state, COURSE)).toEqual([
      { catId: 'a', done: 1, total: 2, best: 80, next: 1 },
      { catId: 'b', done: 2, total: 2, best: 90, next: null },
    ])
  })

  it('для нетронутых тем возвращает null в лучшем результате и нулевой следующий урок', () => {
    expect(summarizeLessons(blankState(), COURSE)).toEqual([
      { catId: 'a', done: 0, total: 2, best: null, next: 0 },
      { catId: 'b', done: 0, total: 2, best: null, next: 0 },
    ])
  })

  it('сохраняет нулевой лучший результат, если урок пройден на 0%', () => {
    const state = completeLesson(blankState(), 'a', 0, 0)
    const first = summarizeLessons(state, COURSE)[0]
    expect(first).toMatchObject({ done: 1, best: 0, next: 1 })
  })
})

describe('activityDays', () => {
  const state = blankState({
    days: { '2026-01-10': 5, '2026-01-09': 1, '2026-01-08': 2, '2026-01-11': 99 },
  })

  it('строит 14 дней от самого раннего к сегодняшнему и берёт значения из state.days', () => {
    const days = activityDays(state, 'ru', NOW)
    expect(days).toHaveLength(14)
    expect(days[0]).toMatchObject({ key: '2025-12-28', value: 0 })
    expect(days[11]).toMatchObject({ key: '2026-01-08', value: 2 })
    expect(days[12]).toMatchObject({ key: '2026-01-09', value: 1 })
    expect(days[13]).toMatchObject({ key: '2026-01-10', value: 5, label: '10' })
    // Будущее число в state.days на график не попадает.
    expect(days.some((d) => d.key === '2026-01-11')).toBe(false)
  })

  it('подписывает дни с числом ответов в нужной форме на языке интерфейса', () => {
    const ru = activityDays(state, 'ru', NOW)
    expect(ru[13].title).toContain('5 ответов')
    expect(ru[12].title).toContain('1 ответ')
    expect(ru[11].title).toContain('2 ответа')
    expect(ru[0].title).toContain('0 ответов')

    const en = activityDays(state, 'en', NOW)
    expect(en[13].title).toContain('5 answers')
    expect(en[12].title).toContain('1 answer')
    expect(en[11].title).toContain('2 answers')
  })
})

describe('goalChoices', () => {
  it('возвращает готовые варианты по возрастанию', () => {
    expect(goalChoices(20)).toEqual([10, 20, 40, 80])
  })

  it('добавляет текущую цель из файла, если её нет среди готовых', () => {
    expect(goalChoices(30)).toEqual([10, 20, 30, 40, 80])
    expect(goalChoices(150)).toEqual([10, 20, 40, 80, 150])
  })

  it('не добавляет неположительное значение', () => {
    expect(goalChoices(0)).toEqual([10, 20, 40, 80])
    expect(goalChoices(-5)).toEqual([10, 20, 40, 80])
  })
})

describe('exportFileName', () => {
  it('подставляет локальную дату в имя файла', () => {
    expect(exportFileName(NOW)).toBe('kazakh-progress-2026-01-10.json')
  })
})
