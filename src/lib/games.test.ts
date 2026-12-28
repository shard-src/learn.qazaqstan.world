import { describe, expect, it } from 'vitest'
import {
  GAMES,
  buildGrid,
  canScramble,
  categoryIds,
  gameMeta,
  gameRecord,
  gameScope,
  harmonyOf,
  isAssemblable,
  isGameId,
  lineCells,
  pickWords,
  placementAt,
  scramble,
  sortRound,
} from './games'
import { resolveRounds, roundsConfig } from './game-config'
import type { GameId, GameMeta } from './games'
import { wordKeys } from './tasks'
import type { Category, Course, GameState, Word } from './types'

/** Детерминированный генератор случайных чисел для тестов. */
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

const CATS: Category[] = [
  { id: 'a', icon: 'A', grammar: 'ga', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
  { id: 'b', icon: 'B', grammar: 'gb', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a2' },
  { id: 'c', icon: 'C', grammar: 'gc', kk: 'В', name: { ru: 'Тема В', en: 'Topic C' }, level: 'b1' },
]

const COURSE: Course = { version: 1, lessonSize: 25, lessonsPerCategory: 4, categories: CATS, grammar: [] }

function word(catId: string, kk: string, ru: string, en: string): Word {
  return {
    id: catId + ':' + kk,
    catId,
    kk,
    ex: 'Бұл ' + kk + '.',
    ru: { w: ru, ex: 'Это ' + ru + '.' },
    en: { w: en, ex: 'This is ' + en + '.' },
  }
}

describe('метаданные игр', () => {
  it('семь игр с уникальными id', () => {
    expect(GAMES.map((g) => g.id)).toEqual(['pairs', 'speed', 'assemble', 'endings', 'sort', 'find', 'reveal'])
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length)
  })

  it('isGameId и gameMeta', () => {
    expect(isGameId('pairs')).toBe(true)
    expect(isGameId('fall')).toBe(false)
    expect(isGameId(7)).toBe(false)
    expect(isGameId(undefined)).toBe(false)
    expect(gameMeta('find')).toMatchObject({ words: true, lowerIsBetter: true })
    expect(gameMeta('endings')).toMatchObject({ words: false, lowerIsBetter: false })
  })

  it('categoryIds: все темы или темы уровня', () => {
    expect(categoryIds(COURSE, 'all')).toEqual(['a', 'b', 'c'])
    expect(categoryIds(COURSE, 'a1')).toEqual(['a'])
    expect(categoryIds(COURSE, 'b1')).toEqual(['c'])
    expect(categoryIds(COURSE, 'c1')).toEqual([])
  })
})

describe('gameScope: уровень слов игры', () => {
  it('«Сортировка» всегда берёт все темы', () => {
    expect(gameScope('sort', '', null)).toBe('all')
    expect(gameScope('sort', '', 'b1')).toBe('all')
    expect(gameScope('sort', 'a2', 'b1')).toBe('all')
  })

  it('явный уровень в адресе применяется как есть у любого пользователя', () => {
    expect(gameScope('pairs', 'b1', null)).toBe('b1')
    expect(gameScope('pairs', 'a2', 'b1')).toBe('a2')
    expect(gameScope('pairs', 'c1', 'a1')).toBe('c1')
  })

  it('явный «all» в адресе включает все уровни у любого пользователя', () => {
    expect(gameScope('pairs', 'all', 'b1')).toBe('all')
    expect(gameScope('pairs', 'all', null)).toBe('all')
  })

  it('без адреса — выбранный уровень, а у новичка без выбора — A1', () => {
    expect(gameScope('pairs', '', 'b1')).toBe('b1')
    expect(gameScope('pairs', '', null)).toBe('a1')
    expect(gameScope('pairs', '', 'a1')).toBe('a1')
    expect(gameScope('pairs', '', 'c1')).toBe('c1')
  })

  it('неизвестный сегмент в адресе — как без адреса', () => {
    expect(gameScope('pairs', 'xyz', 'b1')).toBe('b1')
    expect(gameScope('pairs', 'xyz', null)).toBe('a1')
  })
})

describe('pickWords', () => {
  const list = [
    word('a', 'Бір', 'один', 'one'),
    word('a', 'Екі', 'два', 'two'),
    word('a', 'Үш', 'три', 'three'),
    word('a', 'Төрт', 'четыре', 'four'),
  ]

  it('берёт n разных слов и не меняет исходный список', () => {
    const picked = pickWords(list, 3, mulberry32(1))
    expect(picked).toHaveLength(3)
    expect(new Set(picked.map((w) => w.id)).size).toBe(3)
    expect(list).toHaveLength(4)
  })

  it('не берёт слова с одинаковым переводом', () => {
    const dup = [...list, word('a', 'Бес', 'пять', 'five'), word('a', 'Алты', 'пять', 'six')]
    const picked = pickWords(dup, 6, mulberry32(2))
    expect(picked).toHaveLength(5)
    expect(new Set(picked.map((w) => w.ru.w)).size).toBe(5)
  })

  it('отдаёт меньше, если слов не хватает', () => {
    expect(pickWords(list, 10, mulberry32(3))).toHaveLength(4)
    expect(pickWords([], 5)).toEqual([])
  })

  it('не берёт омонимы и слова с одинаковым переводом', () => {
    const dup: Word[] = [
      word('a', 'Бір', 'один', 'one'),
      word('b', 'Бір', 'первый', 'first'), // омоним: то же казахское слово
      word('a', 'Екі', 'два', 'two'),
      word('b', 'Екі', 'два', 'two'), // то же слово и оба перевода
      word('a', 'Үш', 'три', 'three'),
      word('a', 'Төрт', 'четыре', 'four'),
      word('b', 'Төрт', 'четыре', 'four'), // тот же перевод
      word('a', 'Бес', 'пять', 'five'),
      word('a', 'Алты', 'шесть', 'six'),
      word('a', 'Жеті', 'семь', 'seven'),
    ]
    const picked = pickWords(dup, 10, mulberry32(5))
    expect(picked).toHaveLength(7)
    const keys = new Set<string>()
    for (const w of picked) {
      for (const key of wordKeys(w)) {
        expect(keys.has(key)).toBe(false)
        keys.add(key)
      }
    }
    expect(dup).toHaveLength(10)
  })
})

describe('гармония и сборка слова', () => {
  it('harmonyOf: твёрдые, мягкие и слова без гласных', () => {
    expect(harmonyOf('бала')).toBe('hard')
    expect(harmonyOf('мысық')).toBe('hard')
    expect(harmonyOf('оқу')).toBe('hard')
    expect(harmonyOf('бұл')).toBe('hard')
    expect(harmonyOf('әке')).toBe('soft')
    expect(harmonyOf('кітап')).toBe('hard')
    expect(harmonyOf('әріп')).toBe('soft')
    expect(harmonyOf('үй')).toBe('soft')
    expect(harmonyOf('сөз')).toBe('soft')
    expect(harmonyOf('кхм')).toBeNull()
  })

  it('isAssemblable: одно казахское слово из 3–9 букв, которое можно перемешать', () => {
    expect(isAssemblable('сөз')).toBe(true)
    expect(isAssemblable('мектеп')).toBe(true)
    expect(isAssemblable('аба')).toBe(true)
    expect(isAssemblable('нан')).toBe(true)
    expect(isAssemblable('а')).toBe(false)
    expect(isAssemblable('аб')).toBe(false)
    expect(isAssemblable('ааа')).toBe(false)
    expect(isAssemblable('бағдарлама')).toBe(false)
    expect(isAssemblable('екі сөз')).toBe(false)
    expect(isAssemblable('сөз-')).toBe(false)
    expect(isAssemblable('word')).toBe(false)
  })

  it('canScramble: нужно хотя бы две разные буквы', () => {
    expect(canScramble('аба')).toBe(true)
    expect(canScramble('қазақ')).toBe(true)
    expect(canScramble('ааа')).toBe(false)
    expect(canScramble('Аа')).toBe(false)
    expect(canScramble('')).toBe(false)
  })

  it('scramble: те же буквы в другом порядке', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const next = scramble('кітап', mulberry32(seed))
      expect(next).toHaveLength(5)
      expect([...next].sort()).toEqual([...'кітап'].sort())
      expect(next.join('')).not.toBe('кітап')
    }
    // слово из одинаковых букв переставить нельзя
    expect(scramble('ааа', mulberry32(1)).join('')).toBe('ааа')
    expect(scramble('а')).toEqual(['а'])
  })

  it('scramble: палиндромы всегда перемешиваются, при любом зерне', () => {
    const palindromes = ['аба', 'қазақ', 'нан', 'көк', 'қырық', 'ауа', 'ара', 'шаш']
    const constant: () => number = () => 0.999
    for (const word of palindromes) {
      expect(canScramble(word)).toBe(true)
      const expected = [...word].sort()
      for (const rng of [constant, mulberry32(1), mulberry32(7), mulberry32(42)]) {
        const next = scramble(word, rng)
        expect(next.join('')).not.toBe(word)
        expect([...next].sort()).toEqual(expected)
      }
      // детерминированный запасной вариант: первая пара разных букв меняется местами
      const fallback = scramble(word, constant)
      expect(fallback.join('')).not.toBe(word)
    }
  })
})

