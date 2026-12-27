import { describe, expect, it } from 'vitest'
import { hasMore, initialPager, more, PAGE, PAGE_MAX, pagerFor, shownCount } from './paging'

describe('постраничная выдача словаря', () => {
  it('константы: порция 12, максимум карточек в DOM 60', () => {
    expect(PAGE).toBe(12)
    expect(PAGE_MAX).toBe(60)
  })

  it('начинает с первой порции 12 карточек и добавляет по 12 до 60', () => {
    const total = 2700
    let pager = initialPager('all')
    expect(shownCount(pager, total)).toBe(12)
    expect(hasMore(pager, total)).toBe(true)
    const steps: number[] = []
    for (let i = 0; i < 4; i++) {
      pager = more(pager, total)
      steps.push(shownCount(pager, total))
    }
    expect(steps).toEqual([24, 36, 48, 60])
    expect(pager.offset).toBe(0)
    expect(hasMore(pager, total)).toBe(true)
  })

  it('на заполненной странице следующее нажатие открывает следующую страницу, не превышая 60 карточек', () => {
    const total = 2700
    let pager = initialPager('all')
    for (let i = 0; i < 4; i++) pager = more(pager, total)
    expect(shownCount(pager, total)).toBe(60)
    pager = more(pager, total)
    expect(pager.offset).toBe(60)
    expect(shownCount(pager, total)).toBe(60)
    pager = more(pager, total)
    expect(pager.offset).toBe(120)
    expect(shownCount(pager, total)).toBe(60)
  })

  it('обходит всю выборку без пропусков и не держит в DOM больше 60 карточек', () => {
    const total = 2700
    let pager = initialPager('all')
    let covered = 0
    for (let clicks = 0; clicks < 500; clicks++) {
      const count = shownCount(pager, total)
      expect(count).toBeGreaterThan(0)
      expect(count).toBeLessThanOrEqual(PAGE_MAX)
      // Новая страница начинается ровно там, где закончилась предыдущая: пропусков и повторов нет.
      if (pager.offset > 0) expect(pager.offset).toBe(covered)
      const end = pager.offset + count
      expect(end).toBeGreaterThan(covered)
      covered = end
      if (!hasMore(pager, total)) {
        expect(more(pager, total)).toBe(pager)
        break
      }
      pager = more(pager, total)
    }
    expect(covered).toBe(total)
    expect(hasMore(pager, total)).toBe(false)
  })

  it('не выходит за конец небольшой выборки', () => {
    const short = initialPager('f')
    expect(shownCount(short, 5)).toBe(5)
    expect(hasMore(short, 5)).toBe(false)
    expect(more(short, 5)).toBe(short)

    let twenty = initialPager('f')
    twenty = more(twenty, 20)
    expect(shownCount(twenty, 20)).toBe(20)
    expect(hasMore(twenty, 20)).toBe(false)
    expect(more(twenty, 20)).toBe(twenty)

    // 100 слов: 12 → 24 → 36 → 48 → 60, затем страница 61–100 (40 карточек).
    let hundred = initialPager('f')
    for (let i = 0; i < 4; i++) hundred = more(hundred, 100)
    expect(shownCount(hundred, 100)).toBe(60)
    hundred = more(hundred, 100)
    expect(hundred.offset).toBe(60)
    expect(shownCount(hundred, 100)).toBe(40)
    expect(hasMore(hundred, 100)).toBe(false)
  })

  it('смена фильтра сбрасывает страницу и счётчик, включая возврат к прежнему ключу', () => {
    const total = 2700
    let held = initialPager('a|all|all|')
    for (let i = 0; i < 5; i++) held = more(held, total)
    expect(held.offset + shownCount(held, total)).toBe(120)
    held = pagerFor(held, 'b|all|all|')
    expect(held).toEqual(initialPager('b|all|all|'))
    held = pagerFor(held, 'a|all|all|')
    expect(held).toEqual(initialPager('a|all|all|'))
    expect(shownCount(held, total)).toBe(12)
  })
})
