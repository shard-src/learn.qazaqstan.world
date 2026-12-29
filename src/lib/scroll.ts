// Безопасная мгновенная прокрутка. Значение 'instant' в ScrollBehavior добавлено только в Safari 15.4:
// в Safari 15.0–15.3 WebIDL-конвертация enum бросает TypeError ещё до прокрутки. В современных браузерах
// вызов идёт с мгновенным значением behavior (instant) — при scroll-behavior: smooth на html это не анимация, — а при
// исключении срабатывает запасной вызов без опций: в старых Safari (15.0–15.3) CSS scroll-behavior ещё не поддержан,
// поэтому он тоже мгновенный.

/** Мгновенно прокручивает окно к заданной позиции по вертикали. */
export function scrollToY(top: number): void {
  try {
    window.scrollTo({ top, behavior: 'instant' })
  } catch {
    window.scrollTo(0, top)
  }
}

/** Мгновенно прокручивает окно к началу страницы. */
export function scrollToTop(): void {
  scrollToY(0)
}

/** Мгновенно прокручивает элемент в центр окна; запасной путь — выравнивание по верху без опций. */
export function scrollIntoViewInstant(target: {
  scrollIntoView: (arg?: boolean | ScrollIntoViewOptions) => void
}): void {
  try {
    target.scrollIntoView({ block: 'center', behavior: 'instant' })
  } catch {
    target.scrollIntoView(true)
  }
}
