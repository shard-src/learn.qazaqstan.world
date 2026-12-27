import { describe, expect, it } from 'vitest'
import { isTypeaheadChar, typeaheadIndex } from './menu-typeahead'

describe('isTypeaheadChar', () => {
  it('буквы кириллицы и латиницы, цифры — печатные символы', () => {
    expect(isTypeaheadChar('g')).toBe(true)
    expect(isTypeaheadChar('G')).toBe(true)
    expect(isTypeaheadChar('и')).toBe(true)
    expect(isTypeaheadChar('И')).toBe(true)
    expect(isTypeaheadChar('ә')).toBe(true)
    expect(isTypeaheadChar('7')).toBe(true)
  })

  it('пробел, пунктуация и служебные клавиши не считаются', () => {
    expect(isTypeaheadChar(' ')).toBe(false)
    expect(isTypeaheadChar('-')).toBe(false)
    expect(isTypeaheadChar('ArrowDown')).toBe(false)
    expect(isTypeaheadChar('Shift')).toBe(false)
    expect(isTypeaheadChar('Enter')).toBe(false)
    expect(isTypeaheadChar('')).toBe(false)
  })
})

describe('typeaheadIndex: меню «Ещё» (английские названия)', () => {
  const labels = ['Games', 'Grammar', 'Cheat sheets', 'Achievements', 'Settings']

  it('новый символ находит пункт без учёта регистра', () => {
    expect(typeaheadIndex(labels, 4, 'g', false)).toBe(0)
    expect(typeaheadIndex(labels, 4, 'G', false)).toBe(0)
    expect(typeaheadIndex(labels, 0, 'c', false)).toBe(2)
    expect(typeaheadIndex(labels, 0, 's', false)).toBe(4)
  })

  it('если фокус уже на подходящем пункте, новый символ оставляет его на месте', () => {
    expect(typeaheadIndex(labels, 0, 'g', false)).toBe(0)
    expect(typeaheadIndex(labels, 1, 'G', false)).toBe(1)
  })

  it('повторное нажатие того же символа переходит к следующему совпадению по кругу', () => {
    expect(typeaheadIndex(labels, 0, 'g', true)).toBe(1)
    expect(typeaheadIndex(labels, 1, 'g', true)).toBe(0)
  })

  it('если совпадение одно, повторное нажатие возвращает фокус на него же', () => {
    expect(typeaheadIndex(labels, 4, 's', true)).toBe(4)
    expect(typeaheadIndex(labels, 2, 'c', true)).toBe(2)
  })

  it('поиск зацикливается от конца к началу', () => {
    expect(typeaheadIndex(labels, 4, 'a', false)).toBe(3)
    expect(typeaheadIndex(labels, 3, 'g', false)).toBe(0)
  })

  it('если совпадений нет, возвращает -1', () => {
    expect(typeaheadIndex(labels, 0, 'z', false)).toBe(-1)
    expect(typeaheadIndex(labels, 0, 'z', true)).toBe(-1)
  })

  it('если фокус не на пункте (current = -1), поиск идёт с первого', () => {
    expect(typeaheadIndex(labels, -1, 'g', false)).toBe(0)
    expect(typeaheadIndex(labels, -1, 's', false)).toBe(4)
    expect(typeaheadIndex(labels, -1, 'z', false)).toBe(-1)
  })
})

describe('typeaheadIndex: кириллица и цифры', () => {
  const labels = ['Уровни', 'Игры', 'Грамматика', 'Шпаргалки', 'Достижения', 'Настройки']

  it('ищет по кириллице без учёта регистра', () => {
    expect(typeaheadIndex(labels, 5, 'и', false)).toBe(1)
    expect(typeaheadIndex(labels, 5, 'И', false)).toBe(1)
    expect(typeaheadIndex(labels, 0, 'Г', false)).toBe(2)
    expect(typeaheadIndex(labels, 2, 'н', false)).toBe(5)
  })

  it('повторное нажатие той же кириллической буквы идёт к следующему совпадению', () => {
    const two = ['Игры', 'История', 'Словарь']
    expect(typeaheadIndex(two, 0, 'и', false)).toBe(0)
    expect(typeaheadIndex(two, 0, 'и', true)).toBe(1)
    expect(typeaheadIndex(two, 1, 'и', true)).toBe(0)
  })

  it('цифра находит пункт, начинающийся с цифры', () => {
    expect(typeaheadIndex(['1 уровень', '2 уровень'], 1, '2', false)).toBe(1)
    expect(typeaheadIndex(['1 уровень', '2 уровень'], 0, '2', false)).toBe(1)
  })

  it('пустой список и пустой символ — нет совпадения', () => {
    expect(typeaheadIndex([], 0, 'g', false)).toBe(-1)
    expect(typeaheadIndex(['Games'], 0, '', false)).toBe(-1)
  })
})
