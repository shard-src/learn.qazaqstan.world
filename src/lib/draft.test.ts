import { describe, expect, it } from 'vitest'
import {
  DRAFT_KEY,
  DRAFT_TTL,
  DRAFT_VERSION,
  MAX_SEEN,
  MAX_SEEN_SIGNATURE,
  TEST_DRAFT_KEY,
  TEST_DRAFT_VERSION,
  clearDraft,
  clearDraftForSpec,
  clearTestDraft,
  draftAfterAnswer,
  draftPosition,
  mayReplaceDraft,
  mergeDrafts,
  normalizeDraft,
  normalizeTestDraft,
  readDraft,
  readTestDraft,
  sameSpec,
  saveDraft,
  saveTestDraft,
  type DraftSpec,
  type SessionDraft,
  type TestDraft,
} from './draft'
import type { TestQuestion, TypedQuestion } from './leveltest'
import { STORE_KEY } from './store'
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

function sampleTasks(): Task[] {
  const w = word()
  return [
    { key: 'card-1', kind: 'card', stage: 'words', word: w },
    { key: 'choice-2', kind: 'choice', stage: 'check', word: w, dir: 'toKk', options: [w, word(2)], correct: 0 },
    { key: 'type-3', kind: 'type', stage: 'check', word: w },
    {
      key: 'sentence-4',
      kind: 'sentence',
      stage: 'sentences',
      word: w,
      parts: [
        { text: 'Сәлем', punct: ',' },
        { text: 'досым', punct: '!' },
      ],
      bank: [
        { text: 'досым', punct: '!' },
        { text: 'Сәлем', punct: ',' },
      ],
    },
    {
      key: 'morph-5',
      kind: 'morph',
      stage: 'morph',
      item: {
        blocks: ['кітап', '-тар'],
        wrong: ['-лар'],
        ru: { prompt: 'книги', hint: '' },
        en: { prompt: 'books', hint: '' },
      },
      bank: ['кітап', '-тар', '-лар'],
    },
    {
      key: 'quiz-6',
      kind: 'quiz',
      stage: 'grammar',
      item: {
        options: { kk: ['а', 'ә'] },
        correct: 1,
        ru: { q: 'вопрос', why: 'ответ' },
        en: { q: 'question', why: 'answer' },
      },
    },
    {
      key: 'cloze-7',
      kind: 'cloze',
      stage: 'context',
      word: w,
      before: 'Мен',
      after: 'айттым',
      form: 'сәлем',
      options: [w, word(2)],
      correct: 1,
    },
    { key: 'translate-8', kind: 'translate', stage: 'context', word: w, options: [w, word(2)], correct: 0 },
    { key: 'listen-9', kind: 'listen', stage: 'context', word: w, options: [w, word(2)], correct: 0 },
    { key: 'match-10', kind: 'match', stage: 'context', words: [w, word(2)] },
  ]
}

const SPEC: DraftSpec = { kind: 'lesson', catId: 'greetings', lessonIndex: 1, mode: null }
const T0 = 1_700_000_000_000

