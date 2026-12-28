import '@/i18n/progress'
import { describe, expect, it } from 'vitest'
import type { DayPoint } from '@/components/DayChart'
import { blankState, completeLesson } from '@/lib/store'
import { WEAK_LIMIT, practiceTasks } from '@/lib/tasks'
import type { Course, Pool, Word, WordState } from '@/lib/types'
import {
  activityCalendar,
  activityDays,
  calendarLevel,
  exportFileName,
  goalChoices,
  hasActivityData,
  hasLessonsData,
  hasResultsData,
  hasWordsData,
  intervalLabel,
  lessonMatrix,
  lessonsTotal,
  memoryLevels,
  progressSections,
  reviewForecast,
  scoreBand,
  summarizeActivity,
  summarizeCalendar,
  summarizeLessons,
  summarizeWords,
  topicStats,
  weakWords,
  weakestTopics,
  wordsByLevel,
  type TopicStat,
} from './model'

// Полдень местного времени: соседние дни не зависят от часового пояса.
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h, 0, 0, 0).getTime()
const NOW = at(2026, 1, 10)

/** Детерминированный генератор случайных чисел для теста генерации заданий. */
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

/** Запись о слове: уровень, ответы (всего, верных, ошибочных) и срок повторения. */
const word = (l: number, n: number, c: number, w: number, due: number): WordState => ({ l, n, c, w, due, t: NOW })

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

describe('wordsByLevel', () => {
  it('считает выученные слова по уровням тем и пропускает уровни без тем', () => {
    const state = blankState({
      words: {
        'a:1': word(3, 3, 3, 0, NOW + 1000),
        'a:2': word(1, 1, 1, 0, NOW + 1000),
        'b:1': word(4, 4, 4, 0, NOW + 1000),
        'z:1': word(5, 5, 5, 0, NOW + 1000),
      },
    })
    // Обе темы курса — уровня a1: 2 темы × 4 слова; выучены a:1 и b:1.
    expect(wordsByLevel(state, COURSE)).toEqual([{ level: 'a1', known: 2, total: 8 }])
  })

  it('на пустом состоянии уровни остаются с нулевым счётчиком', () => {
    expect(wordsByLevel(blankState(), COURSE)).toEqual([{ level: 'a1', known: 0, total: 8 }])
  })
})

describe('reviewForecast', () => {
  const DAY = 86_400_000

  it('раскладывает сроки по дням: просроченные — в сегодня, дальше недели — не в окно', () => {
    const state = blankState({
      words: {
        'a:1': word(1, 1, 1, 0, NOW - DAY), // просрочено
        'a:2': word(1, 1, 1, 0, NOW + 1000), // сегодня
        'b:1': word(2, 2, 2, 0, at(2026, 1, 12)), // через два дня
        'b:2': word(3, 3, 3, 0, at(2026, 1, 17)), // ровно через неделю — вне окна
        'a:3': word(0, 0, 0, 0, 0), // ещё не встречалось
        'z:1': word(1, 1, 1, 0, NOW), // чужая тема
      },
    })
    const days = reviewForecast(state, COURSE, 'ru', NOW)
    expect(days).toHaveLength(7)
    expect(days.map((d) => d.value)).toEqual([2, 0, 1, 0, 0, 0, 0])
    expect(days[0].key).toBe('2026-01-10')
    expect(days[6].key).toBe('2026-01-16')
    expect(days[0].title).toContain('2 слова')
    expect(days[1].title).toContain('0 слов')
    expect(days[2].title).toContain('1 слово')
    // Подпись дня — короткое название дня недели на языке интерфейса.
    expect(days[0].label).toBeTruthy()
    expect(reviewForecast(state, COURSE, 'en', NOW)[0].title).toContain('2 words')
  })

  it('слово со сроком в полночь следующего дня попадает в этот день', () => {
    const state = blankState({ words: { 'a:1': word(1, 1, 1, 0, at(2026, 1, 11, 0)) } })
    expect(reviewForecast(state, COURSE, 'ru', NOW).map((d) => d.value)).toEqual([0, 1, 0, 0, 0, 0, 0])
  })

  it('на пустом состоянии все дни нулевые', () => {
    expect(reviewForecast(blankState(), COURSE, 'ru', NOW).every((d) => d.value === 0)).toBe(true)
  })
})

