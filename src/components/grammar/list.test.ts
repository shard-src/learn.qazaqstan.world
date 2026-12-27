import { describe, expect, it } from 'vitest'
import type { Category, GrammarRef } from '@/lib/types'
import { categoriesForGrammar, filterGrammar, neighboursOf } from './list'

const SECTIONS: GrammarRef[] = [
  {
    id: 'harmony',
    kk: 'Дыбыс үндестігі',
    title: { ru: 'Сингармонизм: как выбирать окончания', en: 'Vowel harmony: how to choose endings' },
    level: 'a1',
  },
  {
    id: 'intro',
    kk: 'Танысу: есімдіктер және «болу»',
    title: { ru: 'Знакомство: местоимения и «быть»', en: 'Introductions: pronouns and “to be”' },
    level: 'a1',
  },
  {
    id: 'locative',
    kk: 'Жатыс септігі',
    title: { ru: 'Местный падеж: где?', en: 'Locative case: where?' },
    level: 'a2',
  },
]

const CATS: Category[] = [
  {
    id: 'greetings',
    icon: 'hand',
    grammar: 'intro',
    kk: 'Танысу',
    name: { ru: 'Знакомство', en: 'Introductions' },
    level: 'a1',
  },
  { id: 'home', icon: 'house', grammar: 'locative', kk: 'Үй', name: { ru: 'Дом', en: 'Home' }, level: 'a2' },
  { id: 'family', icon: 'users', grammar: 'intro', kk: 'Отбасы', name: { ru: 'Семья', en: 'Family' }, level: 'a1' },
]

describe('фильтр разделов грамматики', () => {
  it('пустой запрос возвращает все разделы копией', () => {
    const copy = filterGrammar(SECTIONS, '', 'ru')
    expect(copy).toEqual(SECTIONS)
    expect(copy).not.toBe(SECTIONS)
    expect(filterGrammar(SECTIONS, '   ', 'ru')).toEqual(SECTIONS)
  })

  it('ищет по названию текущего языка без учёта регистра', () => {
    expect(filterGrammar(SECTIONS, 'ПАДЕЖ', 'ru').map((s) => s.id)).toEqual(['locative'])
    expect(filterGrammar(SECTIONS, 'vowel', 'en').map((s) => s.id)).toEqual(['harmony'])
    expect(filterGrammar(SECTIONS, 'vowel', 'ru').map((s) => s.id)).toEqual([])
  })

  it('ищет по казахскому заголовку', () => {
    expect(filterGrammar(SECTIONS, 'септігі', 'ru').map((s) => s.id)).toEqual(['locative'])
  })

  it('оставляет разделы выбранного уровня', () => {
    expect(filterGrammar(SECTIONS, '', 'ru', 'a1').map((s) => s.id)).toEqual(['harmony', 'intro'])
    expect(filterGrammar(SECTIONS, '', 'ru', 'a2').map((s) => s.id)).toEqual(['locative'])
    expect(filterGrammar(SECTIONS, 'септігі', 'ru', 'a1')).toEqual([])
  })
})

describe('связи раздела с темами курса', () => {
  it('возвращает все темы, которые опираются на раздел', () => {
    expect(categoriesForGrammar(CATS, 'intro').map((c) => c.id)).toEqual(['greetings', 'family'])
  })

  it('для отдельного раздела возвращает пустой список', () => {
    expect(categoriesForGrammar(CATS, 'harmony')).toEqual([])
  })
})

describe('соседние разделы', () => {
  it('возвращает предыдущий и следующий разделы с номерами', () => {
    expect(neighboursOf(SECTIONS, 'intro')).toEqual({
      prev: { section: SECTIONS[0], number: 1 },
      next: { section: SECTIONS[2], number: 3 },
    })
  })

  it('у первого и последнего раздела соседа нет', () => {
    expect(neighboursOf(SECTIONS, 'harmony').prev).toBeNull()
    expect(neighboursOf(SECTIONS, 'locative').next).toBeNull()
  })

  it('для неизвестного раздела соседей нет', () => {
    expect(neighboursOf(SECTIONS, 'missing')).toEqual({ prev: null, next: null })
  })
})
