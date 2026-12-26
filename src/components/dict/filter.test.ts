import { describe, expect, it } from 'vitest'
import { blankState } from '@/lib/store'
import type { AppState, LevelId, Word } from '@/lib/types'
import { buildDictPath, filterWords, isStatusFilter, parseDictRoute, type DictFilters } from './filter'

const CATS = ['greetings', 'family']
const LEVELS = new Map<string, LevelId>([
  ['greetings', 'a1'],
  ['family', 'a2'],
])

function word(catId: string, kk: string, ru: string, en: string, ex: string, exRu: string, exEn: string): Word {
  return { id: catId + ':' + kk, catId, kk, ex, ru: { w: ru, ex: exRu }, en: { w: en, ex: exEn } }
}

const WORDS: Word[] = [
  word('greetings', 'Сәлем', 'Привет', 'hi', 'Сәлем, досым!', 'Привет, друг!', 'Hi, friend!'),
  word('greetings', 'Рақмет', 'Спасибо', 'thanks', 'Көп рақмет!', 'Большое спасибо!', 'Many thanks!'),
  word('family', 'Әке', 'Отец', 'father', 'Әкем үйде.', 'Отец дома.', 'Father is at home.'),
  word('family', 'Ана', 'Мать', 'mother', 'Анам жұмыста.', 'Мать на работе.', 'Mother is at work.'),
]

/** Повторяет разбор пути роутером: делим по «/» и раскодируем сегменты. */
function segmentsOf(path: string): string[] {
  return path.split('/').filter(Boolean).map(decodeURIComponent)
}

describe('адрес словаря', () => {
  it('значения по умолчанию дают /dict', () => {
    expect(buildDictPath({ query: '', catId: 'all', status: 'all', level: 'all' })).toBe('/dict')
  })

  it('собирает и разбирает фильтры без потерь', () => {
    const cases: DictFilters[] = [
      { query: '', catId: 'greetings', status: 'all', level: 'all' },
      { query: '', catId: 'all', status: 'learning', level: 'all' },
      { query: '', catId: 'family', status: 'due', level: 'all' },
      { query: 'сәлем', catId: 'all', status: 'all', level: 'all' },
      { query: 'friend?/#', catId: 'greetings', status: 'learned', level: 'all' },
      { query: '', catId: 'all', status: 'all', level: 'a2' },
      { query: '', catId: 'family', status: 'all', level: 'a2' },
      { query: 'ана', catId: 'all', status: 'new', level: 'a2' },
    ]
    for (const f of cases) {
      expect(parseDictRoute(segmentsOf(buildDictPath(f)), CATS)).toEqual(f)
    }
  })

  it('опускает хвостовые значения по умолчанию', () => {
    expect(buildDictPath({ query: '', catId: 'greetings', status: 'all', level: 'all' })).toBe('/dict/greetings')
    expect(buildDictPath({ query: '', catId: 'all', status: 'learning', level: 'all' })).toBe('/dict/all/learning')
    expect(buildDictPath({ query: 'сәлем', catId: 'all', status: 'all', level: 'all' })).toBe(
      '/dict/all/all/' + encodeURIComponent('сәлем'),
    )
    expect(buildDictPath({ query: '', catId: 'all', status: 'all', level: 'b1' })).toBe('/dict/b1')
    expect(buildDictPath({ query: '', catId: 'all', status: 'learned', level: 'b1' })).toBe('/dict/b1/all/learned')
  })

  it('неизвестные тему и статус считает «всеми»', () => {
    expect(parseDictRoute(['dict', 'unknown', 'weird', 'хвост'], CATS)).toEqual({
      level: 'all',
      catId: 'all',
      status: 'all',
      query: 'хвост',
    })
    expect(parseDictRoute(['dict'], CATS)).toEqual({ level: 'all', catId: 'all', status: 'all', query: '' })
  })

  it('распознаёт только известные статусы', () => {
    expect(isStatusFilter('due')).toBe(true)
    expect(isStatusFilter('hard')).toBe(false)
  })
})

describe('фильтрация слов', () => {
  const NOW = 10_000
  const state: AppState = blankState({
    words: {
      'greetings:Сәлем': { l: 1, n: 2, c: 1, w: 1, due: NOW + 1000, t: 500 }, // изучаю
      'greetings:Рақмет': { l: 3, n: 4, c: 4, w: 0, due: NOW + 1000, t: 500 }, // выучено
      'family:Әке': { l: 3, n: 1, c: 1, w: 0, due: NOW - 1, t: 500 }, // к повторению
    },
  })

  const all: DictFilters = { query: '', catId: 'all', status: 'all', level: 'all' }

  it('без фильтров возвращает все слова в исходном порядке', () => {
    expect(filterWords(WORDS, all, state, 'ru', NOW).map((w) => w.kk)).toEqual(['Сәлем', 'Рақмет', 'Әке', 'Ана'])
  })

  it('фильтрует по теме', () => {
    const res = filterWords(WORDS, { ...all, catId: 'family' }, state, 'ru', NOW)
    expect(res.map((w) => w.kk)).toEqual(['Әке', 'Ана'])
  })

  it('фильтрует по уровню темы', () => {
    expect(filterWords(WORDS, { ...all, level: 'a2' }, state, 'ru', NOW, LEVELS).map((w) => w.kk)).toEqual(['Әке', 'Ана'])
    expect(filterWords(WORDS, { ...all, level: 'b2' }, state, 'ru', NOW, LEVELS)).toEqual([])
    // без карты уровней фильтр не применяется
    expect(filterWords(WORDS, { ...all, level: 'a2' }, state, 'ru', NOW)).toHaveLength(4)
  })

  it('фильтрует по статусу изучения', () => {
    const kk = (status: 'new' | 'learning' | 'learned' | 'due') =>
      filterWords(WORDS, { ...all, status }, state, 'ru', NOW).map((w) => w.kk)
    expect(kk('new')).toEqual(['Ана'])
    expect(kk('learning')).toEqual(['Сәлем'])
    expect(kk('learned')).toEqual(['Рақмет'])
    expect(kk('due')).toEqual(['Әке'])
  })

  it('ищет по казахскому слову, переводу и примеру на языке интерфейса', () => {
    expect(filterWords(WORDS, { ...all, query: 'әке' }, state, 'ru', NOW).map((w) => w.kk)).toEqual(['Әке'])
    expect(filterWords(WORDS, { ...all, query: 'mother' }, state, 'en', NOW).map((w) => w.kk)).toEqual(['Ана'])
    expect(filterWords(WORDS, { ...all, query: 'спасибо' }, state, 'ru', NOW).map((w) => w.kk)).toEqual(['Рақмет'])
    expect(filterWords(WORDS, { ...all, query: 'friend' }, state, 'en', NOW).map((w) => w.kk)).toEqual(['Сәлем'])
    expect(filterWords(WORDS, { ...all, query: 'жұмыста' }, state, 'ru', NOW).map((w) => w.kk)).toEqual(['Ана'])
  })

  it('сочетает тему, поиск и статус', () => {
    const res = filterWords(WORDS, { query: 'а', catId: 'greetings', status: 'learned', level: 'all' }, state, 'ru', NOW)
    expect(res.map((w) => w.kk)).toEqual(['Рақмет'])
  })
})