describe('сетка поиска слов', () => {
  const words = ['кітап', 'мектеп', 'қала']

  it('buildGrid расставляет слова по строкам и столбцам без конфликтов', () => {
    const grid = buildGrid(words, 8, mulberry32(7))
    expect(grid).not.toBeNull()
    if (!grid) return
    expect(grid.size).toBe(8)
    expect(grid.cells).toHaveLength(8)
    for (const row of grid.cells) {
      expect(row).toHaveLength(8)
      for (const ch of row) expect(ch).toHaveLength(1)
    }
    expect(grid.placements.map((p) => p.word).sort()).toEqual(['КІТАП', 'МЕКТЕП', 'ҚАЛА'].sort())
    for (const p of grid.placements) {
      const text = p.cells.map((cell) => grid.cells[cell.r][cell.c]).join('')
      expect(text).toBe(p.word)
      const rows = new Set(p.cells.map((c) => c.r))
      const cols = new Set(p.cells.map((c) => c.c))
      expect(rows.size === 1 || cols.size === 1).toBe(true)
      for (const cell of p.cells) {
        expect(cell.r).toBeGreaterThanOrEqual(0)
        expect(cell.r).toBeLessThan(8)
        expect(cell.c).toBeGreaterThanOrEqual(0)
        expect(cell.c).toBeLessThan(8)
      }
    }
  })

  it('buildGrid возвращает null, если слово длиннее сетки', () => {
    expect(buildGrid(['кітаптар'], 5, mulberry32(1))).toBeNull()
  })

  it('lineCells: строка, столбец, обратный порядок, диагональ', () => {
    expect(lineCells({ r: 1, c: 2 }, { r: 1, c: 5 })).toEqual([
      { r: 1, c: 2 },
      { r: 1, c: 3 },
      { r: 1, c: 4 },
      { r: 1, c: 5 },
    ])
    expect(lineCells({ r: 1, c: 5 }, { r: 1, c: 2 })).toEqual([
      { r: 1, c: 2 },
      { r: 1, c: 3 },
      { r: 1, c: 4 },
      { r: 1, c: 5 },
    ])
    expect(lineCells({ r: 3, c: 2 }, { r: 0, c: 2 })).toEqual([
      { r: 0, c: 2 },
      { r: 1, c: 2 },
      { r: 2, c: 2 },
      { r: 3, c: 2 },
    ])
    expect(lineCells({ r: 2, c: 2 }, { r: 2, c: 2 })).toEqual([{ r: 2, c: 2 }])
    expect(lineCells({ r: 0, c: 0 }, { r: 2, c: 2 })).toBeNull()
  })

  it('placementAt: находит слово в любом направлении и не находит повторно', () => {
    const grid = buildGrid(words, 8, mulberry32(7))
    expect(grid).not.toBeNull()
    if (!grid) return
    const found = new Set<string>()
    for (const p of grid.placements) {
      expect(placementAt(grid, p.cells, found)?.word).toBe(p.word)
      expect(placementAt(grid, [...p.cells].reverse(), found)?.word).toBe(p.word)
      found.add(p.word)
      expect(placementAt(grid, p.cells, found)).toBeNull()
    }
    expect(found.size).toBe(3)
  })
})

