import { describe, expect, it } from 'vitest'
import { DRAFT_KEY, DRAFT_TTL, DRAFT_VERSION, readDraft, saveDraft, type DraftSpec, type SessionDraft } from './draft'
import {
  QUICK_DRAFT_KEY,
  clearDraftFor,
  clearFinishedDraftFor,
  draftKeyFor,
  isQuickSpec,
  readDraftFor,
  readQuickDraft,
  saveDraftFor,
} from './draft-routing'
import type { Task } from './tasks'
import type { Word } from './types'

function word(n = 1): Word {
  return {
    id: 'greetings:сәлем-' + n,
    catId: 'greetings',
    kk: 'сәлем-' + n,
    ex: 'Сәлем, досым!',
    ru: { w: 'привет-' + n, ex: 'Привет, друг!' },
    en: { w: 'hello-' + n, ex: 'Hello, friend!' },
  }
}

const TASKS: Task[] = [
  { key: 'card-1', kind: 'card', stage: 'words', word: word() },
  { key: 'choice-2', kind: 'choice', stage: 'check', word: word(), dir: 'toKk', options: [word(), word(2)], correct: 0 },
]

const LESSON: DraftSpec = { kind: 'lesson', catId: 'greetings', lessonIndex: 0, mode: null }
const QUICK: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'quick' }
const MIX: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
const T0 = 1_700_000_000_000

function makeDraft(spec: DraftSpec, patch: Partial<SessionDraft> = {}): SessionDraft {
  return {
    v: DRAFT_VERSION,
    spec,
    savedAt: T0,
    tasks: TASKS,
    index: 1,
    ok: 1,
    bad: 0,
    mistakes: [],
    results: { 'card-1': true },
    startedAt: T0 - 60_000,
    xp0: 10,
    retry: false,
    ...patch,
  }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value)
    },
    removeItem: (key: string): void => {
      data.delete(key)
    },
  }
}