describe('weakWords', () => {
  const state = blankState({
    words: {
      'a:1': word(2, 6, 4, 2, NOW),
      'a:2': word(1, 4, 1, 3, NOW),
      'b:1': word(2, 5, 3, 2, NOW),
      'b:2': word(4, 10, 10, 0, NOW),
      'b:3': word(0, 0, 0, 0, 0),
      'z:1': word(0, 5, 0, 5, NOW),
    },
  })

  it('ставит на первое место слово с большим числом ошибок, при равенстве — с худшей точностью', () => {
    expect(weakWords(state, COURSE).map((w) => w.id)).toEqual(['a:2', 'b:1', 'a:1'])
    expect(weakWords(state, COURSE)[0]).toEqual({ id: 'a:2', catId: 'a', kk: '2', wrong: 3, answers: 4, pct: 25 })
  })

  it('пропускает слова без ошибок, неначатые и чужие темы', () => {
    const ids = weakWords(state, COURSE).map((w) => w.id)
    expect(ids).not.toContain('b:2')
    expect(ids).not.toContain('b:3')
    expect(ids).not.toContain('z:1')
  })

  it('ограничивает список и на пустом состоянии пуст', () => {
    expect(weakWords(state, COURSE, 2)).toHaveLength(2)
    expect(weakWords(blankState(), COURSE)).toEqual([])
  })

  it('берёт kk из словаря курса с исходным регистром, а слова вне словаря оставляет суффиксом id', () => {
    const dictCourse = {
      ...COURSE,
      categories: [
        {
          ...COURSE.categories[0],
          words: [
            { id: 'a:сәлем', catId: 'a', kk: 'Сәлем', ex: '', ru: { w: 'привет', ex: '' }, en: { w: 'hello', ex: '' } },
            { id: 'a:жоқ', catId: 'a', kk: 'Жоқ', ex: '', ru: { w: 'нет', ex: '' }, en: { w: 'no', ex: '' } },
          ],
        },
        COURSE.categories[1],
      ],
    }
    const withDict = blankState({
      words: {
        'a:сәлем': word(1, 4, 1, 3, NOW),
        'a:слово': word(1, 5, 3, 2, NOW),
        'a:жоқ': word(1, 2, 1, 1, NOW),
        'b:1': word(1, 2, 1, 1, NOW),
      },
    })
    expect(weakWords(withDict, dictCourse)).toEqual([
      { id: 'a:сәлем', catId: 'a', kk: 'Сәлем', wrong: 3, answers: 4, pct: 25 },
      { id: 'a:слово', catId: 'a', kk: 'слово', wrong: 2, answers: 5, pct: 60 },
      { id: 'a:жоқ', catId: 'a', kk: 'Жоқ', wrong: 1, answers: 2, pct: 50 },
      { id: 'b:1', catId: 'b', kk: '1', wrong: 1, answers: 2, pct: 50 },
    ])
    // Порядок, фильтры и лимит не изменились.
    expect(weakWords(withDict, dictCourse, 2).map((w) => w.id)).toEqual(['a:сәлем', 'a:слово'])
    expect(weakWords(withDict, COURSE).map((w) => w.kk)).toEqual(['сәлем', 'слово', 'жоқ', '1'])
  })

  it('по умолчанию берёт WEAK_LIMIT слов и ровно их же — тренировка «Слабые слова»', () => {
    // 15 слов с ошибками, в том числе с равными ошибками, точностью и числом ответов.
    const ids = [
      ...Array.from({ length: 10 }, (_, i) => 'a:' + i),
      ...Array.from({ length: 5 }, (_, i) => 'b:' + i),
    ]
    const words: Word[] = ids.map((id) => ({
      id,
      catId: id.split(':')[0],
      kk: 'сөз' + id,
      ex: 'Бұл сөз өте жақсы сөз',
      ru: { w: 'перевод ' + id, ex: '' },
      en: { w: 'translation ' + id, ex: '' },
    }))
    // Как и в словаре курса, категории несут слова темы со словом kk.
    const course = {
      ...COURSE,
      categories: [
        { ...COURSE.categories[0], words: words.filter((w) => w.catId === 'a') },
        { ...COURSE.categories[1], words: words.filter((w) => w.catId === 'b') },
      ],
    }
    // [ошибки, ответы, верные ответы]. У a:1 и b:0 равные ошибки, точность и число ответов — решает id.
    const stats: Record<string, [number, number, number]> = {
      'a:0': [5, 10, 4],
      'a:1': [4, 10, 5],
      'b:0': [4, 10, 5],
      'a:2': [4, 8, 4],
      'a:3': [3, 10, 5],
      'b:1': [3, 10, 6],
      'a:5': [2, 10, 8],
      'a:6': [2, 10, 8],
      'a:7': [2, 5, 4],
      'a:8': [2, 10, 7],
      'b:2': [2, 4, 3],
      'b:3': [2, 4, 3],
      'a:9': [2, 2, 2],
      'a:4': [1, 4, 2],
      'b:4': [1, 2, 1],
    }
    const wordsState: Record<string, WordState> = {}
    for (const [id, [w, n, c]] of Object.entries(stats)) wordsState[id] = word(0, n, c, w, 0)
    const state = blankState({ words: wordsState })
    const pool: Pool = { words, morph: [], quiz: [] }

    // Порядок: ошибки по убыванию → точность по возрастанию → ответы по убыванию → id.
    const fromProgress = weakWords(state, course).map((w) => w.id)
    expect(fromProgress).toEqual([
      'a:0', 'a:1', 'b:0', 'a:2', 'a:3', 'b:1',
      'a:8', 'b:2', 'b:3', 'a:5', 'a:6', 'a:7',
    ])
    expect(fromProgress).toHaveLength(WEAK_LIMIT)

    // Тренировка берёт те же слова: расхождение лимита или порядка сломает сравнение наборов.
    const tasks = practiceTasks('weak', pool, state, mulberry32(7))
    const trained = new Set(tasks.flatMap((t) => ('word' in t ? [t.word.id] : [])))
    expect(trained.size).toBe(WEAK_LIMIT)
    expect([...trained].sort()).toEqual([...fromProgress].sort())
  })
})


