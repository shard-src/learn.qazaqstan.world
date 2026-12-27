/**
 * Typeahead меню «Ещё»: выбор пункта по первой букве или цифре названия.
 * Чистые функции без DOM — покрыты menu-typeahead.test.ts.
 */

/** Печатный символ для поиска: одна буква (кириллица, латиница и др.) или цифра. */
export function isTypeaheadChar(key: string): boolean {
  return key.length === 1 && /[\p{L}\p{N}]/u.test(key)
}

/**
 * Индекс следующего пункта, название которого начинается с char (без учёта регистра,
 * кириллица и латиница), с обходом по кругу.
 * - Новый символ ищется с текущего пункта включительно: если фокус уже на подходящем
 *   пункте, он остаётся на месте.
 * - Повторное нажатие того же символа ищет со следующего пункта — переход к следующему
 *   совпадению (или возврат к текущему, если совпадение одно).
 * - Если совпадений нет, возвращает -1: фокус не меняется.
 */
export function typeaheadIndex(
  labels: readonly string[],
  current: number,
  char: string,
  repeat: boolean,
): number {
  const count = labels.length
  const needle = char.toLowerCase()
  if (count === 0 || needle.length === 0) return -1
  const start = current < 0 ? 0 : repeat ? current + 1 : current
  for (let offset = 0; offset < count; offset++) {
    const index = (((start + offset) % count) + count) % count
    if (labels[index].toLowerCase().startsWith(needle)) return index
  }
  return -1
}
