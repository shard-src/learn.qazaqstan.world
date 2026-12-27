import { describe, expect, it } from 'vitest'
import { KAZAKH_LETTERS, insertAtCaret } from './KazakhKeyboard'

describe('панель казахских букв', () => {
  it('содержит нужные буквы в порядке панели', () => {
    expect([...KAZAKH_LETTERS]).toEqual(['ә', 'і', 'ң', 'ғ', 'ү', 'ұ', 'қ', 'ө', 'һ'])
  })
})

describe('вставка символа в позицию курсора', () => {
  it('вставляет букву в середину строки и ставит курсор после неё', () => {
    expect(insertAtCaret('слем', 1, 1, 'ә')).toEqual({ value: 'сәлем', caret: 2 })
  })

  it('дописывает букву в конец', () => {
    expect(insertAtCaret('сәле', 4, 4, 'м')).toEqual({ value: 'сәлем', caret: 5 })
  })

  it('заменяет выделенный фрагмент', () => {
    expect(insertAtCaret('салем', 1, 2, 'ә')).toEqual({ value: 'сәлем', caret: 2 })
  })

  it('вставляет в пустое поле', () => {
    expect(insertAtCaret('', 0, 0, 'ң')).toEqual({ value: 'ң', caret: 1 })
  })

  it('обрезает позиции курсора по длине строки', () => {
    expect(insertAtCaret('әке', 99, 120, 'м')).toEqual({ value: 'әкем', caret: 4 })
    expect(insertAtCaret('әке', -5, -1, 'б')).toEqual({ value: 'бәке', caret: 1 })
    expect(insertAtCaret('әке', 3, 1, 'м')).toEqual({ value: 'әкем', caret: 4 })
  })
})
