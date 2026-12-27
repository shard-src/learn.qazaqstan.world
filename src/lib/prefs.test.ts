import { describe, expect, it } from 'vitest'
import {
  GOAL_OPTIONS,
  goalOptions,
  readSkipIntro,
  readSkipIntroChoice,
  readSoundEnabled,
  readSoundRate,
  saveSkipIntro,
  saveSoundEnabled,
  saveSoundRate,
  SKIP_INTRO_KEY,
  SOUND_KEY,
  SOUND_RATE_KEY,
} from './prefs'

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

describe('prefs: настройки звука', () => {
  it('по умолчанию озвучка включена, скорость 1×', () => {
    expect(readSoundEnabled(memoryStorage())).toBe(true)
    expect(readSoundEnabled(null)).toBe(true)
    expect(readSoundRate(memoryStorage())).toBe(1)
    expect(readSoundRate(null)).toBe(1)
  })

  it('включение и скорость запоминаются в localStorage и читаются обратно', () => {
    const storage = memoryStorage()
    saveSoundEnabled(false, storage)
    expect(storage.data.get(SOUND_KEY)).toBe('0')
    expect(readSoundEnabled(storage)).toBe(false)
    saveSoundEnabled(true, storage)
    expect(storage.data.get(SOUND_KEY)).toBe('1')
    expect(readSoundEnabled(storage)).toBe(true)
    saveSoundRate(0.8, storage)
    expect(storage.data.get(SOUND_RATE_KEY)).toBe('0.8')
    expect(readSoundRate(storage)).toBe(0.8)
    saveSoundRate(1, storage)
    expect(storage.data.get(SOUND_RATE_KEY)).toBe('1')
    expect(readSoundRate(storage)).toBe(1)
  })

  it('неверные значения в хранилище дают значения по умолчанию', () => {
    expect(readSoundEnabled(memoryStorage({ [SOUND_KEY]: 'нет' }))).toBe(true)
    expect(readSoundEnabled(memoryStorage({ [SOUND_KEY]: '' }))).toBe(true)
    expect(readSoundRate(memoryStorage({ [SOUND_RATE_KEY]: '2' }))).toBe(1)
    expect(readSoundRate(memoryStorage({ [SOUND_RATE_KEY]: '0.5' }))).toBe(1)
    expect(readSoundRate(memoryStorage({ [SOUND_RATE_KEY]: '' }))).toBe(1)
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
    expect(readSoundEnabled(broken)).toBe(true)
    expect(readSoundRate(broken)).toBe(1)
    expect(() => saveSoundEnabled(false, broken)).not.toThrow()
    expect(() => saveSoundRate(0.8, broken)).not.toThrow()
    expect(() => saveSoundEnabled(false, null)).not.toThrow()
    expect(() => saveSoundRate(0.8, null)).not.toThrow()
  })
})

describe('prefs: выбор вступления отличает «не выбран» от «выбрано true»', () => {
  it('новый профиль: выбора ещё нет — null, а прежнее умолчание readSkipIntro остаётся true', () => {
    const storage = memoryStorage()
    expect(readSkipIntroChoice(storage)).toBeNull()
    expect(readSkipIntroChoice(null)).toBeNull()
    expect(readSkipIntro(storage)).toBe(true)
  })

  it('сохранённый выбор читается обратно: «1» — true, «0» — false', () => {
    const storage = memoryStorage()
    saveSkipIntro(true, storage)
    expect(readSkipIntroChoice(storage)).toBe(true)
    expect(readSkipIntro(storage)).toBe(true)
    saveSkipIntro(false, storage)
    expect(readSkipIntroChoice(storage)).toBe(false)
    expect(readSkipIntro(storage)).toBe(false)
  })

  it('старые ключи и мусор в хранилище не считаются выбором', () => {
    expect(readSkipIntroChoice(memoryStorage({ [SKIP_INTRO_KEY]: '' }))).toBeNull()
    expect(readSkipIntroChoice(memoryStorage({ [SKIP_INTRO_KEY]: 'true' }))).toBeNull()
    expect(readSkipIntroChoice(memoryStorage({ [SKIP_INTRO_KEY]: 'yes' }))).toBeNull()
  })

  it('недоступное или бросающее хранилище не ломает чтение выбора', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(readSkipIntroChoice(broken)).toBeNull()
    expect(readSkipIntroChoice(memoryStorage())).toBeNull()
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
