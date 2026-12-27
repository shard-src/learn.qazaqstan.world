// Стоимость ответа в опыте. В store.ts XP_OK и XP_BAD не экспортируются, поэтому значения
// заданы здесь; тест xp.test.ts сверяет их с фактическим начислением store.gradeWord/gradeNoWord.
export const XP_OK = 10
export const XP_BAD = 2

/** Опыт занятия: ответы по стоимости store.ts плюс бонус за первое прохождение урока. */
export function sessionXp(ok: number, bad: number, bonus = 0): number {
  return ok * XP_OK + bad * XP_BAD + bonus
}
