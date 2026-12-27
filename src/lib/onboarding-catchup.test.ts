import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { messages } from '../i18n'
import { ONBOARDING_KEY, hasProgress, hasSeen, markSeen, needsCatchUp, needsOnboarding, startedLevelOf } from '../components/Onboarding'
import { blankState } from './store'
import type { Course, WordState } from './types'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

/** Открывающие теги <name …> с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

const onboardingSrc = flat(read('../components/Onboarding.tsx'))
const courseSrc = flat(read('../pages/Course.tsx'))
const catchupStart = onboardingSrc.indexOf('export function CatchUpCard')
const catchup = catchupStart >= 0 ? onboardingSrc.slice(catchupStart) : ''

type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void }

// Дескриптор, а не чтение свойства: в Node 26 обращение к localStorage даёт ExperimentalWarning.
const originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const data = new Map(Object.entries(initial))
  const storage: StorageLike = {
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true })
  return data
}

afterEach(() => {
  if (originalStorageDescriptor) Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

const COURSE: Course = {
  version: 1,
  lessonSize: 2,
  lessonsPerCategory: 2,
  categories: [
    { id: 'greetings', icon: 'G', grammar: 'g', kk: 'С', name: { ru: 'Знакомство', en: 'Greetings' }, level: 'a1' },
    { id: 'culture', icon: 'C', grammar: 'g', kk: 'М', name: { ru: 'Культура', en: 'Culture' }, level: 'b1' },
    { id: 'economy', icon: 'E', grammar: 'g', kk: 'Э', name: { ru: 'Экономика', en: 'Economy' }, level: 'b2' },
  ],
  grammar: [],
}

const word = (t: number, n = 1): WordState => ({ l: 1, n, c: 0, w: 0, due: 0, t })

describe('догоняющая карточка: кому показывается', () => {
  it('прогресс уже есть, онбординг не показывали — карточка нужна, полный онбординг нет', () => {
    stubStorage()
    const state = blankState({ xp: 10 })
    expect(hasSeen()).toBe(false)
    expect(hasProgress(state)).toBe(true)
    expect(needsOnboarding(state)).toBe(false)
    expect(needsCatchUp(state)).toBe(true)
  })

  it('свежий профиль без прогресса — полный онбординг, а не карточка', () => {
    stubStorage()
    const state = blankState()
    expect(hasProgress(state)).toBe(false)
    expect(needsOnboarding(state)).toBe(true)
    expect(needsCatchUp(state)).toBe(false)
  })

  it('после «Понятно» (markSeen) карточка больше не показывается даже с прогрессом', () => {
    const data = stubStorage()
    const state = blankState({ xp: 10 })
    expect(needsCatchUp(state)).toBe(true)
    markSeen()
    expect(data.get(ONBOARDING_KEY)).toBe('1')
    expect(hasSeen()).toBe(true)
    expect(needsCatchUp(state)).toBe(false)
  })

  it('у нажавших «Пропустить» (ключ онбординга уже стоит) карточки нет', () => {
    stubStorage({ [ONBOARDING_KEY]: '1' })
    expect(needsCatchUp(blankState({ xp: 10 }))).toBe(false)
    expect(needsCatchUp(blankState({ lessons: { 'culture-1': { done: true, best: 90 } } }))).toBe(false)
  })
})

describe('догоняющая карточка: уровень по начатой теме', () => {
  it('тему определить нельзя — уровень A1', () => {
    expect(startedLevelOf(blankState({ xp: 10 }), COURSE)).toBe('a1')
  })

  it('уровень берётся из темы начатого урока в state.lessons', () => {
    const state = blankState({ lessons: { 'culture-2': { done: true, best: 80 } } })
    expect(startedLevelOf(state, COURSE)).toBe('b1')
  })

  it('урок ещё не пройден (state.lessons пуст) — уровень по самому свежему отвеченному слову', () => {
    const state = blankState({
      words: {
        'culture:мәдениет': word(100),
        'economy:банк': word(200),
      },
    })
    expect(state.lessons).toEqual({})
    expect(startedLevelOf(state, COURSE)).toBe('b2')
  })

  it('записи уроков важнее слов: выбранная тема урока не перетирается словами другой темы', () => {
    const state = blankState({
      lessons: { 'culture-1': { done: true, best: 70 } },
      words: { 'economy:банк': word(300) },
    })
    expect(startedLevelOf(state, COURSE)).toBe('b1')
  })

  it('битые ключи и чужие темы игнорируются — падаем на A1', () => {
    const state = blankState({
      lessons: { 'bad-key-x': { done: true, best: 50 } },
      words: {
        'unknown:слово': word(500),
        'greetings:сәлем': word(50, 0),
      },
    })
    expect(startedLevelOf(state, COURSE)).toBe('a1')
  })
})

describe('догоняющая карточка: разметка, кнопки и тексты', () => {
  it('карточка объявлена отдельно от полного онбординга и показывает уровень и цель дня', () => {
    expect(catchupStart).toBeGreaterThan(0)
    expect(catchup).toContain("t('catchup.title')")
    expect(catchup).toContain("t('catchup.lead')")
    expect(catchup).toContain("t('catchup.levelAuto')")
    expect(catchup).toContain("t('catchup.ok')")
    expect(catchup).toContain("t('onboarding.takeTest')")
    expect(catchup).toContain("t('onboarding.pickTestLevel')")
    const h2 = catchup.indexOf('<h2 id="catchup-title"')
    const h3 = catchup.indexOf('<h3 id="catchup-goal"')
    expect(h2).toBeGreaterThanOrEqual(0)
    expect(h3).toBeGreaterThan(h2)
    expect(catchup).not.toContain('<h1')
  })

  it('уровень ставится по умолчанию через setLevel и только если он ещё не выбран', () => {
    expect(catchup).toContain('useState<LevelId | null>(() => (state.level ? null : startedLevelOf(state, course)))')
    expect(catchup).toContain('update((s) => (s.level ? s : setLevel(s, autoLevel)))')
    expect(catchup).toContain('{autoLevel ? <p className="text-caption text-muted-foreground">{t(\'catchup.levelAuto\')}</p> : null}')
  })

  it('цель дня: те же goalOptions и chooseGoal, 10/20/30, выбранная цель отмечена', () => {
    expect(catchup).toContain('const choices = goalOptions(state.goal)')
    expect(catchup).toContain('{choices.map((n, i) => {')
    expect(catchup).toContain('const goal = Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(n)))')
    expect(catchup).toContain('if (goal === state.goal) return')
    expect(catchup).toContain('update((s) => ({ ...s, goal }))')
    expect(catchup).toContain('aria-checked={active}')
    expect(catchup).toContain('role="radiogroup"')
    expect(catchup).toContain('role="radio"')
    expect(catchup).toContain("plural(n, 'common.answers')")
    for (const key of ["'ArrowRight'", "'ArrowLeft'", "'ArrowUp'", "'ArrowDown'", "'Home'", "'End'"]) {
      expect(catchup).toContain(key)
    }
    expect(catchup).toContain('e.preventDefault()')
  })

  it('«Понятно» и переход к тесту закрывают карточку через markSeen', () => {
    expect(catchup).toContain('const dismiss = () => { markSeen() setVisible(false) onDone?.() }')
    expect(catchup).toContain("const startTest = (levelId: LevelId) => { markSeen() setVisible(false) onDone?.() navigate('/test/' + levelId) }")
    expect(catchup).toContain('{LEVEL_IDS.map((id) => (')
  })

  it('все кнопки карточки вторичные: единственная главная кнопка остаётся у онбординга/hero', () => {
    const cardButtons = tagsOf(catchup, 'Button')
    expect(cardButtons.length).toBeGreaterThanOrEqual(3)
    for (const tag of cardButtons) {
      expect(tag, 'главная кнопка в карточке: ' + tag.slice(0, 120)).toContain('variant=')
      expect(tag).not.toContain('data-touch="exempt"')
      expect(tag).not.toMatch(/size="(xs|sm|icon-xs|icon-sm)"/)
    }
    for (const tag of tagsOf(catchup, 'button').filter((item) => item.includes('role="radio"'))) {
      expect(tag, 'радио цели дня').toContain('min-h-11')
      expect(tag, 'радио цели дня').toContain('min-w-11')
    }
  })

  it('на главной карточка идёт после hero и только по needsCatchUp', () => {
    expect(courseSrc).toContain('const [catchupOpen, setCatchupOpen] = useState(() => needsCatchUp(state))')
    expect(courseSrc).toContain('{catchupOpen ? <CatchUpCard onDone={() => setCatchupOpen(false)} /> : null}')
    const hero = courseSrc.indexOf('<section className="clay clay-raised')
    const card = courseSrc.indexOf('<CatchUpCard')
    const today = courseSrc.indexOf('aria-labelledby="course-today-title"')
    expect(hero).toBeGreaterThanOrEqual(0)
    expect(card).toBeGreaterThan(hero)
    expect(today).toBeGreaterThan(card)
    expect(courseSrc).toContain('<Onboarding onDone={() => setOnboardingOpen(false)} />')
  })

  it('тексты карточки есть на обоих языках, без упрёка', () => {
    for (const key of ['catchup.title', 'catchup.lead', 'catchup.levelAuto', 'catchup.ok']) {
      expect(messages[key]?.ru, 'нет ru: ' + key).toBeTruthy()
      expect(messages[key]?.en, 'нет en: ' + key).toBeTruthy()
    }
    expect(messages['catchup.ok']?.ru).toBe('Понятно')
    expect(messages['catchup.ok']?.en).toBe('Got it')
    expect(messages['catchup.lead'].ru).not.toMatch(/забыли|пропустили|виноват/i)
    expect(messages['catchup.lead'].en).not.toMatch(/forgot|missed|fault/i)
  })
})
