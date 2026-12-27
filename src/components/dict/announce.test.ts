import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANNOUNCE_DELAY, createDebouncer } from './announce'

describe('отложенное объявление счётчика словаря', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('серия изменений подряд озвучивается один раз итоговым текстом', () => {
    const spoken: string[] = []
    const debouncer = createDebouncer((text) => spoken.push(text))
    // Автоподгрузка добавляет порции 120 → 180 → 240 → 300 быстрее паузы тишины.
    debouncer.schedule('Показано 120 из 2700')
    vi.advanceTimersByTime(150)
    debouncer.schedule('Показано 180 из 2700')
    vi.advanceTimersByTime(150)
    debouncer.schedule('Показано 240 из 2700')
    vi.advanceTimersByTime(150)
    debouncer.schedule('Показано 300 из 2700')
    expect(spoken).toEqual([])
    vi.advanceTimersByTime(ANNOUNCE_DELAY - 1)
    expect(spoken).toEqual([])
    vi.advanceTimersByTime(1)
    expect(spoken).toEqual(['Показано 300 из 2700'])
  })

  it('после паузы следующее изменение озвучивается отдельно', () => {
    const spoken: string[] = []
    const debouncer = createDebouncer((text) => spoken.push(text))
    debouncer.schedule('Показано 300 из 2700')
    vi.advanceTimersByTime(ANNOUNCE_DELAY)
    debouncer.schedule('Показано 360 из 2700')
    vi.advanceTimersByTime(ANNOUNCE_DELAY)
    expect(spoken).toEqual(['Показано 300 из 2700', 'Показано 360 из 2700'])
  })

  it('cancel отменяет отложенное объявление и не мешает следующему', () => {
    const spoken: string[] = []
    const debouncer = createDebouncer((text) => spoken.push(text))
    debouncer.schedule('Показано 120 из 2700')
    vi.advanceTimersByTime(200)
    debouncer.cancel()
    vi.advanceTimersByTime(ANNOUNCE_DELAY * 2)
    expect(spoken).toEqual([])
    debouncer.schedule('Ничего не найдено')
    vi.advanceTimersByTime(ANNOUNCE_DELAY)
    expect(spoken).toEqual(['Ничего не найдено'])
  })

  it('пауза по умолчанию — 600 мс', () => {
    expect(ANNOUNCE_DELAY).toBe(600)
  })
})