describe('маршрутизация черновика по занятию', () => {
  it('у «Тренировки дня» отдельный ключ, остальные занятия пишут в общий ключ', () => {
    expect(QUICK_DRAFT_KEY).not.toBe(DRAFT_KEY)
    expect(isQuickSpec(QUICK)).toBe(true)
    expect(isQuickSpec(LESSON)).toBe(false)
    expect(isQuickSpec(MIX)).toBe(false)
    expect(draftKeyFor(QUICK)).toBe(QUICK_DRAFT_KEY)
    expect(draftKeyFor(LESSON)).toBe(DRAFT_KEY)
    expect(draftKeyFor(MIX)).toBe(DRAFT_KEY)
  })

  it('черновик тренировки дня сохраняется в свой ключ с меткой вкладки', () => {
    const storage = memoryStorage()
    const draft = makeDraft(QUICK)
    expect(saveDraftFor(draft, storage)).toBe(true)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
    const raw = JSON.parse(storage.data.get(QUICK_DRAFT_KEY) as string) as { owner?: unknown }
    expect(typeof raw.owner).toBe('string')
    expect(readQuickDraft(T0 + 1000, storage)).toEqual(draft)
    expect(readDraftFor(QUICK, T0 + 1000, storage)).toEqual(draft)
  })

  it('ответы в тренировке дня не меняют и не удаляют черновик урока', () => {
    const storage = memoryStorage()
    const lesson = makeDraft(LESSON)
    expect(saveDraftFor(lesson, storage)).toBe(true)
    const quick = makeDraft(QUICK)
    expect(saveDraftFor(quick, storage)).toBe(true)
    // Тренировка ушла дальше по заданиям — в общем ключе по-прежнему черновик урока.
    expect(saveDraftFor(makeDraft(QUICK, { index: 2, ok: 2, results: { 'card-1': true, 'choice-2': true } }), storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(readDraftFor(LESSON, T0 + 2000, storage)).toEqual(lesson)
    expect(readQuickDraft(T0 + 2000, storage)?.index).toBe(2)
  })

  it('ответы в тренировке дня не меняют черновик обычной тренировки', () => {
    const storage = memoryStorage()
    const mix = makeDraft(MIX)
    expect(saveDraftFor(mix, storage)).toBe(true)
    expect(saveDraftFor(makeDraft(QUICK), storage)).toBe(true)
    expect(readDraftFor(MIX, T0 + 2000, storage)).toEqual(mix)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(true)
  })

  it('чтение тренировки дня не подхватывает черновик урока из общего ключа', () => {
    const storage = memoryStorage()
    expect(saveDraftFor(makeDraft(LESSON), storage)).toBe(true)
    expect(readDraftFor(QUICK, T0 + 1000, storage)).toBeNull()
    expect(readDraftFor(LESSON, T0 + 1000, storage)).not.toBeNull()
  })

  it('завершение тренировки дня очищает только её черновик', () => {
    const storage = memoryStorage()
    saveDraftFor(makeDraft(LESSON), storage)
    saveDraftFor(makeDraft(QUICK), storage)
    expect(clearFinishedDraftFor(QUICK, storage)).toBe(true)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(false)
    expect(readDraftFor(LESSON, T0 + 1000, storage)).toEqual(makeDraft(LESSON))
    // Повторное завершение безопасно.
    expect(clearFinishedDraftFor(QUICK, storage)).toBe(true)
  })

  it('завершение урока очищает только черновик урока', () => {
    const storage = memoryStorage()
    saveDraftFor(makeDraft(LESSON), storage)
    saveDraftFor(makeDraft(QUICK), storage)
    expect(clearFinishedDraftFor(LESSON, storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
    expect(readDraftFor(QUICK, T0 + 1000, storage)).toEqual(makeDraft(QUICK))
  })

  it('«Начать заново» уважает метку вкладки, а завершение занятия — нет', () => {
    const storage = memoryStorage()
    saveDraftFor(makeDraft(QUICK), storage)
    expect(clearDraftFor(QUICK, storage)).toBe(true)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(false)
    // Черновик записан другой вкладкой: «Начать заново» его не удаляет, завершение — удаляет.
    storage.data.set(QUICK_DRAFT_KEY, JSON.stringify({ ...makeDraft(QUICK), owner: 'other-tab' }))
    expect(clearDraftFor(QUICK, storage)).toBe(false)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(true)
    expect(clearFinishedDraftFor(QUICK, storage)).toBe(true)
    expect(storage.data.has(QUICK_DRAFT_KEY)).toBe(false)
  })

  it('слияние черновиков работает и для отдельного ключа тренировки дня', () => {
    const storage = memoryStorage()
    const late = makeDraft(QUICK, { index: 2, ok: 2, savedAt: T0 + 100, results: { 'card-1': true, 'choice-2': true } })
    const early = makeDraft(QUICK, { index: 1, ok: 1, savedAt: T0 + 50, results: { 'card-1': true } })
    expect(saveDraftFor(late, storage)).toBe(true)
    expect(saveDraftFor(early, storage)).toBe(true)
    const merged = readQuickDraft(T0 + 1000, storage)
    expect(merged?.index).toBe(2)
    expect(merged?.results).toEqual({ 'card-1': true, 'choice-2': true })
    expect(merged?.savedAt).toBe(T0 + 100)
  })

  it('старые черновики уроков и обычных тренировок читаются из общего ключа', () => {
    const storage = memoryStorage()
    const lesson = makeDraft(LESSON)
    const mix = makeDraft(MIX)
    // Так их писал прежний код — напрямую в общий ключ черновика.
    expect(saveDraft(lesson, storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(readDraft(T0 + 1000, storage)).toEqual(lesson)
    expect(readDraftFor(LESSON, T0 + 1000, storage)).toEqual(lesson)
    expect(saveDraft(mix, storage)).toBe(true)
    expect(readDraftFor(MIX, T0 + 1000, storage)).toEqual(mix)
    expect(DRAFT_TTL).toBeGreaterThan(0)
  })
})
