import { describe, expect, it } from 'vitest'
import {
  AUTO_LIMIT,
  autoMore,
  canAutoLoad,
  initialPager,
  manualMore,
  PAGE,
  pagerFor,
  shownCount,
  type PagerState,
} from './paging'

/** Повторяет автоподгрузку, пока она разрешена. */
function autoAll(pager: PagerState, total: number): { pager: PagerState; steps: number[] } {
  let current = pager
  const steps: number[] = []
  for (let guard = 0; guard < 100 && canAutoLoad(current, total); guard++) {
    current = autoMore(current, total)
    steps.push(shownCount(current, total))
  }
  return { pager: current, steps }
}

describe('порции словаря и потолок автоподгрузки', () => {
  it('константы: порция 60, потолок 300 (пять порций)', () => {
    expect(PAGE).toBe(60)
    expect(AUTO_LIMIT).toBe(300)
  })

  it('начинает с первой порции и автоподгружает до 300, затем останавливается', () => {
    const total = 2700
    const start = initialPager('all')
    expect(shownCount(start, total)).toBe(60)
    expect(canAutoLoad(start, total)).toBe(true)
    const { pager, steps } = autoAll(start, total)
    expect(steps).toEqual([120, 180, 240, 300])
    expect(shownCount(pager, total)).toBe(300)
    expect(canAutoLoad(pager, total)).toBe(false)
    // На потолке автоподгрузка не двигает состояние.
    expect(autoMore(pager, total)).toBe(pager)
  })

  it('кнопка «Показать ещё» добавляет 60 и снова разрешает автоподгрузку до потолка', () => {
    const total = 2700
    const atCap = autoAll(initialPager('all'), total).pager
    const clicked = manualMore(atCap, total)
    expect(shownCount(clicked, total)).toBe(360)
    expect(canAutoLoad(clicked, total)).toBe(true)
    const next = autoAll(clicked, total)
    expect(next.steps).toEqual([420, 480, 540, 600, 660])
    expect(shownCount(next.pager, total)).toBe(660)
    expect(canAutoLoad(next.pager, total)).toBe(false)
  })

  it('не выходит за конец выборки', () => {
    const start = initialPager('f')
    // 150 слов: 60 → 120 → 150, дальше стоп.
    const small = autoAll(start, 150)
    expect(small.steps).toEqual([120, 150])
    expect(canAutoLoad(small.pager, 150)).toBe(false)
    // 50 слов: счётчик не превышает выборку, кнопка тоже.
    expect(shownCount(start, 50)).toBe(50)
    expect(canAutoLoad(start, 50)).toBe(false)
    const clicked = manualMore(start, 50)
    expect(shownCount(clicked, 50)).toBe(50)
    expect(canAutoLoad(clicked, 50)).toBe(false)
    // 100 слов: кнопка добирает ровно до конца.
    expect(shownCount(manualMore(start, 100), 100)).toBe(100)
  })

  it('смена фильтра сбрасывает счётчик на первую порцию', () => {
    const total = 2700
    const atCap = autoAll(initialPager('a|all|all|'), total).pager
    expect(shownCount(atCap, total)).toBe(300)
    const fresh = pagerFor(atCap, 'b|all|all|')
    expect(fresh).toEqual(initialPager('b|all|all|'))
    expect(shownCount(fresh, total)).toBe(60)
    expect(pagerFor(atCap, 'a|all|all|')).toBe(atCap)
  })
})
