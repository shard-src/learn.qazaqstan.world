/** Обработчики прогрева ленивого чанка по намерению: наведение, фокус и касание. */
export interface IntentWarmHandlers {
  onPointerEnter?: () => void
  onFocus?: () => void
  onTouchStart?: () => void
}

/**
 * Обработчики прогрева для триггера, который откроет тяжёлый слой: чанк греется только
 * когда слой действительно понадобится (условие выполнено). Создание объекта чанк не
 * грузит, а без намерения пользователя warm не вызывается.
 */
export function intentWarm(enabled: boolean, warm: () => void): IntentWarmHandlers {
  if (!enabled) return {}
  return { onPointerEnter: warm, onFocus: warm, onTouchStart: warm }
}
