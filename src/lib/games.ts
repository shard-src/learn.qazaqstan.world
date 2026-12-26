// Чистые функции игр: выбор слов, гармония, сборка слова и сетка для поиска.

import { shuffle, wordKeys } from './tasks'
import type { Category, Course, LevelId, Word } from './types'

export type GameId = 'pairs' | 'speed' | 'assemble' | 'endings' | 'sort' | 'find' | 'reveal'

export interface GameMeta {
  id: GameId
  /** Нужны ли слова курса. */
  words: boolean
  /** Меньше — лучше (ходы, секунды). */
  lowerIsBetter: boolean
  /** Ключ строки с единицей счёта. */
  unit: string
}

export const GAMES: readonly GameMeta[] = [
  { id: 'pairs', words: true, lowerIsBetter: true, unit: 'games.unit.moves' },
  { id: 'speed', words: true, lowerIsBetter: false, unit: 'games.unit.points' },
  { id: 'assemble', words: true, lowerIsBetter: false, unit: 'games.unit.words' },
  { id: 'endings', words: false, lowerIsBetter: false, unit: 'games.unit.words' },
  { id: 'sort', words: true, lowerIsBetter: false, unit: 'games.unit.words' },
  { id: 'find', words: true, lowerIsBetter: true, unit: 'games.unit.seconds' },
  { id: 'reveal', words: true, lowerIsBetter: false, unit: 'games.unit.words' },
]

export function isGameId(value: unknown): value is GameId {
  return typeof value === 'string' && GAMES.some((g) => g.id === value)
}

export function gameMeta(id: GameId): GameMeta | undefined {
  return GAMES.find((g) => g.id === id)
}

/** id тем уровня или всех тем курса. */
export function categoryIds(course: Course, level: LevelId | 'all'): string[] {
  return course.categories.filter((c) => level === 'all' || c.level === level).map((c) => c.id)
}

/**
 * Случайные слова без повторов: в одном раунде не встречаются одинаковые казахские слова
 * (омонимы из разных тем) и одинаковые переводы на русском и английском.
 */
export function pickWords(words: readonly Word[], n: number, rng: () => number = Math.random): Word[] {
  const out: Word[] = []
  const used = new Set<string>()
  for (const w of shuffle(words, rng)) {
    if (out.length >= n) break
    const keys = wordKeys(w)
    if (keys.some((key) => used.has(key))) continue
    keys.forEach((key) => used.add(key))
    out.push(w)
  }
  return out
}

export type Harmony = 'hard' | 'soft'

const HARD_VOWELS = 'аоұыуэюяё'
const SOFT_VOWELS = 'әөүіей'

/** Твёрдое или мягкое слово по последней гласной; null — гласных нет. */
export function harmonyOf(word: string): Harmony | null {
  for (let i = word.length - 1; i >= 0; i--) {
    const ch = word[i]?.toLowerCase() ?? ''
    if (HARD_VOWELS.includes(ch)) return 'hard'
    if (SOFT_VOWELS.includes(ch)) return 'soft'
  }
  return null
}

const WORD_RE = /^[А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі]+$/

/** Подходит ли слово для сборки из букв: одно слово из 3–9 букв. */
export function isAssemblable(word: string): boolean {
  return WORD_RE.test(word) && word.length >= 3 && word.length <= 9
}

/** Буквы слова в случайном порядке, отличном от исходного. */
export function scramble(word: string, rng: () => number = Math.random): string[] {
  const letters = Array.from(word)
  if (letters.length < 2) return letters
  for (let i = 0; i < 8; i++) {
    const next = shuffle(letters, rng)
    if (next.join('') !== word) return next
  }
  return letters.slice().reverse()
}

export interface Cell {
  r: number
  c: number
}

export interface Placement {
  word: string
  cells: Cell[]
}

export interface Grid {
  size: number
  cells: string[][]
  placements: Placement[]
}

export const GRID_FILLER = 'аәбвгғдежзийкқлмнңоөпрстуұүфхһцчшщыіэюя'

/**
 * Сетка для поиска слов: слова ставятся по горизонтали или вертикали без пересечений
 * с другими буквами. Возвращает null, если хотя бы одно слово не поместилось.
 */
