// Чистая логика порционной выдачи словаря: порция, страница и кнопка «Показать ещё».
// Состояние не привязано к DOM и проверяется тестами.

/** Порция слов, которая добавляется за раз (первая порция при открытии и шаг кнопки). */
export const PAGE = 12

/** Потолок карточек в DOM за раз: больше одной страницы слов в разметке не держим. */
export const PAGE_MAX = 60

export interface PagerState {
  /** Ключ фильтра: при его смене счётчик сбрасывается на первую порцию. */
  key: string
  /** Начало текущей страницы в выборке (кратно PAGE_MAX). */
  offset: number
  /** Сколько карточек показываем на текущей странице. */
  shown: number
}

/** Начальное состояние для фильтра: первая страница, первая порция. */
export function initialPager(key: string): PagerState {
  return { key, offset: 0, shown: PAGE }
}

/** Сколько карточек реально видно на текущей странице с учётом размера выборки. */
export function shownCount(pager: PagerState, total: number): number {
  return Math.min(pager.shown, Math.max(0, total - pager.offset))
}

/** Есть ли ещё слова после текущей порции. */
export function hasMore(pager: PagerState, total: number): boolean {
  return pager.offset + shownCount(pager, total) < total
}

/**
 * Нажатие «Показать ещё»: внутри страницы добавляется следующая порция до PAGE_MAX карточек;
 * когда страница заполнена и слова ещё остались — открывается следующая страница.
 * В DOM одновременно не больше PAGE_MAX карточек.
 */
export function more(pager: PagerState, total: number): PagerState {
  const shown = shownCount(pager, total)
  const pageEnd = Math.min(pager.offset + PAGE_MAX, total)
  if (pager.offset + shown < pageEnd) {
    return { ...pager, shown: Math.min(pageEnd - pager.offset, shown + PAGE) }
  }
  if (pageEnd >= total) return pager
  return { ...pager, offset: pageEnd, shown: Math.min(PAGE_MAX, total - pageEnd) }
}

/**
 * Состояние пейджера для текущего фильтра: при смене ключа — начальное, без лишнего кадра.
 * Возвращённое состояние нужно сохранять вместо прежнего: иначе при возврате к старому
 * ключу всплывёт старое состояние с прежними offset и shown.
 */
export function pagerFor(state: PagerState, key: string): PagerState {
  return state.key === key ? state : initialPager(key)
}
