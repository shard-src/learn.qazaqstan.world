import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { levelIndex } from '@/lib/levels'
import type { CategoryData, Course, LevelId, MorphItem, QuizItem } from '@/lib/types'
import { levelMixPool } from './level'

const course = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../data/course.json', import.meta.url)), 'utf8'),
) as Course

/** Категории-заглушки по данным курса: по одной морфеме и одному вопросу с меткой темы. */
const categories: CategoryData[] = course.categories.map((c) => ({
  id: c.id,
  words: [],
  morph: [{ blocks: [c.id], wrong: [], ru: { prompt: c.id, hint: '' }, en: { prompt: c.id, hint: '' } }],
  quiz: [{ options: { kk: [c.id] }, correct: 0, ru: { q: c.id, why: '' }, en: { q: c.id, why: '' } }],
}))

const morphTags = (list: readonly MorphItem[]): string[] => list.map((m) => m.blocks[0])
const quizTags = (list: readonly QuizItem[]): string[] => list.map((q) => q.ru.q)
const allIds = (): string[] => course.categories.map((c) => c.id)
const idsUpTo = (max: LevelId): string[] =>
  course.categories.filter((c) => levelIndex(c.level) <= levelIndex(max)).map((c) => c.id)

describe('занятие: «Микс» — морфемы и вопросы по уровню', () => {
  it('в курсе 27 тем с 27 разными грамматическими темами по уровням', () => {
    const count = (level: LevelId) => course.categories.filter((c) => c.level === level).length
    expect(course.categories).toHaveLength(27)
    expect({ a1: count('a1'), a2: count('a2'), b1: count('b1'), b2: count('b2'), c1: count('c1') }).toEqual({
      a1: 10,
      a2: 7,
      b1: 5,
      b2: 3,
      c1: 2,
    })
    expect(new Set(course.categories.map((c) => c.grammar)).size).toBe(27)
  })

  it('для A1 (и без выбранного уровня) в пул не попадают морфемы и вопросы тем A2 и выше', () => {
    for (const level of [null, 'a1'] as const) {
      const pool = levelMixPool('mix', categories, level)
      expect(morphTags(pool.morph)).toEqual(idsUpTo('a1'))
      expect(quizTags(pool.quiz)).toEqual(idsUpTo('a1'))
      expect(pool.morph).toHaveLength(10)
      expect(pool.quiz).toHaveLength(10)
      expect(morphTags(pool.morph)).not.toContain('city')
      expect(quizTags(pool.quiz)).not.toContain('politics')
    }
  })

  it('для B2 попадают морфемы и вопросы тем A1–B2, C1 — нет', () => {
    const pool = levelMixPool('mix', categories, 'b2')
    expect(morphTags(pool.morph)).toEqual(idsUpTo('b2'))
    expect(quizTags(pool.quiz)).toEqual(idsUpTo('b2'))
    expect(pool.morph).toHaveLength(25)
    expect(quizTags(pool.quiz)).toHaveLength(25)
    expect(morphTags(pool.morph)).not.toContain('politics')
    expect(quizTags(pool.quiz)).not.toContain('literature')
  })

  it('для C1 попадают все 27 тем', () => {
    const pool = levelMixPool('mix', categories, 'c1')
    expect(morphTags(pool.morph)).toEqual(allIds())
    expect(quizTags(pool.quiz)).toEqual(allIds())
  })

  it('при одной теме поведение не меняется: отбор не применяется', () => {
    const one = categories.filter((c) => c.id === 'city')
    const pool = levelMixPool('mix', one, 'a1')
    expect(morphTags(pool.morph)).toEqual(['city'])
    expect(quizTags(pool.quiz)).toEqual(['city'])
  })

  it('для остальных режимов пул не меняется', () => {
    const modes = ['cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'weak', 'quick', null] as const
    for (const mode of modes) {
      const pool = levelMixPool(mode, categories, 'a1')
      expect(morphTags(pool.morph), String(mode)).toEqual(allIds())
      expect(quizTags(pool.quiz), String(mode)).toEqual(allIds())
    }
  })

  it('если после отбора пусто — возвращаются пустые списки, задания не добавляются', () => {
    const onlyA2 = categories.filter((c) => c.id === 'city' || c.id === 'school')
    expect(levelMixPool('mix', onlyA2, 'a1')).toEqual({ morph: [], quiz: [] })
  })

  it('тема без известного уровня — фильтр не применяется, пул остаётся как есть', () => {
    const unknown: CategoryData = { id: 'unknown', words: [], morph: categories[0].morph, quiz: categories[0].quiz }
    const pool = levelMixPool('mix', [unknown, categories[0]], 'a1')
    expect(pool.morph).toHaveLength(2)
    expect(pool.quiz).toHaveLength(2)
  })
})
