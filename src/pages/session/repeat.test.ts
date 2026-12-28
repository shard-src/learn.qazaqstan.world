import { describe, expect, it } from 'vitest'
import { DRAFT_VERSION, normalizeDraft, type SessionDraft } from '@/lib/draft'
import { lessonTasks, type Task } from '@/lib/tasks'
import type { CategoryData, Course, MorphItem, QuizItem, Word } from '@/lib/types'
import {
  REPEAT_ATTEMPTS,
  addSeenTasks,
  draftForSave,
  freshTasks,
  orderByStages,
  restoreSeen,
  restoreSeenInto,
  taskSignature,
  taskSignatures,
} from './repeat'

function word(n: number): Word {
  const kk = 'сөз' + n
  return {
    id: 'greetings:' + kk,
    catId: 'greetings',
    kk,
    ex: 'Мен ' + kk + ' айттым.',
    ru: { w: 'слово-' + n, ex: 'Я сказал слово-' + n + '.' },
    en: { w: 'word-' + n, ex: 'I said word-' + n + '.' },
  }
}

const COURSE = { lessonSize: 25, lessonsPerCategory: 4, categories: [], grammar: [] } as unknown as Course

function data(): CategoryData {
  const words = Array.from({ length: 25 }, (_, i) => word(i + 1))
  const morph: MorphItem[] = Array.from({ length: 10 }, (_, i) => ({
    blocks: ['сөз', '-тар-' + i],
    wrong: ['-лар-' + i],
    ru: { prompt: 'слова-' + i, hint: '' },
    en: { prompt: 'words-' + i, hint: '' },
  }))
  const quiz: QuizItem[] = Array.from({ length: 6 }, (_, i) => ({
    options: { kk: ['әке', 'ана', 'бала', 'үй'] },
    correct: i % 4,
    ru: { q: 'Вопрос-' + i, why: 'Потому что-' + i },
    en: { q: 'Question-' + i, why: 'Because-' + i },
  }))
  return { id: 'greetings', words, morph, quiz }
}

/** Детерминированный генератор: одинаковый seed даёт одну и ту же сборку заданий. */
function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

