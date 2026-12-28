import { describe, expect, it } from 'vitest'
import { sameSpec } from '@/lib/draft'
import { blankState } from '@/lib/store'
import { practiceTasks } from '@/lib/tasks'
import type { Course, Pool, Word, WordState } from '@/lib/types'
import { specFromRoute, toDraftSpec } from './Session'

// Поведенческие проверки признака «Повторить» с главной: разбор ?due=1 в spec,
// перенос due в описание черновика и его влияние на сборку заданий practiceTasks.
// Никаких строковых проверок исходника — только результаты чистых функций.

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const COURSE: Pick<Course, 'categories' | 'lessonsPerCategory'> = {
  lessonsPerCategory: 4,
  categories: [
    { id: 'a', icon: 'A', grammar: 'g', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
    { id: 'b', icon: 'B', grammar: 'g', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a1' },
  ],
}

function makeWords(catId: string, n: number): Word[] {
  return Array.from({ length: n }, (_, i) => ({
    id: catId + ':w' + i,
    catId,
    kk: 'w' + i,
    ex: 'w' + i,
    ru: { w: 'слово' + i, ex: 'пример' + i },
    en: { w: 'word' + i, ex: 'example' + i },
  }))
}

const WORDS = makeWords('a', 30)
const POOL: Pool = { words: WORDS, morph: [], quiz: [] }
const NOW = 2_000_000
const stat = (n: number, due: number): WordState => ({ l: 1, n, c: Math.ceil(n / 2), w: Math.floor(n / 2), due, t: 1 })

/** Состояние: due слов к повторению (n > 0, срок в прошлом), одно слово без ответов с due в прошлом и новые слова. */
function dueState(count: number): ReturnType<typeof blankState> {
  const words: Record<string, WordState> = {}
  for (let i = 0; i < count; i++) words[WORDS[i].id] = stat(2, NOW - (count - i) * 1000)
  words[WORDS[27].id] = stat(0, NOW - 5000)
  return blankState({ words })
}

describe('занятие: разбор признака «Повторить» с главной (?due=1)', () => {
  it('«Карточки» с due получают spec.due = true, без due — прежний spec без поля due', () => {
    const due = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1')
    expect(due).toEqual({ kind: 'practice', catId: 'all', lessonIndex: -1, number: 0, mode: 'cards', due: true })
    const regular = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, '')
    expect(regular).toEqual({ kind: 'practice', catId: 'all', lessonIndex: -1, number: 0, mode: 'cards' })
    expect('due' in (regular as object)).toBe(false)
  })

  it('?due=1 разбирается из строки параметров адреса: только точное due=1 у «Карточек»', () => {
    const cards = ['practice', 'cards', 'all']
    expect(specFromRoute('practice', cards, COURSE, 'due=1')).toMatchObject({ due: true })
    expect(specFromRoute('practice', cards, COURSE, 'intro=1&due=1')).toMatchObject({ due: true })
    expect(specFromRoute('practice', cards, COURSE, 'due=1&start=1')).toMatchObject({ due: true })
    for (const query of ['', 'due=0', 'due=true', 'due=', 'due', 'intro=1', 'other=1']) {
      const spec = specFromRoute('practice', cards, COURSE, query)
      expect(spec, query).toMatchObject({ mode: 'cards', catId: 'all' })
      expect(Object.hasOwn(spec as object, 'due'), query).toBe(false)
    }
  })

  it('тема «Карточек» сохраняется, а без сегмента темы берётся all', () => {
    expect(specFromRoute('practice', ['practice', 'cards', 'a'], COURSE, 'due=1')).toMatchObject({ mode: 'cards', catId: 'a', due: true })
    expect(specFromRoute('practice', ['practice', 'cards'], COURSE, 'due=1')).toMatchObject({ mode: 'cards', catId: 'all', due: true })
  })

  it('у других режимов практики признак due игнорируется', () => {
    for (const mode of ['quick', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak']) {
      const spec = specFromRoute('practice', ['practice', mode, 'all'], COURSE, 'due=1')
      expect(spec, mode).not.toBeNull()
      expect(spec?.mode, mode).toBe(mode)
      expect(spec?.due, mode).toBeUndefined()
      expect(Object.hasOwn(spec as object, 'due'), mode).toBe(false)
    }
  })

  it('у урока признак due игнорируется, а номер урока по-прежнему проверяется', () => {
    const lesson = specFromRoute('lesson', ['lesson', 'a', '2'], COURSE, 'due=1')
    expect(lesson).toEqual({ kind: 'lesson', catId: 'a', lessonIndex: 1, number: 2, mode: null })
    expect(Object.hasOwn(lesson as object, 'due')).toBe(false)
    expect(specFromRoute('lesson', ['lesson', 'a', '5'], COURSE, 'due=1')).toBeNull()
    expect(specFromRoute('lesson', ['lesson', 'z', '1'], COURSE, 'due=1')).toBeNull()
  })

  it('неизвестный режим или чужая тема дают null даже с due', () => {
    expect(specFromRoute('practice', ['practice', 'nope', 'all'], COURSE, 'due=1')).toBeNull()
    expect(specFromRoute('practice', ['practice', 'cards', 'zzz'], COURSE, 'due=1')).toBeNull()
  })
})

describe('занятие: due в черновике и в опциях practiceTasks', () => {
  it('toDraftSpec переносит due = true в DraftSpec и отличает повторение от обычных «Карточек»', () => {
    const dueSpec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1')
    const regularSpec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, '')
    expect(dueSpec && toDraftSpec(dueSpec)).toEqual({
      kind: 'practice',
      catId: 'all',
      lessonIndex: -1,
      mode: 'cards',
      due: true,
    })
    const regular = regularSpec && toDraftSpec(regularSpec)
    expect(regular).toEqual({ kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'cards' })
    expect(Object.hasOwn(regular as object, 'due')).toBe(false)
    // Черновики сессии повторения и обычных «Карточек» не сталкиваются, старый черновик «Карточек» — тот же.
    expect(dueSpec && regularSpec && sameSpec(toDraftSpec(dueSpec), toDraftSpec(regularSpec))).toBe(false)
    expect(regular && dueSpec && sameSpec(regular, toDraftSpec(dueSpec))).toBe(false)
    expect(sameSpec(regular!, { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'cards' })).toBe(true)
    expect(dueSpec && sameSpec(toDraftSpec(dueSpec), { ...toDraftSpec(dueSpec), due: true })).toBe(true)
  })

  it('через toDraftSpec.due сессия собирает ровно N карточек к повторению (без добора новых и без n = 0)', () => {
    const spec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1')!
    const draftSpec = toDraftSpec(spec)
    const tasks = practiceTasks(spec.mode!, POOL, dueState(3), mulberry32(1), {
      listen: false,
      due: draftSpec.due === true,
      now: NOW,
    })
    expect(tasks).toHaveLength(3)
    expect(tasks.every((t) => t.kind === 'card')).toBe(true)
    // Порядок — по возрастанию срока повторения (самые срочные первыми).
    expect(tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))).toEqual([WORDS[0].id, WORDS[1].id, WORDS[2].id])
    // Слово без ответов (n = 0) с due в прошлом и новые слова не попали.
    for (const task of tasks) {
      const id = task.kind === 'card' ? task.word.id : ''
      expect(id).not.toBe(WORDS[27].id)
      expect(WORDS.slice(3, 27).some((w) => w.id === id)).toBe(false)
    }
  })

  it('обычные «Карточки» через тот же toDraftSpec.due === false дают 20 карточек с добором новых', () => {
    const spec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, '')!
    const draftSpec = toDraftSpec(spec)
    const tasks = practiceTasks(spec.mode!, POOL, dueState(3), mulberry32(1), {
      listen: false,
      due: draftSpec.due === true,
      now: NOW,
    })
    expect(tasks).toHaveLength(20)
    const ids = tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))
    expect(ids.slice(0, 3)).toEqual([WORDS[0].id, WORDS[1].id, WORDS[2].id])
    expect(ids.some((id) => !WORDS.slice(0, 3).some((w) => w.id === id))).toBe(true)
  })

  it('N > 20 с признаком due — 20 самых срочных карточек, подпись главной совпадает с числом карточек', () => {
    const spec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1')!
    const draftSpec = toDraftSpec(spec)
    const tasks = practiceTasks(spec.mode!, POOL, dueState(25), mulberry32(2), {
      listen: false,
      due: draftSpec.due === true,
      now: NOW,
    })
    expect(tasks).toHaveLength(20)
    const ids = tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))
    expect(ids).toEqual(WORDS.slice(0, 20).map((w) => w.id))
  })

  it('без слов к повторению сессия с due пустая — экран «В этом занятии нет заданий»', () => {
    const spec = specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1')!
    const draftSpec = toDraftSpec(spec)
    const empty = practiceTasks(spec.mode!, POOL, blankState(), mulberry32(3), {
      listen: false,
      due: draftSpec.due === true,
      now: NOW,
    })
    expect(empty).toEqual([])
  })
})
