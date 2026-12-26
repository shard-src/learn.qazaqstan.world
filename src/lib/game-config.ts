// Сколько раундов можно выбрать в каждой игре. Модуль без зависимостей: его читают
// и список игр, и хранилище прогресса.

import type { GameId } from './games'

export interface GameRounds {
  /** Варианты числа раундов в одной партии. */
  rounds: readonly number[]
  /** Значение по умолчанию. */
  defaultRounds: number
  /** Ключ строки с единицей раундов: пары, секунды или слова. */
  roundUnit: string
}

export const GAME_ROUNDS: Record<GameId, GameRounds> = {
  pairs: { rounds: [4, 6, 8, 10], defaultRounds: 6, roundUnit: 'games.unit.pairs' },
  speed: { rounds: [30, 60, 90, 120], defaultRounds: 60, roundUnit: 'games.unit.seconds' },
  assemble: { rounds: [5, 8, 12, 16], defaultRounds: 8, roundUnit: 'games.unit.words' },
  endings: { rounds: [5, 10, 15, 20], defaultRounds: 10, roundUnit: 'games.unit.words' },
  sort: { rounds: [6, 12, 18, 24], defaultRounds: 12, roundUnit: 'games.unit.words' },
  find: { rounds: [3, 4, 5, 6], defaultRounds: 5, roundUnit: 'games.unit.words' },
  reveal: { rounds: [4, 6, 10, 15], defaultRounds: 6, roundUnit: 'games.unit.words' },
}

/** Настройки раундов игры или undefined, если такой игры нет. */
export function roundsConfig(id: string): GameRounds | undefined {
  return Object.prototype.hasOwnProperty.call(GAME_ROUNDS, id) ? GAME_ROUNDS[id as GameId] : undefined
}

/** Число раундов для игры: сохранённый выбор или значение по умолчанию. */
export function resolveRounds(id: string, saved: number | undefined): number {
  const config = roundsConfig(id)
  if (!config) return 0
  return saved !== undefined && config.rounds.includes(saved) ? saved : config.defaultRounds
}