describe('summarizeActivity', () => {
  const point = (key: string, value: number): DayPoint => ({ key, label: key, value, title: key })

  it('считает сумму, дни с целью, лучший день и среднее', () => {
    const days = [point('2026-01-08', 0), point('2026-01-09', 20), point('2026-01-10', 35), point('2026-01-11', 10)]
    expect(summarizeActivity(days, 20)).toEqual({ total: 65, goalDays: 2, best: 35, bestKey: '2026-01-10', average: 16 })
  })

  it('при равных лучших днях берёт самый поздний', () => {
    const days = [point('2026-01-09', 30), point('2026-01-10', 30)]
    expect(summarizeActivity(days, 20).bestKey).toBe('2026-01-10')
  })

  it('не считает дни с целью при нулевой цели и на пустом графике отдаёт нули', () => {
    const days = [point('2026-01-10', 5)]
    expect(summarizeActivity(days, 0).goalDays).toBe(0)
    expect(summarizeActivity([], 20)).toEqual({ total: 0, goalDays: 0, best: 0, bestKey: null, average: 0 })
    expect(summarizeActivity([point('2026-01-10', 0)], 20)).toMatchObject({ best: 0, bestKey: null })
  })
})

describe('lessonsTotal', () => {
  it('складывает пройденные и все уроки тем', () => {
    let state = blankState()
    state = completeLesson(state, 'a', 0, 80)
    state = completeLesson(state, 'b', 1, 90)
    expect(lessonsTotal(summarizeLessons(state, COURSE))).toEqual({ done: 2, total: 4 })
    expect(lessonsTotal([])).toEqual({ done: 0, total: 0 })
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

describe('calendarLevel', () => {
  it('делит ответы по доле цели', () => {
    expect(calendarLevel(0, 20)).toBe(0)
    expect(calendarLevel(1, 20)).toBe(1)
    expect(calendarLevel(9, 20)).toBe(1)
    expect(calendarLevel(10, 20)).toBe(2)
    expect(calendarLevel(19, 20)).toBe(2)
    expect(calendarLevel(20, 20)).toBe(3)
    expect(calendarLevel(39, 20)).toBe(3)
    expect(calendarLevel(40, 20)).toBe(4)
  })

  it('при нулевой цели считает ответы относительно одного ответа', () => {
    expect(calendarLevel(1, 0)).toBe(3)
    expect(calendarLevel(2, 0)).toBe(4)
  })
})

describe('activityCalendar', () => {
  const state = blankState({
    goal: 20,
    days: { '2026-01-05': 5, '2026-01-06': 10, '2026-01-07': 20, '2026-01-08': 45, '2026-01-12': 99 },
  })

  it('строит недели с понедельника и заканчивает текущей неделей', () => {
    const weeks = activityCalendar(state, 'ru', NOW, 2)
    expect(weeks.map((week) => week.key)).toEqual(['2025-12-29', '2026-01-05'])
    expect(weeks[1].days.map((day) => day.key)).toEqual([
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
      '2026-01-10',
      '2026-01-11',
    ])
    // Воскресенье ещё не наступило: день помечен будущим, число из файла не взято.
    expect(weeks[1].days.map((day) => day.future)).toEqual([false, false, false, false, false, false, true])
    expect(weeks[1].days.map((day) => day.value)).toEqual([5, 10, 20, 45, 0, 0, 0])
    expect(weeks[1].days.map((day) => day.level)).toEqual([1, 2, 3, 4, 0, 0, 0])
  })

  it('подписывает месяц только у первой недели нового месяца', () => {
    const weeks = activityCalendar(state, 'ru', NOW, 3)
    expect(weeks[0].month).toBeTruthy()
    expect(weeks[1].month).toBeNull()
    expect(weeks[2].month).toBeTruthy()
  })

  it('добавляет к подписи дня, достигнута ли цель', () => {
    const days = activityCalendar(state, 'ru', NOW, 1)[0].days
    expect(days[0].title).toContain('5 ответов')
    expect(days[0].title).toContain('цель не достигнута')
    expect(days[2].title).toContain('цель достигнута')
    expect(activityCalendar(state, 'en', NOW, 1)[0].days[2].title).toContain('goal reached')
  })
})

describe('summarizeCalendar', () => {
  it('считает активные дни, дни с целью и лучшую серию без будущих дней', () => {
    const state = blankState({
      goal: 20,
      days: { '2026-01-05': 20, '2026-01-06': 5, '2026-01-07': 30, '2026-01-09': 25 },
    })
    // Неделя 5–11 января: ответы в пн, вт, ср и пт, чт и сб пустые, вс — будущий день.
    expect(summarizeCalendar(activityCalendar(state, 'ru', NOW, 1))).toEqual({
      activeDays: 4,
      goalDays: 3,
      bestStreak: 3,
      days: 6,
    })
  })

  it('на пустом календаре всё нулевое', () => {
    expect(summarizeCalendar([])).toEqual({ activeDays: 0, goalDays: 0, bestStreak: 0, days: 0 })
  })
})

describe('memoryLevels', () => {
  it('раскладывает слова с ответами по уровням повторения', () => {
    const state = blankState({
      words: {
        'a:1': word(0, 1, 0, 1, NOW),
        'a:2': word(1, 2, 2, 0, NOW),
        'a:3': word(3, 3, 3, 0, NOW),
        'b:1': word(6, 6, 6, 0, NOW),
        'b:2': word(0, 0, 0, 0, 0),
        'z:1': word(4, 4, 4, 0, NOW),
      },
    })
    const buckets = memoryLevels(state, COURSE)
    expect(buckets).toHaveLength(7)
    expect(buckets.map((bucket) => bucket.count)).toEqual([1, 1, 0, 1, 0, 0, 1])
    expect(buckets.map((bucket) => bucket.learned)).toEqual([false, false, false, true, true, true, true])
    expect(buckets[3].interval).toBe(3 * 86_400_000)
  })

  it('на пустом состоянии все уровни нулевые', () => {
    expect(memoryLevels(blankState(), COURSE).every((bucket) => bucket.count === 0)).toBe(true)
  })
})

describe('intervalLabel', () => {
  const DAY_MS = 86_400_000

  it('пишет число и единицу в нужной форме', () => {
    expect(intervalLabel('ru', 0)).toEqual({ n: 'сразу', unit: '', text: 'сразу' })
    expect(intervalLabel('ru', 600_000)).toEqual({ n: '10', unit: 'минут', text: '10 минут' })
    expect(intervalLabel('ru', 2 * 3_600_000)).toEqual({ n: '2', unit: 'часа', text: '2 часа' })
    expect(intervalLabel('ru', DAY_MS)).toEqual({ n: '1', unit: 'день', text: '1 день' })
    expect(intervalLabel('ru', 3 * DAY_MS)).toEqual({ n: '3', unit: 'дня', text: '3 дня' })
    expect(intervalLabel('ru', 7 * DAY_MS)).toEqual({ n: '7', unit: 'дней', text: '7 дней' })
    expect(intervalLabel('ru', 21 * DAY_MS)).toEqual({ n: '21', unit: 'день', text: '21 день' })
  })

  it('по-английски', () => {
    expect(intervalLabel('en', 0)).toEqual({ n: 'now', unit: '', text: 'now' })
    expect(intervalLabel('en', DAY_MS)).toEqual({ n: '1', unit: 'day', text: '1 day' })
    expect(intervalLabel('en', 21 * DAY_MS)).toEqual({ n: '21', unit: 'days', text: '21 days' })
  })
})

describe('topicStats', () => {
  it('считает выученное, ответы и точность по темам', () => {
    const state = blankState({
      words: {
        'a:1': word(3, 4, 3, 1, NOW + 1000),
        'a:2': word(1, 2, 1, 1, NOW - 1000),
        'b:1': word(0, 0, 0, 0, 0),
        'z:1': word(5, 5, 5, 0, NOW),
      },
    })
    expect(topicStats(state, COURSE, NOW)).toEqual([
      { catId: 'a', total: 4, seen: 2, known: 1, due: 1, answers: 6, correct: 4, accuracy: 67 },
      { catId: 'b', total: 4, seen: 0, known: 0, due: 0, answers: 0, correct: 0, accuracy: null },
    ])
  })
})

describe('weakestTopics', () => {
  const stat = (catId: string, accuracy: number | null, answers: number): TopicStat => ({
    catId,
    total: 4,
    seen: 0,
    known: 0,
    due: 0,
    answers,
    correct: 0,
    accuracy,
  })

  it('ставит вперёд темы с худшей точностью, при равенстве — с большим числом ответов', () => {
    const stats = [stat('a', 90, 10), stat('b', null, 0), stat('c', 50, 5), stat('d', 50, 9), stat('e', 70, 3)]
    expect(weakestTopics(stats, 3).map((item) => item.catId)).toEqual(['d', 'c', 'e'])
  })

  it('не меняет исходный список', () => {
    const stats = [stat('a', 90, 10), stat('b', 40, 2)]
    weakestTopics(stats)
    expect(stats.map((item) => item.catId)).toEqual(['a', 'b'])
  })
})

describe('scoreBand', () => {
  it('делит результат на полосы', () => {
    expect(scoreBand(false, null)).toBe('none')
    expect(scoreBand(false, 80)).toBe('none')
    expect(scoreBand(true, 49)).toBe('poor')
    expect(scoreBand(true, 50)).toBe('fair')
    expect(scoreBand(true, 69)).toBe('fair')
    expect(scoreBand(true, 70)).toBe('good')
    expect(scoreBand(true, 89)).toBe('good')
    expect(scoreBand(true, 90)).toBe('excellent')
    expect(scoreBand(true, 100)).toBe('excellent')
  })
})

describe('progressSections: пустые разделы скрыты', () => {
  it('на пустом состоянии и при нулях все разделы с данными скрыты', () => {
    const zeroes = blankState({ days: { '2026-01-10': 0 }, words: { 'a:1': word(0, 0, 0, 0, 0) } })
    expect(hasActivityData(zeroes)).toBe(false)
    expect(hasWordsData(zeroes, COURSE)).toBe(false)
    expect(hasLessonsData(zeroes, COURSE)).toBe(false)
    expect(hasResultsData(zeroes)).toBe(false)
    expect(progressSections(zeroes, COURSE)).toEqual({ activity: false, words: false, lessons: false, results: false })
  })

  it('активность видна, когда есть хотя бы один день с ответами', () => {
    expect(hasActivityData(blankState({ days: { '2026-01-09': 3, '2026-01-10': 0 } }))).toBe(true)
    expect(hasActivityData(blankState({ days: { '2026-01-09': 0 } }))).toBe(false)
  })

  it('слова видны, когда слово курса получило хотя бы один ответ', () => {
    expect(hasWordsData(blankState({ words: { 'a:1': word(0, 1, 0, 1, NOW) } }), COURSE)).toBe(true)
    // Слова чужих тем и нулевые ответы раздел не открывают.
    expect(hasWordsData(blankState({ words: { 'z:1': word(1, 5, 5, 0, NOW) } }), COURSE)).toBe(false)
    expect(hasWordsData(blankState({ words: { 'a:1': word(1, 0, 0, 0, NOW) } }), COURSE)).toBe(false)
  })

  it('уроки видны, когда начат хотя бы один урок курса', () => {
    expect(hasLessonsData(completeLesson(blankState(), 'a', 0, 80), COURSE)).toBe(true)
    // Попытка без завершения — урок уже начат.
    expect(hasLessonsData(blankState({ lessons: { 'b-2': { done: false, best: 30 } } }), COURSE)).toBe(true)
    expect(hasLessonsData(blankState({ lessons: { 'z-1': { done: true, best: 90 } } }), COURSE)).toBe(false)
  })

  it('результаты видны при результате теста или сыгранной партии', () => {
    const test = { best: 80, last: 80, attempts: 1, passed: true, at: NOW, seen: [] }
    expect(hasResultsData(blankState({ tests: { a1: test } }))).toBe(true)
    expect(hasResultsData(blankState({ games: { pairs: { plays: 1, best: {}, endless: 0 } } }))).toBe(true)
    expect(hasResultsData(blankState({ games: { pairs: { plays: 0, best: {}, endless: 0 } } }))).toBe(false)
  })

  it('частично заполненный прогресс открывает только разделы с данными', () => {
    // Урок пройден: видны уроки, но активность, слова и результаты ещё пусты.
    const state = completeLesson(blankState(), 'a', 0, 80)
    expect(progressSections(state, COURSE)).toEqual({ activity: false, words: false, lessons: true, results: false })
    // Стоит один ответ по слову — открываются слова, остальные остаются скрытыми.
    const words = { ...state, words: { 'a:1': word(1, 1, 1, 0, NOW + 1000) } }
    expect(progressSections(words, COURSE)).toEqual({ activity: false, words: true, lessons: true, results: false })
  })
})

describe('lessonMatrix', () => {
  it('строит строку на тему и клетку на урок', () => {
    let state = blankState()
    state = completeLesson(state, 'a', 0, 95)
    state = completeLesson(state, 'a', 1, 40)
    state = { ...state, lessons: { ...state.lessons, 'b-2': { done: false, best: 30 } } }
    expect(lessonMatrix(state, COURSE)).toEqual([
      {
        catId: 'a',
        cells: [
          { index: 0, done: true, best: 95, band: 'excellent' },
          { index: 1, done: true, best: 40, band: 'poor' },
        ],
      },
      {
        catId: 'b',
        cells: [
          { index: 0, done: false, best: null, band: 'none' },
          { index: 1, done: false, best: 30, band: 'none' },
        ],
      },
    ])
  })
})
