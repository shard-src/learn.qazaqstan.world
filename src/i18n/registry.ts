import type { Lang } from '@/lib/types'

/**
 * Единый реестр строк интерфейса: ключ → { ru, en }.
 * Базовые словари наполняют его в index.ts, маршрутные — при вычислении своего модуля
 * (строки их страниц импортируют словари статически и регистрируют ключи до первого рендера).
 */
export const messages: Record<string, Record<Lang, string>> = {}

/** Добавляет словарь в общий реестр. Побочный эффект вызова не даёт сборщику вырезать регистрацию. */
export function registerMessages(dict: Record<string, Record<Lang, string>>): void {
  Object.assign(messages, dict)
}
