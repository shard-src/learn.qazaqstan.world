import { describe, expect, it } from 'vitest'
import { blankState, gradeNoWord, gradeWord } from './store'
import { XP_BAD, XP_OK, sessionXp } from './xp'

describe('опыт занятия', () => {
  it('XP_OK и XP_BAD совпадают с начислением store.ts за верный и неверный ответ', () => {
    const base = blankState()
    expect(gradeWord(base, 'greetings:сәлем', true).xp - base.xp).toBe(XP_OK)
    expect(gradeWord(base, 'greetings:сәлем', false).xp - base.xp).toBe(XP_BAD)
    expect(gradeNoWord(base, true).xp - base.xp).toBe(XP_OK)
    expect(gradeNoWord(base, false).xp - base.xp).toBe(XP_BAD)
  })

  it('итог занятия — ответы по стоимости store.ts плюс бонус урока', () => {
    expect(sessionXp(0, 0)).toBe(0)
    expect(sessionXp(3, 0)).toBe(3 * XP_OK)
    expect(sessionXp(0, 4)).toBe(4 * XP_BAD)
    expect(sessionXp(5, 2, 50)).toBe(5 * XP_OK + 2 * XP_BAD + 50)
  })
})