export function buildGrid(words: readonly string[], size: number, rng: () => number = Math.random): Grid | null {
  const cells: string[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ''))
  const placements: Placement[] = []

  for (const raw of words) {
    const letters = Array.from(raw.toUpperCase())
    if (letters.length > size) return null
    let placed = false
    for (let attempt = 0; attempt < 80 && !placed; attempt++) {
      const vertical = rng() < 0.5
      const row = Math.floor(rng() * (vertical ? size - letters.length + 1 : size))
      const col = Math.floor(rng() * (vertical ? size : size - letters.length + 1))
      const line: Cell[] = []
      let free = true
      for (let i = 0; i < letters.length; i++) {
        const r = vertical ? row + i : row
        const c = vertical ? col : col + i
        const cur = cells[r]?.[c] ?? ''
        if (cur !== '' && cur !== letters[i]) {
          free = false
          break
        }
        line.push({ r, c })
      }
      if (!free) continue
      line.forEach((cell, i) => {
        cells[cell.r][cell.c] = letters[i] ?? ''
      })
      placements.push({ word: raw.toUpperCase(), cells: line })
      placed = true
    }
    if (!placed) return null
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (cells[r][c] === '') cells[r][c] = GRID_FILLER[Math.floor(rng() * GRID_FILLER.length)] ?? 'а'
    }
  }
  return { size, cells, placements }
}

/** Клетки прямой линии между двумя клетками; null — если они не на одной строке или столбце. */
export function lineCells(a: Cell, b: Cell): Cell[] | null {
  if (a.r === b.r) {
    const from = Math.min(a.c, b.c)
    const to = Math.max(a.c, b.c)
    return Array.from({ length: to - from + 1 }, (_, i) => ({ r: a.r, c: from + i }))
  }
  if (a.c === b.c) {
    const from = Math.min(a.r, b.r)
    const to = Math.max(a.r, b.r)
    return Array.from({ length: to - from + 1 }, (_, i) => ({ r: from + i, c: a.c }))
  }
  return null
}

/** Слово, записанное в клетках, или null. */
export function placementAt(grid: Grid, line: readonly Cell[], found: ReadonlySet<string>): Placement | null {
  const text = line.map((cell) => grid.cells[cell.r]?.[cell.c] ?? '').join('')
  const reversed = Array.from(text).reverse().join('')
  return grid.placements.find((p) => !found.has(p.word) && (p.word === text || p.word === reversed)) ?? null
}

export type SortMode = 'harmony' | 'level' | 'topic'

export interface SortBucket {
  /** Ключ подписи: 'hard', 'soft', 'low', 'high' или id темы. */
  key: string
  catId?: string
}

export interface SortItem {
  word: Word
  bucket: number
}

export interface SortRound {
  buckets: SortBucket[]
  items: SortItem[]
}

/**
 * Раунд сортировки. «Гармония» делит слова по последней гласной, «Уровень» — на A1–A2 и B1–C1,
 * «Тема» — на 2–3 случайные темы. Возвращает null, если слов для раунда не хватает.
 */
export function sortRound(
  mode: SortMode,
  words: readonly Word[],
  categories: readonly Category[],
  size = 12,
  rng: () => number = Math.random,
): SortRound | null {
  // Одно и то же казахское слово (омоним из разных тем) не должно попасть в раунд дважды:
  // иначе оно окажется в двух корзинах или встретится дважды в одной.
  const used = new Set<string>()
  const take = (w: Word): boolean => {
    const key = w.kk.trim().toLowerCase()
    if (used.has(key)) return false
    used.add(key)
    return true
  }

  if (mode === 'harmony') {
    const items: SortItem[] = []
    for (const w of shuffle(words, rng)) {
      if (items.length >= size) break
      const h = harmonyOf(w.kk)
      if (h && take(w)) items.push({ word: w, bucket: h === 'hard' ? 0 : 1 })
    }
    return items.length > 0 ? { buckets: [{ key: 'hard' }, { key: 'soft' }], items } : null
  }

  if (mode === 'level') {
    const level = new Map(categories.map((c) => [c.id, c.level] as const))
    const items: SortItem[] = []
    for (const w of shuffle(words, rng)) {
      if (items.length >= size) break
      if (!level.has(w.catId) || !take(w)) continue
      items.push({ word: w, bucket: level.get(w.catId) === 'a1' || level.get(w.catId) === 'a2' ? 0 : 1 })
    }
    return items.length > 0 ? { buckets: [{ key: 'low' }, { key: 'high' }], items } : null
  }

  const byCat = new Map<string, Word[]>()
  for (const w of words) {
    const list = byCat.get(w.catId)
    if (list) list.push(w)
    else byCat.set(w.catId, [w])
  }
  const cats = shuffle(Array.from(byCat.keys()), rng).slice(0, 3)
  if (cats.length < 2) return null
  const per = Math.max(1, Math.floor(size / cats.length))
  const items: SortItem[] = []
  cats.forEach((catId, bucket) => {
    let added = 0
    for (const w of shuffle(byCat.get(catId) ?? [], rng)) {
      if (added >= per) break
      if (!take(w)) continue
      items.push({ word: w, bucket })
      added += 1
    }
  })
  return { buckets: cats.map((catId) => ({ key: catId, catId })), items: shuffle(items, rng) }
}