function makeDraft(patch: Partial<SessionDraft> = {}): SessionDraft {
  return {
    v: DRAFT_VERSION,
    spec: SPEC,
    savedAt: T0,
    tasks: sampleTasks(),
    index: 2,
    ok: 2,
    bad: 0,
    mistakes: [],
    results: { 'card-1': true, 'choice-2': true },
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

describe('константы черновика', () => {
  it('живёт в отдельном ключе и имеет отдельную версию схемы', () => {
    expect(DRAFT_KEY).not.toBe(STORE_KEY)
    expect(DRAFT_VERSION).toBe(1)
    expect(DRAFT_TTL).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('sameSpec сравнивает занятие по виду, теме, уроку и режиму', () => {
    expect(sameSpec(SPEC, { ...SPEC })).toBe(true)
    expect(sameSpec(SPEC, { ...SPEC, lessonIndex: 2 })).toBe(false)
    expect(sameSpec(SPEC, { ...SPEC, catId: 'food' })).toBe(false)
    const practice: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
    expect(sameSpec(practice, { ...practice })).toBe(true)
    expect(sameSpec(practice, { ...practice, mode: 'cards' })).toBe(false)
    expect(sameSpec(SPEC, practice)).toBe(false)
  })

  it('sameSpec различает сессию «Повторить» с главной и обычные «Карточки»', () => {
    const cards: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'cards' }
    const review: DraftSpec = { ...cards, due: true }
    expect(sameSpec(review, { ...review })).toBe(true)
    expect(sameSpec(cards, review)).toBe(false)
    expect(sameSpec(cards, { ...cards, due: false })).toBe(true)
  })
})

describe('счётчик позиции черновика', () => {
  it('показывает номер текущего задания, пока идут задания', () => {
    expect(draftPosition(0, 68)).toBe(1)
    expect(draftPosition(1, 68)).toBe(2)
    expect(draftPosition(67, 68)).toBe(68)
  })

  it('после последнего ответа не выходит за общее число заданий', () => {
    expect(draftPosition(68, 68)).toBe(68)
    expect(draftPosition(100, 68)).toBe(68)
    expect(draftPosition(1, 1)).toBe(1)
    expect(draftPosition(1, 0)).toBe(0)
  })

  it('отрицательный индекс не даёт номер меньше первого', () => {
    expect(draftPosition(-1, 10)).toBe(1)
  })
})

describe('чтение и запись', () => {
  it('сохраняет и читает черновик со всеми видами заданий', () => {
    const storage = memoryStorage()
    const draft = makeDraft()
    expect(saveDraft(draft, storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(storage.data.has(STORE_KEY)).toBe(false)
    const loaded = readDraft(T0 + 1000, storage)
    expect(loaded).toEqual(draft)
    expect(loaded?.tasks.map((task) => task.kind)).toEqual([
      'card',
      'choice',
      'type',
      'sentence',
      'morph',
      'quiz',
      'cloze',
      'translate',
      'listen',
      'match',
    ])
  })

  it('сохраняет черновик тренировки', () => {
    const storage = memoryStorage()
    const practice: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
    const draft = makeDraft({ spec: practice, retry: true, mistakes: ['card-1'], results: { 'card-1': false } })
    expect(saveDraft(draft, storage)).toBe(true)
    expect(readDraft(T0, storage)).toEqual(draft)
  })

  it('черновик сессии повторения с главной сохраняется и восстанавливается', () => {
    const storage = memoryStorage()
    const spec: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'cards', due: true }
    const draft = makeDraft({ spec })
    expect(saveDraft(draft, storage)).toBe(true)
    expect(readDraft(T0 + 1000, storage)).toEqual(draft)
    expect(mayReplaceDraft(readDraft(T0 + 1000, storage), { ...spec }, 0)).toBe(true)
    expect(mayReplaceDraft(readDraft(T0 + 1000, storage), { ...spec, due: undefined }, 0)).toBe(false)
  })

  it('старый черновик обычных «Карточек» без признака due читается как раньше', () => {
    const storage = memoryStorage()
    const spec: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'cards' }
    const draft = makeDraft({ spec })
    expect(saveDraft(draft, storage)).toBe(true)
    const loaded = readDraft(T0, storage)
    expect(loaded).toEqual(draft)
    expect(loaded?.spec.due).toBeUndefined()
    // Мусорный признак due не проходит проверку схемы.
    expect(normalizeDraft({ ...draft, spec: { ...spec, due: 'yes' } }, T0)).toBeNull()
  })

  it('черновик режима weak проходит normalizeDraft', () => {
    const storage = memoryStorage()
    const spec: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'weak' }
    const draft = makeDraft({ spec })
    expect(saveDraft(draft, storage)).toBe(true)
    expect(readDraft(T0, storage)).toEqual(draft)
  })

  it('черновик режима quick («Тренировка дня») переживает normalizeDraft и не теряет ответы', () => {
    const storage = memoryStorage()
    const spec: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'quick' }
    const draft = makeDraft({
      spec,
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
    })
    expect(saveDraft(draft, storage)).toBe(true)
    const raw = storage.data.get(DRAFT_KEY) as string
    expect(normalizeDraft(JSON.parse(raw), T0)?.spec).toEqual(spec)
    expect(readDraft(T0, storage)).toEqual(draft)
    expect(readDraft(T0, storage)?.results).toEqual({ 'card-1': true, 'choice-2': true, 'type-3': true })
  })

  it('clearDraft удаляет черновик и не падает без него', () => {
    const storage = memoryStorage()
    saveDraft(makeDraft(), storage)
    clearDraft(storage)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
    expect(readDraft(T0, storage)).toBeNull()
    expect(() => clearDraft(storage)).not.toThrow()
  })
})

describe('черновик после ответа и чужое занятие', () => {
  it('после ответа сдвигает позицию на следующее задание и сохраняет счётчики', () => {
    const base = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true } })
    const after = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 2,
      ok: 2,
      bad: 0,
      mistakes: [],
      results: base.results,
      taskKey: 'type-3',
      good: true,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: false,
      savedAt: T0 + 1000,
    })
    expect(after.index).toBe(3)
    expect(after.ok).toBe(3)
    expect(after.bad).toBe(0)
    expect(after.results['type-3']).toBe(true)
    expect(after.mistakes).toEqual([])

    const storage = memoryStorage()
    saveDraft(after, storage)
    const loaded = readDraft(T0 + 2000, storage)
    // Перезагрузка до «Дальше» открывает уже следующее задание, а не оплаченное заново.
    expect(loaded?.index).toBe(3)
    expect(loaded?.ok).toBe(3)
    expect(loaded?.results['type-3']).toBe(true)
  })

  it('неверный ответ учитывает ошибку и ключ задания для повтора', () => {
    const base = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true } })
    const after = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 2,
      ok: 2,
      bad: 0,
      mistakes: [],
      results: base.results,
      taskKey: 'type-3',
      good: false,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: false,
      savedAt: T0 + 1000,
    })
    expect(after.index).toBe(3)
    expect(after.ok).toBe(2)
    expect(after.bad).toBe(1)
    expect(after.results['type-3']).toBe(false)
    expect(after.mistakes).toEqual(['type-3'])
    expect(normalizeDraft(after, T0 + 2000)).toEqual(after)
  })

  it('после последнего ответа индекс равен числу заданий и такой черновик читается', () => {
    const base = makeDraft({ index: 9, ok: 8, bad: 1, mistakes: ['card-1'], results: { 'card-1': false } })
    const after = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 9,
      ok: 8,
      bad: 1,
      mistakes: ['card-1'],
      results: base.results,
      taskKey: 'match-10',
      good: true,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: false,
      savedAt: T0 + 1000,
    })
    expect(after.index).toBe(base.tasks.length)
    expect(after.ok).toBe(9)
    expect(normalizeDraft(after, T0 + 2000)).toEqual(after)
    // Неполные счётчики при index = tasks.length — повреждённый черновик.
    expect(normalizeDraft({ ...after, ok: 5, bad: 0 }, T0 + 2000)).toBeNull()
  })

  it('чужой черновик не затирается до первого ответа', () => {
    const storage = memoryStorage()
    const lessonDraft = makeDraft({ index: 1, ok: 1, bad: 0, results: { 'card-1': true } })
    saveDraft(lessonDraft, storage)
    const practice: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
    const stored = readDraft(T0 + 1000, storage)
    expect(mayReplaceDraft(stored, practice, 0)).toBe(false)
    expect(readDraft(T0 + 1000, storage)).toEqual(lessonDraft)
    expect(mayReplaceDraft(stored, practice, 1)).toBe(true)
    expect(mayReplaceDraft(stored, SPEC, 0)).toBe(true)
    expect(mayReplaceDraft(null, practice, 0)).toBe(true)
  })
})