describe('sortRound', () => {
  const list: Word[] = [
    word('a', 'Бала', 'ребёнок', 'child'),
    word('a', 'Әріп', 'буква', 'letter'),
    word('b', 'Мысық', 'кошка', 'cat'),
    word('b', 'Үй', 'дом', 'house'),
    word('c', 'Достар', 'друзья', 'friends'),
    word('c', 'Мұғалім', 'учитель', 'teacher'),
  ]

  it('гармония: делит слова по последней гласной', () => {
    const round = sortRound('harmony', list, CATS, 12, mulberry32(1))
    expect(round).not.toBeNull()
    if (!round) return
    expect(round.buckets).toEqual([{ key: 'hard' }, { key: 'soft' }])
    expect(round.items).toHaveLength(6)
    for (const item of round.items) {
      expect(item.bucket).toBe(harmonyOf(item.word.kk) === 'hard' ? 0 : 1)
    }
  })

  it('уровень: A1–A2 в первой корзине, B1–C1 во второй', () => {
    const round = sortRound('level', list, CATS, 12, mulberry32(2))
    expect(round).not.toBeNull()
    if (!round) return
    expect(round.buckets).toEqual([{ key: 'low' }, { key: 'high' }])
    expect(round.items).toHaveLength(6)
    for (const item of round.items) {
      const level = CATS.find((c) => c.id === item.word.catId)?.level
      expect(item.bucket).toBe(level === 'a1' || level === 'a2' ? 0 : 1)
    }
  })

  it('тема: 2–3 темы, слова лежат в своей корзине', () => {
    const round = sortRound('topic', list, CATS, 12, mulberry32(3))
    expect(round).not.toBeNull()
    if (!round) return
    expect(round.buckets.length).toBeGreaterThanOrEqual(2)
    expect(round.buckets.length).toBeLessThanOrEqual(3)
    expect(round.buckets.map((b) => b.catId)).toEqual(round.buckets.map((b) => b.key))
    const byCat = new Map<string, number>()
    for (const item of round.items) {
      expect(round.buckets[item.bucket].catId).toBe(item.word.catId)
      // слова одной темы не разложены по разным корзинам
      expect(byCat.get(item.word.catId) ?? item.bucket).toBe(item.bucket)
      byCat.set(item.word.catId, item.bucket)
    }
  })

  it('возвращает null, если слов для раунда не хватает', () => {
    expect(sortRound('harmony', [word('a', 'Кхм', 'мм', 'mm')], CATS, 12, mulberry32(4))).toBeNull()
    expect(sortRound('harmony', [], CATS)).toBeNull()
    expect(sortRound('level', [], CATS)).toBeNull()
    expect(sortRound('topic', [word('a', 'Бала', 'ребёнок', 'child')], CATS)).toBeNull()
  })

  it('не кладёт омоним в раунд дважды ни в одном режиме', () => {
    const withTwin = [...list, word('a', 'Бала', 'дитя', 'kid')]
    for (const mode of ['harmony', 'level', 'topic'] as const) {
      const round = sortRound(mode, withTwin, CATS, 12, mulberry32(6))
      expect(round).not.toBeNull()
      if (!round) continue
      expect(round.items).toHaveLength(6)
      const kk = round.items.map((item) => item.word.kk.toLowerCase())
      expect(new Set(kk).size).toBe(kk.length)
    }
  })
})