describe('повтор занятия: новые задания из пула', () => {
  it('подпись различает вид задания, слово и направление выбора, но не зависит от ключа', () => {
    const w = word(1)
    const a: Task = { key: 'card-1', kind: 'card', stage: 'words', word: w }
    const b: Task = { key: 'card-99', kind: 'card', stage: 'words', word: w }
    const c: Task = { key: 'type-2', kind: 'type', stage: 'check', word: w }
    const d: Task = { key: 'choice-3', kind: 'choice', stage: 'check', word: w, dir: 'toKk', options: [w, word(2)], correct: 0 }
    const e: Task = { key: 'choice-4', kind: 'choice', stage: 'check', word: w, dir: 'fromKk', options: [w, word(2)], correct: 0 }
    expect(taskSignature(a)).toBe(taskSignature(b))
    expect(taskSignature(a)).not.toBe(taskSignature(c))
    expect(taskSignature(d)).not.toBe(taskSignature(e))
    expect(taskSignature(d)).not.toBe(taskSignature({ ...d, word: word(2) }))
  })

  it('freshTasks исключает пройденные задания и дубли внутри набора', () => {
    const w1 = word(1)
    const w2 = word(2)
    const seen = taskSignatures([{ key: 'card-1', kind: 'card', stage: 'words', word: w1 }])
    const fresh = freshTasks(
      (attempt) =>
        attempt === 0
          ? [
              { key: 'card-2', kind: 'card', stage: 'words', word: w1 },
              { key: 'type-3', kind: 'type', stage: 'check', word: w2 },
            ]
          : [
              { key: 'type-5', kind: 'type', stage: 'check', word: w2 },
              { key: 'card-6', kind: 'card', stage: 'words', word: w2 },
            ],
      seen,
    )
    expect(fresh.map((task) => task.key)).toEqual(['type-3', 'card-6'])
  })

  it('если новых заданий нет — возвращается пустой список', () => {
    const first = lessonTasks(COURSE, data(), 0, seeded(7))
    expect(first.length).toBeGreaterThan(0)
    const seen = taskSignatures(first)
    // та же сборка с тем же seed — все подписи уже пройдены
    const fresh = freshTasks(() => lessonTasks(COURSE, data(), 0, seeded(7)), seen)
    expect(fresh).toEqual([])
  })

  it('другая сборка из пула урока даёт только новые задания', () => {
    const first = lessonTasks(COURSE, data(), 0, seeded(1))
    const seen = taskSignatures(first)
    const fresh = freshTasks((attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)), seen)
    expect(fresh.length).toBeGreaterThan(0)
    for (const task of fresh) expect(seen.has(taskSignature(task))).toBe(false)
    // внутри повтора нет двух одинаковых по смыслу заданий
    expect(new Set(fresh.map(taskSignature)).size).toBe(fresh.length)
  })

  it('orderByStages выстраивает задания урока по этапам, сохраняя порядок внутри этапа', () => {
    const w = word(1)
    const tasks: Task[] = [
      { key: 'type-1', kind: 'type', stage: 'check', word: w },
      { key: 'sentence-2', kind: 'sentence', stage: 'sentences', word: w, parts: [{ text: 'Сәлем', punct: '' }], bank: [{ text: 'Сәлем', punct: '' }] },
      { key: 'card-3', kind: 'card', stage: 'words', word: w },
      { key: 'choice-4', kind: 'choice', stage: 'check', word: w, dir: 'toKk', options: [w, word(2)], correct: 0 },
    ]
    expect(orderByStages(tasks).map((task) => task.key)).toEqual(['card-3', 'sentence-2', 'type-1', 'choice-4'])
  })

  it('повтор не длиннее исходного набора: берутся только первые limit свежих заданий', () => {
    const build = (attempt: number): Task[] =>
      Array.from({ length: 20 }, (_, i) => ({
        key: 'card-' + attempt + '-' + i,
        kind: 'card' as const,
        stage: 'words' as const,
        word: word(100 + attempt * 20 + i),
      }))
    const fresh = freshTasks(build, new Set<string>(), 6, 12)
    expect(fresh).toHaveLength(12)
    expect(fresh.map((task) => task.key)).toEqual(Array.from({ length: 12 }, (_, i) => 'card-0-' + i))
  })

  it('при нехватке свежих заданий в первой сборке добор из следующих не превышает лимит', () => {
    const seen = taskSignatures([{ key: 'card-1', kind: 'card', stage: 'words', word: word(1) }])
    const fresh = freshTasks(
      (attempt): Task[] =>
        attempt === 0
          ? [
              { key: 'card-a', kind: 'card', stage: 'words', word: word(1) },
              { key: 'card-b', kind: 'card', stage: 'words', word: word(2) },
              { key: 'card-c', kind: 'card', stage: 'words', word: word(3) },
              { key: 'card-d', kind: 'card', stage: 'words', word: word(3) },
            ]
          : attempt === 1
            ? [
                { key: 'type-e', kind: 'type', stage: 'check', word: word(4) },
                { key: 'type-f', kind: 'type', stage: 'check', word: word(5) },
                { key: 'type-g', kind: 'type', stage: 'check', word: word(6) },
              ]
            : [{ key: 'type-h', kind: 'type', stage: 'check', word: word(7) }],
      seen,
      6,
      4,
    )
    expect(fresh.map((task) => task.key)).toEqual(['card-b', 'card-c', 'type-e', 'type-f'])
  })

  it('если новых заданий нет вовсе — пустой список даже с лимитом', () => {
    const build = (): Task[] => [{ key: 'card-x', kind: 'card', stage: 'words', word: word(1) }]
    const seen = taskSignatures(build())
    expect(freshTasks(build, seen, 6, 20)).toEqual([])
  })
})

describe('повтор занятия: пройденные задания копятся за весь сеанс страницы', () => {
  it('addSeenTasks добавляет подписи к уже виденным и не меняет исходный набор', () => {
    const card1: Task = { key: 'card-1', kind: 'card', stage: 'words', word: word(1) }
    const card2: Task = { key: 'card-2', kind: 'card', stage: 'words', word: word(2) }
    const before = taskSignatures([card1])
    const after = addSeenTasks(before, [card2])
    expect(before.has(taskSignature(card2))).toBe(false)
    expect(before.size).toBe(1)
    expect(after.has(taskSignature(card1))).toBe(true)
    expect(after.has(taskSignature(card2))).toBe(true)
  })

  it('после «Работы над ошибками» повтор не возвращает задания первого занятия (регрессия)', () => {
    const lesson = lessonTasks(COURSE, data(), 0, seeded(1))
    const mistakes = lesson.filter((task) => task.kind === 'card').slice(0, 4)
    expect(mistakes.length).toBeGreaterThan(0)
    // Как было до исправления: seen помнил только задания повтора ошибок (сброс в start/restore).
    const forgotten = taskSignatures(mistakes)
    const oldRepeat = freshTasks((attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)), forgotten)
    expect(oldRepeat.some((task) => taskSignatures(lesson).has(taskSignature(task)))).toBe(true)
    // Как стало: start и retryMistakes копят подписи всех показанных заданий сеанса.
    let seen = addSeenTasks(new Set<string>(), lesson)
    seen = addSeenTasks(seen, mistakes)
    const fresh = freshTasks((attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)), seen)
    expect(fresh.length).toBeGreaterThan(0)
    for (const task of fresh) {
      expect(seen.has(taskSignature(task))).toBe(false)
      expect(taskSignatures(lesson).has(taskSignature(task))).toBe(false)
    }
  })
})