describe('срок жизни', () => {
  it('черновик помоложе 7 дней читается', () => {
    const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify(makeDraft()) })
    expect(readDraft(T0 + DRAFT_TTL, storage)).not.toBeNull()
  })

  it('просроченный черновик не читается и удаляется', () => {
    const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify(makeDraft()) })
    expect(readDraft(T0 + DRAFT_TTL + 1, storage)).toBeNull()
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
  })

  it('черновик из будущего и с началом позже сохранения отбрасывается', () => {
    expect(normalizeDraft(makeDraft(), T0 - 1)).toBeNull()
    expect(normalizeDraft(makeDraft({ startedAt: T0 + 1 }), T0)).toBeNull()
    expect(normalizeDraft(makeDraft({ startedAt: 0 }), T0)).toBeNull()
  })
})

describe('битые данные', () => {
  it('битый JSON, не объект и чужая версия дают null и очищают ключ', () => {
    const raw = [
      '{not json',
      '"строка"',
      '[]',
      'null',
      JSON.stringify({ ...makeDraft(), v: 2 }),
      JSON.stringify({ ...makeDraft(), v: '1' }),
    ]
    for (const text of raw) {
      const storage = memoryStorage({ [DRAFT_KEY]: text })
      expect(readDraft(T0, storage)).toBeNull()
      expect(storage.data.has(DRAFT_KEY)).toBe(false)
    }
  })

  it('пустой ключ даёт null', () => {
    expect(readDraft(T0, memoryStorage())).toBeNull()
    expect(readDraft(T0, memoryStorage({ [DRAFT_KEY]: '' }))).toBeNull()
  })

  it('некорректные поля и задания отбрасываются', () => {
    const base = makeDraft()
    const withTask = (index: number, patch: Record<string, unknown>) => {
      const tasks = base.tasks.map((task, i) => (i === index ? { ...task, ...patch } : task))
      return { ...base, tasks }
    }
    const bad: unknown[] = [
      null,
      { ...base, spec: null },
      { ...base, spec: { ...SPEC, kind: 'test' } },
      { ...base, spec: { ...SPEC, catId: '' } },
      { ...base, spec: { ...SPEC, mode: 'mix' } },
      { ...base, spec: { kind: 'lesson', catId: 'greetings', lessonIndex: -1, mode: null } },
      { ...base, spec: { kind: 'practice', catId: 'all', lessonIndex: 0, mode: 'mix' } },
      { ...base, spec: { kind: 'practice', catId: 'all', lessonIndex: -1, mode: '' } },
      { ...base, spec: { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'unknown' } },
      { ...base, spec: { kind: 'practice', catId: 'all', lessonIndex: -1, mode: null } },
      { ...base, savedAt: 'вчера' },
      { ...base, savedAt: 0 },
      { ...base, xp0: -1 },
      { ...base, xp0: Number.NaN },
      { ...base, tasks: [] },
      { ...base, tasks: 'нет' },
      { ...base, index: -1 },
      { ...base, index: 1.5 },
      { ...base, index: base.tasks.length },
      { ...base, ok: -1 },
      { ...base, ok: 2, bad: 1 },
      { ...base, mistakes: ['нет-такого'] },
      { ...base, mistakes: [1] },
      { ...base, results: { 'нет-такого': true } },
      { ...base, results: { 'card-1': 'да' } },
      { ...base, results: { ['__proto__']: true } },
      { ...base, results: [] },
      { ...base, retry: 'нет' },
      { ...base, tasks: [base.tasks[0], base.tasks[0]] },
      withTask(0, { kind: 'unknown' }),
      withTask(0, { stage: 'unknown' }),
      withTask(0, { key: '' }),
      withTask(0, { word: null }),
      withTask(0, { word: { ...word(), ru: null } }),
      withTask(1, { dir: 'sideways' }),
      withTask(1, { options: [] }),
      withTask(1, { correct: 5 }),
      withTask(2, { word: { ...word(), kk: 42 } }),
      withTask(3, { parts: [] }),
      withTask(3, { bank: [{ text: 'одно', punct: '' }] }),
      withTask(4, { bank: [] }),
      withTask(4, { item: { blocks: [] } }),
      withTask(5, { item: { options: { kk: ['а'] }, correct: 1, ru: { q: 'q', why: 'w' }, en: { q: 'q', why: 'w' } } }),
      withTask(5, { item: { options: { kk: 'а' }, correct: 0, ru: { q: 'q', why: 'w' }, en: { q: 'q', why: 'w' } } }),
      withTask(5, { item: { options: { kk: 'а', ru: ['а'], en: ['a'] }, correct: 0, ru: { q: 'q', why: 'w' }, en: { q: 'q', why: 'w' } } }),
      withTask(5, { item: { options: { ru: ['а', 'б'], en: ['a'] }, correct: 1, ru: { q: 'q', why: 'w' }, en: { q: 'q', why: 'w' } } }),
      withTask(5, { item: { options: { ru: ['а', 'б'], en: ['a'] }, correct: 0, ru: { q: 'q', why: 'w' }, en: { q: 'q', why: 'w' } } }),
      withTask(5, { item: { options: { ru: ['а'], en: ['a'] }, correct: 0, ru: { q: 'q' }, en: { q: 'q', why: 'w' } } }),
      withTask(6, { form: null }),
      withTask(7, { options: [{ ...word(), en: { w: 'x' } }] }),
      withTask(9, { words: [] }),
    ]
    for (const item of bad) {
      expect(normalizeDraft(item, T0 + 1000)).toBeNull()
    }
  })

  it('валидный черновик нормализуется с сохранёнными полями', () => {
    const draft = makeDraft({ mistakes: ['choice-2'], results: { 'card-1': true, 'choice-2': false } })
    expect(normalizeDraft(JSON.parse(JSON.stringify(draft)), T0 + 10)).toEqual(draft)
  })

  it('старый черновик с id слов в верхнем регистре валиден и приводит id к нижнему', () => {
    const upperWord = (w: Word): Word => ({ ...w, id: w.id.toUpperCase() })
    const base = makeDraft({ mistakes: ['choice-2'], results: { 'card-1': true, 'choice-2': false } })
    const old = {
      ...base,
      tasks: base.tasks.map((task) => {
        switch (task.kind) {
          case 'card':
          case 'type':
          case 'sentence':
            return { ...task, word: upperWord(task.word) }
          case 'choice':
          case 'cloze':
          case 'translate':
          case 'listen':
            return { ...task, word: upperWord(task.word), options: task.options.map(upperWord) }
          case 'match':
            return { ...task, words: task.words.map(upperWord) }
          default:
            return task
        }
      }),
    }
    const draft = normalizeDraft(JSON.parse(JSON.stringify(old)), T0 + 1000)
    expect(draft).not.toBeNull()
    expect(draft?.results).toEqual(base.results)
    expect(draft?.mistakes).toEqual(['choice-2'])
    expect(draft?.tasks.map((task) => task.key)).toEqual(base.tasks.map((task) => task.key))
    const ids: string[] = []
    for (const task of draft?.tasks ?? []) {
      if ('word' in task) ids.push(task.word.id)
      if ('options' in task) for (const option of task.options) ids.push(option.id)
      if ('words' in task) for (const item of task.words) ids.push(item.id)
    }
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.every((id) => id === id.toLowerCase())).toBe(true)
    expect(draft).toEqual(base)
  })

  it('принимает quiz с вариантами ru и en одинаковой длины', () => {
    const draft = makeDraft()
    const tasks = draft.tasks.map((task, i) =>
      i === 5
        ? {
            ...task,
            item: {
              options: { ru: ['а', 'б'], en: ['a', 'b'] },
              correct: 1,
              ru: { q: 'q', why: 'w' },
              en: { q: 'q', why: 'w' },
            },
          }
        : task,
    )
    expect(normalizeDraft({ ...draft, tasks }, T0 + 1000)).not.toBeNull()
  })

  it('ошибки хранилища не роняют приложение', () => {
    const brokenRead = {
      getItem: (): string | null => {
        throw new Error('storage disabled')
      },
      setItem: () => {},
      removeItem: () => {},
    }
    expect(readDraft(T0, brokenRead)).toBeNull()
    const brokenWrite = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }
    expect(saveDraft(makeDraft(), brokenWrite)).toBe(false)
    const brokenRemove = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {
        throw new Error('denied')
      },
    }
    expect(() => clearDraft(brokenRemove)).not.toThrow()
    expect(() => readDraft(T0)).not.toThrow()
    expect(() => clearDraft()).not.toThrow()
  })
})