describe('число раундов', () => {
  it('у каждой игры есть варианты и значение по умолчанию', () => {
    for (const game of GAMES) {
      expect(game.rounds.length).toBeGreaterThan(1)
      expect(game.rounds).toContain(game.defaultRounds)
      expect(new Set(game.rounds).size).toBe(game.rounds.length)
      expect(game.roundUnit).toMatch(/^games\.unit\./)
      expect(game.endlessUnit).toMatch(/^games\.unit\./)
    }
  })

  it('resolveRounds берёт сохранённый выбор или значение по умолчанию', () => {
    expect(resolveRounds('pairs', 8)).toBe(8)
    expect(resolveRounds('pairs', 7)).toBe(6)
    expect(resolveRounds('pairs', undefined)).toBe(6)
    expect(resolveRounds('speed', 90)).toBe(90)
    expect(resolveRounds('nope', 8)).toBe(0)
    expect(roundsConfig('pairs')).toEqual({ rounds: [4, 6, 8, 10], defaultRounds: 6, roundUnit: 'games.unit.pairs' })
    expect(roundsConfig('nope')).toBeUndefined()
    expect(roundsConfig('constructor')).toBeUndefined()
  })
})

describe('рекорд игры', () => {
  const game = (id: GameId): GameMeta => {
    const found = gameMeta(id)
    if (!found) throw new Error('нет игры ' + id)
    return found
  }
  const rec = (best: Record<string, number>, plays: number, endless: number): GameState => ({ best, plays, endless })

  it('без правильных ответов рекорда нет', () => {
    expect(gameRecord(game('pairs'), undefined)).toBeNull()
    expect(gameRecord(game('pairs'), rec({}, 0, 0))).toBeNull()
    expect(gameRecord(game('assemble'), rec({ '8': 0 }, 1, 0))).toBeNull()
  })

  it('берёт максимум правильных из партии и бесконечного режима', () => {
    expect(gameRecord(game('speed'), rec({ '30': 5, '60': 9 }, 2, 40))).toBe(40)
    expect(gameRecord(game('speed'), rec({ '30': 5, '60': 9 }, 2, 3))).toBe(9)
    expect(gameRecord(game('assemble'), rec({ '8': 6 }, 1, 0))).toBe(6)
    expect(gameRecord(game('sort'), rec({}, 1, 18))).toBe(18)
  })

  it('в «Парах» и «Найди слова» считает пары и слова, а не ходы и секунды', () => {
    expect(gameRecord(game('pairs'), rec({ '6': 12 }, 3, 0))).toBe(6)
    expect(gameRecord(game('pairs'), rec({ '6': 12, '10': 25 }, 4, 6))).toBe(10)
    expect(gameRecord(game('pairs'), rec({}, 0, 6))).toBe(6)
    expect(gameRecord(game('find'), rec({ '5': 40 }, 1, 12))).toBe(12)
    expect(gameRecord(game('find'), rec({ '5': 40 }, 1, 3))).toBe(5)
  })
})