describe('повтор занятия: восстановление seen из черновика после перезагрузки', () => {
  it('restoreSeen восстанавливает подписи из seen черновика и его заданий и не меняет исходный набор', () => {
    const taskA: Task = { key: 'card-1', kind: 'card', stage: 'words', word: word(1) }
    const taskB: Task = { key: 'type-2', kind: 'type', stage: 'check', word: word(2) }
    const prior = new Set(['old:sig'])
    const restored = restoreSeen(prior, { seen: ['card:saved-extra', taskSignature(taskA)], tasks: [taskB] })
    expect(prior.size).toBe(1)
    expect(restored.has('old:sig')).toBe(true)
    expect(restored.has('card:saved-extra')).toBe(true)
    expect(restored.has(taskSignature(taskA))).toBe(true)
    expect(restored.has(taskSignature(taskB))).toBe(true)
    expect(restored.size).toBe(4)
  })

  it('старый черновик без seen восстанавливает seen только из своих заданий', () => {
    const taskA: Task = { key: 'card-1', kind: 'card', stage: 'words', word: word(1) }
    const restored = restoreSeen(new Set(), { tasks: [taskA] })
    expect(restored).toEqual(new Set([taskSignature(taskA)]))
  })

  it('перезагрузка посреди «Работы над ошибками»: «Пройти ещё раз» не возвращает задания первого занятия (регрессия)', () => {
    const lesson = lessonTasks(COURSE, data(), 0, seeded(1))
    const mistakes = lesson.filter((task) => task.kind === 'card').slice(0, 4)
    expect(mistakes.length).toBeGreaterThan(0)
    const lessonSignatures = taskSignatures(lesson)
    const mistakeSignatures = taskSignatures(mistakes)
    // Как было до исправления: после перезагрузки seen восстанавливался только из задач черновика
    // повтора ошибок — задания первого занятия забывались.
    const forgotten = restoreSeen(new Set(), { tasks: mistakes })
    const oldRepeat = freshTasks((attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)), forgotten)
    expect(oldRepeat.some((task) => lessonSignatures.has(taskSignature(task)))).toBe(true)
    // Как стало: черновик повтора хранит seen сеанса (задания урока и ошибки), restoreSeen их возвращает.
    const draftSeen = Array.from(addSeenTasks(addSeenTasks(new Set<string>(), lesson), mistakes))
    for (const signature of lessonSignatures) expect(draftSeen).toContain(signature)
    const restored = restoreSeen(new Set(), { seen: draftSeen, tasks: mistakes })
    const fresh = freshTasks((attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)), restored, REPEAT_ATTEMPTS, lesson.length)
    expect(fresh.length).toBeGreaterThan(0)
    for (const task of fresh) {
      const signature = taskSignature(task)
      expect(restored.has(signature)).toBe(false)
      expect(lessonSignatures.has(signature)).toBe(false)
      expect(mistakeSignatures.has(signature)).toBe(false)
    }
    // лимит повтора прежний — длина полного занятия, а не черновика повтора ошибок
    expect(fresh.length).toBeLessThanOrEqual(lesson.length)
  })
})