describe('слияние черновика и владение вкладкой', () => {
  it('mergeDrafts: более продвинутый черновик остаётся основой, результаты объединяются', () => {
    const early = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, savedAt: T0 })
    const late = makeDraft({
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
      savedAt: T0 + 1000,
    })
    expect(mergeDrafts(early, late)).toEqual(late)
    const merged = mergeDrafts(late, early)
    expect(merged.index).toBe(3)
    expect(merged.ok).toBe(3)
    expect(merged.savedAt).toBe(T0 + 1000)
    expect(merged.results).toEqual(late.results)
  })

  it('mergeDrafts: ответы обеих ревизий сохраняются, чужое занятие не сливается', () => {
    const existing = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, savedAt: T0 })
    const incoming = makeDraft({
      index: 2,
      ok: 1,
      bad: 1,
      mistakes: ['choice-2'],
      results: { 'card-1': true, 'choice-2': false, 'type-3': true },
      savedAt: T0 + 500,
    })
    const merged = mergeDrafts(existing, incoming)
    // при равном index побеждает более поздний savedAt, ответы объединяются
    expect(merged.ok).toBe(1)
    expect(merged.bad).toBe(1)
    expect(merged.results['card-1']).toBe(true)
    expect(merged.results['type-3']).toBe(true)
    expect(merged.results['choice-2']).toBe(false)
    expect(merged.mistakes).toEqual(['choice-2'])
    expect(mergeDrafts(null, incoming)).toEqual(incoming)
    const practice: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
    const other = makeDraft({ spec: practice })
    expect(mergeDrafts(existing, other)).toEqual(other)
  })

  it('устаревшая вкладка не затирает более поздний черновик при saveDraft', () => {
    const storage = memoryStorage()
    const late = makeDraft({
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
      savedAt: T0 + 5000,
    })
    expect(saveDraft(late, storage)).toBe(true)
    const stale = makeDraft({ index: 1, ok: 1, bad: 0, results: { 'card-1': true }, savedAt: T0 })
    expect(saveDraft(stale, storage)).toBe(true)
    const loaded = readDraft(T0 + 6000, storage)
    expect(loaded?.index).toBe(3)
    expect(loaded?.ok).toBe(3)
    expect(loaded?.results['type-3']).toBe(true)
    expect(loaded?.savedAt).toBe(T0 + 5000)
    // метка вкладки хранится в сыром JSON и не попадает в нормализованный черновик
    const raw = JSON.parse(String(storage.data.get(DRAFT_KEY))) as Record<string, unknown>
    expect(typeof raw.owner).toBe('string')
    expect(loaded).not.toHaveProperty('owner')
  })

  it('более свежая вкладка дописывает ответы и сохраняет дальнейший прогресс', () => {
    const storage = memoryStorage()
    const base = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, savedAt: T0 })
    saveDraft(base, storage)
    const next = makeDraft({
      index: 3,
      ok: 2,
      bad: 1,
      mistakes: ['type-3'],
      results: { 'card-1': true, 'choice-2': true, 'type-3': false },
      savedAt: T0 + 1000,
    })
    saveDraft(next, storage)
    expect(readDraft(T0 + 2000, storage)).toEqual(next)
  })

  it('clearDraft не удаляет черновик другой вкладки и удаляет свой и старый без метки', () => {
    const storage = memoryStorage()
    saveDraft(makeDraft(), storage)
    expect(clearDraft(storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
    // черновик, который записала другая вкладка, сохраняется
    storage.data.set(DRAFT_KEY, JSON.stringify({ ...makeDraft(), owner: 'other-tab' }))
    expect(clearDraft(storage)).toBe(false)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(readDraft(T0 + 1000, storage)).not.toBeNull()
    // черновик старой версии без метки удаляется как раньше
    storage.data.set(DRAFT_KEY, JSON.stringify(makeDraft()))
    expect(clearDraft(storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
  })

describe('черновик хранит подписи пройденных заданий (seen)', () => {
  const seen = ['card:greetings:сәлем-1', 'quiz:вопрос']

  it('сохраняет и читает seen вместе с остальными полями, в том числе у повтора ошибок', () => {
    const storage = memoryStorage()
    const draft = makeDraft({ retry: true, mistakes: ['card-1'], results: { 'card-1': false }, seen })
    expect(saveDraft(draft, storage)).toBe(true)
    const loaded = readDraft(T0 + 1000, storage)
    expect(loaded).toEqual(draft)
    expect(loaded?.seen).toEqual(seen)
    expect(normalizeDraft(JSON.parse(JSON.stringify(draft)), T0 + 1000)).toEqual(draft)
  })

  it('старый черновик без seen читается как раньше: поле отсутствует', () => {
    const legacy = makeDraft()
    expect(legacy).not.toHaveProperty('seen')
    const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify(legacy) })
    const loaded = readDraft(T0 + 1000, storage)
    expect(loaded).toEqual(legacy)
    expect(loaded).not.toHaveProperty('seen')
    expect(normalizeDraft(legacy, T0 + 1000)).toEqual(legacy)
  })

  it('битый seen отбрасывает черновик целиком и не бросает исключений', () => {
    const base = makeDraft({ seen })
    const bad: unknown[] = [
      null,
      'нет',
      {},
      42,
      [1],
      [null],
      [''],
      ['card:1', ''],
      ['card:1', 5],
      ['card:1', 'card:1'],
      ['x'.repeat(MAX_SEEN_SIGNATURE + 1)],
      Array.from({ length: MAX_SEEN + 1 }, (_, i) => 'sig-' + i),
      { seen: ['a'] },
    ]
    for (const value of bad) {
      expect(normalizeDraft({ ...base, seen: value }, T0 + 1000)).toBeNull()
    }
    const storage = memoryStorage({ [DRAFT_KEY]: JSON.stringify({ ...base, seen: ['card:1', 'card:1'] }) })
    expect(readDraft(T0 + 1000, storage)).toBeNull()
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
  })

  it('пределы seen: ровно MAX_SEEN подписей и подпись ровно MAX_SEEN_SIGNATURE валидны', () => {
    const atLimit = Array.from({ length: MAX_SEEN }, (_, i) => 'sig-' + i)
    expect(normalizeDraft(makeDraft({ seen: atLimit }), T0 + 1000)?.seen).toHaveLength(MAX_SEEN)
    const longest = 'x'.repeat(MAX_SEEN_SIGNATURE)
    expect(normalizeDraft(makeDraft({ seen: [longest] }), T0 + 1000)?.seen).toEqual([longest])
    // пустой набор — допустимое значение: пройденных заданий ещё нет
    expect(normalizeDraft(makeDraft({ seen: [] }), T0 + 1000)?.seen).toEqual([])
  })

  it('seen сверх MAX_SEEN обрезается при ответе и при слиянии, новые подписи остаются', () => {
    const base = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true } })
    const over = Array.from({ length: MAX_SEEN + 5 }, (_, i) => 'sig-' + i)
    const after = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 2,
      ok: 2,
      bad: 0,
      mistakes: [],
      results: base.results,
      taskKey: 'type-3',
      good: true,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: false,
      seen: over,
      savedAt: T0 + 1000,
    })
    const afterSeen = after.seen ?? []
    expect(afterSeen).toHaveLength(MAX_SEEN)
    expect(afterSeen[0]).toBe('sig-5')
    expect(afterSeen[afterSeen.length - 1]).toBe('sig-' + (MAX_SEEN + 4))
    // обрезанный черновик валиден для схемы, а не отбрасывается при чтении
    expect(normalizeDraft(after, T0 + 2000)).not.toBeNull()

    const left = makeDraft({
      index: 2,
      ok: 2,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true },
      seen: Array.from({ length: MAX_SEEN }, (_, i) => 'a-' + i),
      savedAt: T0,
    })
    const right = makeDraft({
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
      seen: ['b-1', 'b-2'],
      savedAt: T0 + 1000,
    })
    const merged = mergeDrafts(left, right)
    expect(merged.seen ?? []).toHaveLength(MAX_SEEN)
    // обрезка — та же, что в cleanSeen: без дублей, последние MAX_SEEN из объединения
    // (победитель right, затем проигравший left)
    const combined = Array.from(new Set([...(right.seen ?? []), ...(left.seen ?? [])]))
    expect(merged.seen).toEqual(combined.slice(-MAX_SEEN))
    expect(normalizeDraft(merged, T0 + 2000)).not.toBeNull()
  })

  it('saveDraft очищает seen перед записью: лишние обрезаются, дубли убираются, черновик читается', () => {
    const storage = memoryStorage()
    const over = Array.from({ length: MAX_SEEN + 3 }, (_, i) => 'sig-' + i)
    expect(saveDraft(makeDraft({ seen: over }), storage)).toBe(true)
    const raw = JSON.parse(String(storage.data.get(DRAFT_KEY))) as { seen?: string[] }
    expect(raw.seen).toHaveLength(MAX_SEEN)
    expect(raw.seen?.[0]).toBe('sig-3')
    const loaded = readDraft(T0 + 1000, storage)
    expect(loaded?.seen).toHaveLength(MAX_SEEN)
    expect(loaded?.seen?.[0]).toBe('sig-3')

    const dups = memoryStorage()
    expect(saveDraft(makeDraft({ seen: ['sig:x', 'sig:x', 'sig:y'] }), dups)).toBe(true)
    expect(readDraft(T0 + 1000, dups)?.seen).toEqual(['sig:x', 'sig:y'])
  })

  it('draftAfterAnswer сохраняет seen, а без него не добавляет поле', () => {
    const base = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true } })
    const after = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 2,
      ok: 2,
      bad: 0,
      mistakes: [],
      results: base.results,
      taskKey: 'type-3',
      good: true,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: true,
      seen,
      savedAt: T0 + 1000,
    })
    expect(after.seen).toEqual(seen)
    expect(normalizeDraft(after, T0 + 2000)).toEqual(after)

    const without = draftAfterAnswer({
      spec: SPEC,
      tasks: base.tasks,
      index: 2,
      ok: 2,
      bad: 0,
      mistakes: [],
      results: base.results,
      taskKey: 'type-3',
      good: true,
      startedAt: base.startedAt,
      xp0: base.xp0,
      retry: false,
      savedAt: T0 + 1000,
    })
    expect(without).not.toHaveProperty('seen')
  })

  it('mergeDrafts объединяет seen обоих черновиков и не теряет подписи проигравшего', () => {
    const early = makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, seen: ['sig:early', 'sig:both'], savedAt: T0 })
    const late = makeDraft({
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
      seen: ['sig:both', 'sig:late'],
      savedAt: T0 + 1000,
    })
    const merged = mergeDrafts(early, late)
    expect(merged.index).toBe(3)
    expect(merged.seen ?? []).toHaveLength(3)
    expect(new Set(merged.seen)).toEqual(new Set(['sig:early', 'sig:both', 'sig:late']))
    // и наоборот: проигравший (early) не теряет свои подписи
    const reversed = mergeDrafts(late, early)
    expect(new Set(reversed.seen)).toEqual(new Set(['sig:early', 'sig:both', 'sig:late']))
    // если seen нет только у одного — подписи второго сохраняются
    const onlyLate = mergeDrafts(
      makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, savedAt: T0 }),
      late,
    )
    expect(new Set(onlyLate.seen)).toEqual(new Set(['sig:both', 'sig:late']))
    // если seen нет ни у одного — поля нет
    const neither = mergeDrafts(
      makeDraft({ index: 2, ok: 2, bad: 0, results: { 'card-1': true, 'choice-2': true }, savedAt: T0 }),
      makeDraft({
        index: 3,
        ok: 3,
        bad: 0,
        results: { 'card-1': true, 'choice-2': true, 'type-3': true },
        savedAt: T0 + 1000,
      }),
    )
    expect(neither).not.toHaveProperty('seen')
  })

  it('черновик другого занятия не сливается и его seen не примешивается', () => {
    const existing = makeDraft({ seen: ['sig:lesson'] })
    const practice: DraftSpec = { kind: 'practice', catId: 'all', lessonIndex: -1, mode: 'mix' }
    const other = makeDraft({ spec: practice, seen: ['sig:practice'] })
    const merged = mergeDrafts(existing, other)
    expect(merged.spec).toEqual(practice)
    expect(merged.seen).toEqual(['sig:practice'])
  })

  it('устаревшая вкладка при saveDraft сохраняет seen обеих ревизий', () => {
    const storage = memoryStorage()
    const late = makeDraft({
      index: 3,
      ok: 3,
      bad: 0,
      results: { 'card-1': true, 'choice-2': true, 'type-3': true },
      seen: ['sig:late'],
      savedAt: T0 + 5000,
    })
    expect(saveDraft(late, storage)).toBe(true)
    const stale = makeDraft({ index: 1, ok: 1, bad: 0, results: { 'card-1': true }, seen: ['sig:stale'], savedAt: T0 })
    expect(saveDraft(stale, storage)).toBe(true)
    const loaded = readDraft(T0 + 6000, storage)
    expect(loaded?.index).toBe(3)
    expect(new Set(loaded?.seen)).toEqual(new Set(['sig:late', 'sig:stale']))
  })
})

