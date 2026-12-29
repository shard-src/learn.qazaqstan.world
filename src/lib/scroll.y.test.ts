// Новый помощник scrollToY (W13-08): мгновенная прокрутка к центру карточки без
// смещения из-за scroll-padding-top у html; запасной путь для Safari 15.0–15.3.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollToY } from './scroll'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('scrollToY: мгновенная прокрутка к позиции', () => {
  it('штатный режим: ровно один вызов window.scrollTo с behavior: instant', () => {
    const scrollTo = vi.fn()
    vi.stubGlobal('window', { scrollTo })
    scrollToY(230)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith({ top: 230, behavior: 'instant' })
  })

  it('Safari 15.0–15.3 (TypeError на instant): ошибка не вылетает, прокрутка идёт запасным вызовом', () => {
    const calls: unknown[][] = []
    const scrollTo = vi.fn((...args: unknown[]) => {
      calls.push(args)
      const first = args[0]
      if (first && typeof first === 'object' && (first as { behavior?: string }).behavior === 'instant') {
        throw new TypeError("The provided value 'instant' is not a valid enum value of type ScrollBehavior.")
      }
    })
    vi.stubGlobal('window', { scrollTo })
    expect(() => scrollToY(230)).not.toThrow()
    expect(scrollTo).toHaveBeenCalledTimes(2)
    expect(calls[0]).toEqual([{ top: 230, behavior: 'instant' }])
    expect(calls[1]).toEqual([0, 230])
  })
})
