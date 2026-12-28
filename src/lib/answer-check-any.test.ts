// Проверка ответа по списку эталонов: основной ответ и его синонимы (тренажёр шпаргалок).

import { describe, expect, it } from 'vitest'
import { checkAnswer, checkAnswerAny } from './answer-check'

describe('checkAnswerAny', () => {
  it('принимает любой из эталонов и сообщает, какой подошёл', () => {
    const alt = checkAnswerAny(['қажет', 'керек'], 'керек')
    expect(alt.ok).toBe(true)
    expect(alt.matched).toBe('керек')
    const main = checkAnswerAny(['қажет', 'керек'], 'Қажет')
    expect(main.ok).toBe(true)
    expect(main.matched).toBe('қажет')
  })

  it('без синонимов результат совпадает с checkAnswer', () => {
    expect(checkAnswerAny(['кітап'], 'кітап')).toEqual({ ...checkAnswer('кітап', 'кітап'), matched: 'кітап' })
    expect(checkAnswerAny(['кітап'], 'кітаб')).toEqual({ ...checkAnswer('кітап', 'кітаб'), matched: 'кітап' })
  })

  it('из неверных ответов берётся самый близкий эталон', () => {
    const close = checkAnswerAny(['қажет', 'керек'], 'кере')
    expect(close.ok).toBe(false)
    expect(close.close).toBe(true)
    expect(close.matched).toBe('керек')
    const far = checkAnswerAny(['қажет', 'керек'], 'мүмкін')
    expect(far.ok).toBe(false)
    expect(far.matched).toBe('қажет')
  })

  it('пустые эталоны отбрасываются, пустой список не даёт верного ответа', () => {
    expect(checkAnswerAny(['', 'кітап'], 'кітап').matched).toBe('кітап')
    expect(checkAnswerAny([], 'кітап').ok).toBe(false)
    expect(checkAnswerAny(['', ' '], '').ok).toBe(false)
  })
})