describe('черновик теста уровня', () => {
  function question(n: number): TestQuestion {
    return {
      key: 'q-' + n,
      kind: 'vocab',
      topic: 'greetings',
      q: { ru: 'Вопрос ' + n, en: 'Question ' + n },
      options: { kk: ['әке', 'ана', 'бала', 'үй'] },
      correct: n % 4,
      why: { ru: 'Почему ' + n, en: 'Why ' + n },
      wordId: 'greetings:сәлем-' + n,
    }
  }

  /** Словарный вопрос с вводом слова: пропуск в предложении, вариантов нет. */
  function typedQuestion(n: number): TypedQuestion {
    return {
      key: 't-' + n,
      kind: 'vocab',
      topic: 'greetings',
      q: { ru: 'Впишите пропущенное слово', en: 'Fill in the missing word' },
      why: { ru: 'Сәлем — «привет»', en: 'Сәлем — “hi”' },
      wordId: 'greetings:сәлем-' + n,
      typed: {
        before: 'Сәлем,',
        form: 'досым',
        after: 'қалың қалай?',
        ru: 'Привет, друг, как дела?',
        en: 'Hello, friend, how are you?',
      },
    }
  }

  function makeTestDraft(patch: Partial<TestDraft> = {}): TestDraft {
    return {
      v: TEST_DRAFT_VERSION,
      level: 'a1',
      savedAt: T0,
      startedAt: T0 - 120_000,
      xp0: 40,
      questions: Array.from({ length: 10 }, (_, i) => question(i + 1)),
      index: 4,
      answers: [true, false, true, true],
      picked: null,
      typed: null,
      ...patch,
    }
  }

  it('перезагрузка на 5-м вопросе из 10 возвращает те же вопросы и ответы', () => {
    const storage = memoryStorage()
    const draft = makeTestDraft()
    expect(saveTestDraft(draft, storage)).toBe(true)
    const loaded = readTestDraft('a1', T0 + 2000, storage)
    expect(loaded).toEqual(draft)
    // номер текущего вопроса и ответы 1–4 сохранены
    expect(loaded?.index).toBe(4)
    expect(loaded?.answers).toEqual([true, false, true, true])
    expect(loaded?.questions).toHaveLength(10)
    expect(loaded?.questions[0]?.key).toBe('q-1')
    expect(loaded?.questions[9]?.key).toBe('q-10')
  })

  it('отвеченный, но не подтверждённый вопрос сохраняет выбранный вариант', () => {
    const storage = memoryStorage()
    const draft = makeTestDraft({ answers: [true, false, true, true, false], picked: 2 })
    saveTestDraft(draft, storage)
    const loaded = readTestDraft('a1', T0 + 1000, storage)
    expect(loaded).toEqual(draft)
    expect(loaded?.picked).toBe(2)
    expect(loaded?.answers).toHaveLength(5)
  })

  it('вопрос с вводом: введённое слово сохраняется и восстанавливается', () => {
    const storage = memoryStorage()
    const questions = [question(1), typedQuestion(2), question(3)]
    // ответ на текущий вопрос уже в списке: [true] — прошлый, false — текущий
    const draft = makeTestDraft({ questions, index: 1, answers: [true, false], picked: null, typed: 'досым' })
    expect(saveTestDraft(draft, storage)).toBe(true)
    const loaded = readTestDraft('a1', T0 + 1000, storage)
    expect(loaded).toEqual(draft)
    expect(loaded?.typed).toBe('досым')
    expect(loaded?.picked).toBeNull()
    // вопрос с вводом остаётся вопросом с вводом: пропуск и верное слово сохранены
    expect(loaded?.questions[1]).toEqual(typedQuestion(2))
  })

  it('у вопроса с вводом нет выбранного варианта, у вопроса с выбором — введённого слова', () => {
    const questions = [question(1), typedQuestion(2), question(3)]
    // вопрос с вводом без ответа — обычный черновик
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 1, answers: [true], picked: null, typed: null }), T0 + 1000)).not.toBeNull()
    // текущий вопрос с вводом, а в черновике выбран вариант
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 1, answers: [true, false], picked: 2, typed: null }), T0 + 1000)).toBeNull()
    // текущий вопрос с выбором, а в черновике введено слово
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 0, answers: [], picked: null, typed: 'досым' }), T0 + 1000)).toBeNull()
    // слово введено, но ответа в списке нет
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 1, answers: [true], picked: null, typed: 'досым' }), T0 + 1000)).toBeNull()
    // пустое слово ответом не считается
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 1, answers: [true, false], picked: null, typed: '   ' }), T0 + 1000)).toBeNull()
    // ответ есть, а слово не введено
    expect(normalizeTestDraft(makeTestDraft({ questions, index: 1, answers: [true, false], picked: null, typed: null }), T0 + 1000)).toBeNull()
  })

  it('битый вопрос с вводом отбрасывается', () => {
    const good = typedQuestion(2)
    const broken: unknown[] = [
      { ...good, wordId: undefined },
      { ...good, wordId: '' },
      { ...good, typed: undefined },
      { ...good, typed: { ...good.typed, form: ' ' } },
      { ...good, typed: { ...good.typed, ru: 5 } },
      { ...good, typed: { ...good.typed, after: null } },
      { ...good, options: { kk: ['әке', 'ана'] }, correct: 0 },
    ]
    for (const q of broken) {
      const draft = makeTestDraft({ questions: [question(1), q as TestQuestion, question(3)], index: 0, answers: [], picked: null, typed: null })
      expect(normalizeTestDraft(draft, T0 + 1000), JSON.stringify(q)).toBeNull()
    }
  })

  it('старый черновик без поля typed читается как раньше', () => {
    const storage = memoryStorage()
    const { typed: _typed, ...old } = makeTestDraft()
    storage.data.set(TEST_DRAFT_KEY, JSON.stringify(old))
    const loaded = readTestDraft('a1', T0 + 1000, storage)
    expect(loaded?.typed).toBeNull()
    expect(loaded?.picked).toBeNull()
    expect(loaded?.index).toBe(4)
    expect(loaded?.answers).toEqual([true, false, true, true])
  })

  it('после завершения теста черновик удаляется', () => {
    const storage = memoryStorage()
    saveTestDraft(makeTestDraft(), storage)
    expect(clearTestDraft('a1', storage)).toBe(true)
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(false)
    expect(readTestDraft('a1', T0 + 1000, storage)).toBeNull()
  })

  it('черновик теста не конфликтует с черновиком урока', () => {
    const storage = memoryStorage()
    const lesson = makeDraft()
    saveDraft(lesson, storage)
    const test = makeTestDraft()
    saveTestDraft(test, storage)
    // оба черновика лежат в своих ключах и читаются независимо
    expect(TEST_DRAFT_KEY).not.toBe(DRAFT_KEY)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(true)
    expect(readDraft(T0 + 1000, storage)).toEqual(lesson)
    expect(readTestDraft('a1', T0 + 1000, storage)).toEqual(test)
    // завершение теста не трогает черновик урока, а завершение урока — черновик теста
    clearTestDraft('a1', storage)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    expect(readDraft(T0 + 1000, storage)).toEqual(lesson)
    saveTestDraft(test, storage)
    clearDraftForSpec(SPEC, storage)
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(true)
    expect(readTestDraft('a1', T0 + 1000, storage)).toEqual(test)
  })

  it('удаление черновика другого уровня не задевает текущий', () => {
    const storage = memoryStorage()
    saveTestDraft(makeTestDraft({ level: 'a2' }), storage)
    expect(clearTestDraft('a1', storage)).toBe(false)
    expect(readTestDraft('a2', T0 + 1000, storage)?.level).toBe('a2')
  })

  it('чужой уровень, просроченный и битый черновик дают null', () => {
    const storage = memoryStorage()
    saveTestDraft(makeTestDraft(), storage)
    // другой уровень — null, но черновик сохраняется для своего уровня
    expect(readTestDraft('b1', T0 + 1000, storage)).toBeNull()
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(true)
    expect(readTestDraft('a1', T0 + 1000, storage)).not.toBeNull()
    // просроченный черновик удаляется
    expect(readTestDraft('a1', T0 + DRAFT_TTL + 1, storage)).toBeNull()
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(false)
    // битый JSON удаляется
    storage.data.set(TEST_DRAFT_KEY, 'не json')
    expect(readTestDraft('a1', T0, storage)).toBeNull()
    expect(storage.data.has(TEST_DRAFT_KEY)).toBe(false)
    // пустой ключ — null без ошибки
    expect(readTestDraft('a1', T0, memoryStorage())).toBeNull()
  })

  it('нормализация отбрасывает неполный или противоречивый черновик', () => {
    const draft = makeTestDraft()
    expect(normalizeTestDraft(draft, T0 + 1000)).toEqual(draft)
    expect(normalizeTestDraft({ ...draft, v: 2 }, T0)).toBeNull()
    expect(normalizeTestDraft({ ...draft, level: '' }, T0)).toBeNull()
    expect(normalizeTestDraft({ ...draft, questions: [] }, T0)).toBeNull()
    // номер вопроса за пределами списка
    expect(normalizeTestDraft({ ...draft, index: 10 }, T0)).toBeNull()
    // число ответов не совпадает с позицией и выбранным вариантом
    expect(normalizeTestDraft({ ...draft, answers: [true, false] }, T0)).toBeNull()
    expect(normalizeTestDraft({ ...draft, picked: 1 }, T0)).toBeNull()
    // выбранный вариант за пределами вариантов вопроса
    expect(normalizeTestDraft({ ...draft, answers: [true, false, true, true, false], picked: 9 }, T0)).toBeNull()
    // повтор ключей вопросов и битый вопрос
    expect(normalizeTestDraft({ ...draft, questions: [question(1), question(1)] }, T0)).toBeNull()
    expect(normalizeTestDraft({ ...draft, questions: [{ ...question(1), correct: 9 }] }, T0)).toBeNull()
    expect(normalizeTestDraft({ ...draft, questions: [{ ...question(1), options: { kk: [] } }] }, T0)).toBeNull()
    // просроченный и с временем из будущего
    expect(normalizeTestDraft(draft, T0 + DRAFT_TTL + 1)).toBeNull()
    expect(normalizeTestDraft(draft, T0 - 1)).toBeNull()
    expect(normalizeTestDraft({ ...draft, startedAt: T0 + 10 }, T0)).toBeNull()
  })
})

  it('clearDraftForSpec удаляет черновик того же занятия из другой вкладки и не трогает чужое занятие', () => {
    const storage = memoryStorage()
    const otherSpec: DraftSpec = { kind: 'lesson', catId: 'food', lessonIndex: 1, mode: null }
    saveDraft(makeDraft({ spec: otherSpec }), storage)
    expect(clearDraftForSpec(SPEC, storage)).toBe(false)
    expect(storage.data.has(DRAFT_KEY)).toBe(true)
    // черновик того же занятия записала другая вкладка — после завершения занятия он удаляется
    storage.data.set(DRAFT_KEY, JSON.stringify({ ...makeDraft(), owner: 'other-tab' }))
    expect(clearDraftForSpec({ ...SPEC }, storage)).toBe(true)
    expect(storage.data.has(DRAFT_KEY)).toBe(false)
    // удалять нечего — не ошибка
    expect(clearDraftForSpec(SPEC, memoryStorage())).toBe(true)
  })
})
