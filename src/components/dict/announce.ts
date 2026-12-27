// Слияние объявлений счётчика словаря: серия быстрых изменений (автоподгрузка, ввод в поиск)
// озвучивается один раз — итоговым значением после паузы тишины.

/** Пауза тишины перед объявлением счётчика скринридеру, мс. */
export const ANNOUNCE_DELAY = 600

export interface Debouncer {
  /** Запомнить новый текст и отложить озвучку: прежний таймер сбрасывается. */
  schedule(text: string): void
  /** Отменить отложенную озвучку (например, при размонтировании). */
  cancel(): void
}

/** Планировщик одного отложенного объявления: озвучивается только последний текст. */
export function createDebouncer(deliver: (text: string) => void, delay: number = ANNOUNCE_DELAY): Debouncer {
  let timer: ReturnType<typeof setTimeout> | null = null
  return {
    schedule(text: string) {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        deliver(text)
      }, delay)
    },
    cancel() {
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}
