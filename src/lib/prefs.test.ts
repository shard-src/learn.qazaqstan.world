import { describe, expect, it } from 'vitest'
import { GOAL_OPTIONS, goalOptions, readSkipIntro, saveSkipIntro, SKIP_INTRO_KEY } from './prefs'

/** Подставное хранилище в памяти. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

describe('prefs: «не показывать вступление»', () => {
  it('по умолчанию вступление пропускается: сразу первое задание', () => {
    expect(readSkipIntro(memoryStorage())).toBe(true)
    expect(readSkipIntro(null)).toBe(true)
  })

  it('выбор запоминается в localStorage и читается обратно', () => {
    const storage = memoryStorage()
    saveSkipIntro(false, storage)
    expect(storage.data.get(SKIP_INTRO_KEY)).toBe('0')
    expect(readSkipIntro(storage)).toBe(false)
    saveSkipIntro(true, storage)
    expect(storage.data.get(SKIP_INTRO_KEY)).toBe('1')
    expect(readSkipIntro(storage)).toBe(true)
  })

  it('недоступное или бросающее хранилище не ломает чтение и запись', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(readSkipIntro(broken)).toBe(true)
    expect(() => saveSkipIntro(false, broken)).not.toThrow()
    expect(() => saveSkipIntro(false, null)).not.toThrow()
  })
})

describe('prefs: цель дня в онбординге', () => {
  it('набор вариантов — 10, 20, 30', () => {
    expect(GOAL_OPTIONS).toEqual([10, 20, 30])
    expect(goalOptions(10)).toEqual([10, 20, 30])
    expect(goalOptions(20)).toEqual([10, 20, 30])
    expect(goalOptions(30)).toEqual([10, 20, 30])
  })

  it('сохранённая цель вне набора показывается дополнительным вариантом', () => {
    expect(goalOptions(40)).toEqual([10, 20, 30, 40])
    expect(goalOptions(80)).toEqual([10, 20, 30, 80])
    expect(goalOptions(15)).toEqual([10, 15, 20, 30])
    expect(goalOptions(Number.NaN)).toEqual([10, 20, 30])
  })
})
