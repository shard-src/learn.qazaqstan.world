// Чистые функции игр: гармония, сборка слова, сетка для поиска и раунд сортировки.

import { GAME_ROUNDS } from './game-config'
import { isLevelId } from './levels'
import { DEFAULT_LEVEL, shuffle } from './tasks'
import type { Category, Course, GameState, LevelId, Word } from './types'

export { pickWords } from './tasks'

export type GameId = 'pairs' | 'speed' | 'assemble' | 'endings' | 'sort' | 'find' | 'reveal'

export interface GameMeta {
  id: GameId
  /** Нужны ли слова курса. */
  words: boolean
  /** Меньше — лучше (ходы, секунды). */
  lowerIsBetter: boolean
  /** Ключ строки с единицей счёта. */
  unit: string
  /** Ключ строки с единицей счёта в бесконечном режиме. */
  endlessUnit: string
  /** Варианты числа раундов в партии. */
  rounds: readonly number[]
  /** Число раундов по умолчанию. */
  defaultRounds: number
  /** Ключ строки с единицей раундов. */
  roundUnit: string
}

function meta(
  id: GameId,
  words: boolean,
  lowerIsBetter: boolean,
  unit: string,
  endlessUnit: string = unit,
): GameMeta {
  return { id, words, lowerIsBetter, unit, endlessUnit, ...GAME_ROUNDS[id] }
}

export const GAMES: readonly GameMeta[] = [
  // В бесконечном режиме «Пары» и «Найди слова» считают объём: пары и найденные слова.
  meta('pairs', true, true, 'games.unit.moves', 'games.unit.pairs'),
  meta('speed', true, false, 'games.unit.points'),
  meta('assemble', true, false, 'games.unit.words'),
  meta('endings', false, false, 'games.unit.words'),
  meta('sort', true, false, 'games.unit.words'),
  meta('find', true, true, 'games.unit.seconds', 'games.unit.words'),
  meta('reveal', true, false, 'games.unit.words'),
]

export function isGameId(value: unknown): value is GameId {
  return typeof value === 'string' && GAMES.some((g) => g.id === value)
}

export function gameMeta(id: GameId): GameMeta | undefined {
  return GAMES.find((g) => g.id === id)
}

/**
 * Рекорд игры для списка: максимум правильных за один заход, в единицах game.endlessUnit.
 * Рекорд партии и рекорд бесконечного режима — одно и то же число, поэтому берём максимум.
 * В «Парах» и «Найди слова» рекорд партии хранит ходы или секунды, а правильных в ней столько, сколько раундов.
 */
export function gameRecord(game: GameMeta, record: GameState | undefined): number | null {
  if (!record) return null
  let best = record.endless
  for (const [rounds, score] of Object.entries(record.best)) {
    const value = game.lowerIsBetter ? Number(rounds) : score
    if (Number.isFinite(value) && value > best) best = value
  }
  return best > 0 ? best : null
}

/** id тем уровня или всех тем курса. */
export function categoryIds(course: Course, level: LevelId | 'all'): string[] {
  return course.categories.filter((c) => level === 'all' || c.level === level).map((c) => c.id)
}

/**
 * Уровень слов для игры. «Сортировка» сравнивает уровни и всегда берёт все темы; явный уровень
 * или «all» в адресе (`/games/pairs/b1`, `/games/pairs/all`) применяется как есть у любого
 * пользователя; без адреса — выбранный уровень, а у новичка без выбора — DEFAULT_LEVEL (A1),
 * как в практике и уроках. Неизвестный сегмент адреса считается отсутствием уровня.
 */
export function gameScope(gameId: string, rawLevel: string, selected: LevelId | null): LevelId | 'all' {
  if (gameId === 'sort') return 'all'
  if (isLevelId(rawLevel)) return rawLevel
  if (rawLevel === 'all') return 'all'
  return selected ?? DEFAULT_LEVEL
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

/** Можно ли перемешать буквы слова так, чтобы порядок изменился: в слове хотя бы две разные буквы. */
export function canScramble(word: string): boolean {
  return new Set(Array.from(word.toLowerCase())).size > 1
}

/**
 * Подходит ли слово для сборки из букв: одно слово из 3–9 букв, которое можно перемешать.
 * Слово из одинаковых букв («ааа») в игре неразрешимо, поэтому в пул не попадает.
 */
export function isAssemblable(word: string): boolean {
  return WORD_RE.test(word) && word.length >= 3 && word.length <= 9 && canScramble(word)
}

/**
 * Буквы слова в случайном порядке, отличном от исходного, если это возможно.
 * Палиндром («аба») тоже перемешивается: после случайных попыток первая пара разных букв
 * меняется местами детерминированно («баа»). Слово из одинаковых букв перемешать нельзя —
 * возвращаются его буквы как есть; такие слова отсеивает isAssemblable.
 */
export function scramble(word: string, rng: () => number = Math.random): string[] {
  const letters = Array.from(word)
  if (letters.length < 2) return letters
  for (let i = 0; i < 8; i++) {
    const next = shuffle(letters, rng)
    if (next.join('') !== word) return next
  }
  const j = letters.findIndex((ch) => ch !== letters[0])
  if (j > 0) {
    const next = letters.slice()
    const first = next[0] as string
    next[0] = next[j] as string
    next[j] = first
    return next
  }
  return letters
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