describe('повтор занятия: снимок черновика для сохранения (draftForSave)', () => {
  const SPEC = { kind: 'lesson' as const, catId: 'greetings', lessonIndex: 0, mode: null }
  const task1: Task = { key: 'card-1', kind: 'card', stage: 'words', word: word(1) }
  const task2: Task = { key: 'type-2', kind: 'type', stage: 'check', word: word(2) }
  const extra = 'quiz:другой вопрос'
  const seen = new Set([extra, taskSignature(task1)])
  const source = {
    spec: SPEC,
    tasks: [task1, task2],
    index: 1,
    ok: 1,
    bad: 0,
    mistakes: [],
    results: { 'card-1': true },
    startedAt: 1_000,
    xp0: 10,
    retry: true,
  }

  it('между заданиями сохраняет занятие и seen сеанса в черновик, который читается схемой', () => {
    const draft = draftForSave(source, seen, 2_000)
    expect(draft.v).toBe(DRAFT_VERSION)
    expect(draft.spec).toEqual(SPEC)
    expect(draft.tasks).toEqual([task1, task2])
    expect(draft.index).toBe(1)
    expect(draft.ok).toBe(1)
    expect(draft.bad).toBe(0)
    expect(draft.mistakes).toEqual([])
    expect(draft.results).toEqual({ 'card-1': true })
    expect(draft.startedAt).toBe(1_000)
    expect(draft.xp0).toBe(10)
    expect(draft.retry).toBe(true)
    expect(draft.savedAt).toBe(2_000)
    expect(draft.seen).toEqual([extra, taskSignature(task1)])
    expect(normalizeDraft(JSON.parse(JSON.stringify(draft)), 2_000 + 10)).toEqual(draft)
  })

  it('сразу после ответа сдвигает позицию и сохраняет seen, не теряя его и не мутируя набор', () => {
    const before = new Set(seen)
    const draft = draftForSave(source, seen, 2_500, { taskKey: 'type-2', good: false })
    expect(draft.index).toBe(2)
    expect(draft.ok).toBe(1)
    expect(draft.bad).toBe(1)
    expect(draft.mistakes).toEqual(['type-2'])
    expect(draft.results).toEqual({ 'card-1': true, 'type-2': false })
    expect(draft.seen).toEqual([extra, taskSignature(task1)])
    expect(seen).toEqual(before)
    expect(normalizeDraft(JSON.parse(JSON.stringify(draft)), 2_500 + 10)).toEqual(draft)
  })

  it('снимок повтора ошибок после перезагрузки не даёт повторить задания урока (регрессия)', () => {
    const lesson = lessonTasks(COURSE, data(), 0, seeded(1))
    const mistakes = lesson.filter((task) => task.kind === 'card').slice(0, 2)
    const sessionSeen = addSeenTasks(addSeenTasks(new Set<string>(), lesson), mistakes)
    const snapshot = draftForSave(
      { spec: SPEC, tasks: mistakes, index: 0, ok: 0, bad: 0, mistakes: [], results: {}, startedAt: 1_000, xp0: 10, retry: true },
      sessionSeen,
      2_000,
    )
    const reloaded = normalizeDraft(JSON.parse(JSON.stringify(snapshot)), 2_000 + 10)
    expect(reloaded).not.toBeNull()
    const restored = restoreSeen(new Set(), reloaded!)
    const fresh = freshTasks(
      (attempt) => lessonTasks(COURSE, data(), 0, seeded(attempt + 2)),
      restored,
      REPEAT_ATTEMPTS,
      lesson.length,
    )
    expect(fresh.length).toBeGreaterThan(0)
    for (const task of fresh) {
      expect(taskSignatures(lesson).has(taskSignature(task))).toBe(false)
      expect(taskSignatures(mistakes).has(taskSignature(task))).toBe(false)
    }
  })
})


describe('повтор занятия: восстановление seen прямо в ref (restoreSeenInto)', () => {
  const SPEC = { kind: 'lesson' as const, catId: 'greetings', lessonIndex: 0, mode: null }
  const taskA: Task = { key: 'card-1', kind: 'card', stage: 'words', word: word(1) }
  const taskB: Task = { key: 'type-2', kind: 'type', stage: 'check', word: word(2) }

  function draft(patch: Partial<SessionDraft> = {}): SessionDraft {
    return {
      v: DRAFT_VERSION,
      spec: SPEC,
      savedAt: 2_000,
      tasks: [taskA, taskB],
      index: 0,
      ok: 0,
      bad: 0,
      mistakes: [],
      results: {},
      startedAt: 1_000,
      xp0: 0,
      retry: false,
      ...patch,
    }
  }

  it('заменяет ref.current новым набором из prior, seen черновика и его заданий', () => {
    const prior = new Set(['old:sig'])
    const ref = { current: prior }
    restoreSeenInto(ref, draft({ seen: ['card:saved-extra', taskSignature(taskA)] }))
    // входной набор не мутирован, а ref получил новый объект
    expect(prior.size).toBe(1)
    expect(ref.current).not.toBe(prior)
    expect(ref.current.has('old:sig')).toBe(true)
    expect(ref.current.has('card:saved-extra')).toBe(true)
    expect(ref.current.has(taskSignature(taskA))).toBe(true)
    expect(ref.current.has(taskSignature(taskB))).toBe(true)
    expect(ref.current.size).toBe(4)
  })

  it('старый черновик без seen восстанавливает подписи только из своих заданий', () => {
    const ref = { current: new Set<string>(['old:sig']) }
    restoreSeenInto(ref, draft({ seen: undefined, tasks: [taskA] }))
    expect(ref.current).toEqual(new Set(['old:sig', taskSignature(taskA)]))
  })

  it('повторный вызов копит подписи, а не теряет уже восстановленные', () => {
    const ref = { current: new Set<string>() }
    restoreSeenInto(ref, draft({ seen: ['a'], tasks: [taskA] }))
    restoreSeenInto(ref, draft({ seen: ['b'], tasks: [taskB] }))
    expect(ref.current.has('a')).toBe(true)
    expect(ref.current.has('b')).toBe(true)
    expect(ref.current.has(taskSignature(taskA))).toBe(true)
    expect(ref.current.has(taskSignature(taskB))).toBe(true)
    expect(ref.current.size).toBe(4)
  })
})
