// Чистая логика порционной выдачи словаря: порция, потолок автоподгрузки и кнопка «Показать ещё».
// Состояние не привязано к DOM и проверяется тестами.

/** Порция слов, которая добавляется за раз. */
export const PAGE = 60

/** Потолок автоподгрузки: сколько карточек максимум добавляет один заход без нажатия кнопки. */
export const AUTO_LIMIT = 300

export interface PagerState {
  /** Ключ фильтра: при его смене счётчик сбрасывается на первую порцию. */
  key: string
  /** Сколько карточек показываем сейчас. */
  shown: number
  /** Докуда автоподгрузка может дорасти в текущем заходе. */
  autoMax: number
}

/** Начальное состояние для фильтра: первая порция и потолок автоподгрузки. */
export function initialPager(key: string): PagerState {
  return { key, shown: PAGE, autoMax: AUTO_LIMIT }
}

/** Можно ли автоматически подгрузить следующую порцию, не упёршись в потолок и в конец выборки. */
export function canAutoLoad(pager: PagerState, total: number): boolean {
  return pager.shown < Math.min(total, pager.autoMax)
}

/** Шаг автоподгрузки: одна порция, но не дальше потолка текущего захода и конца выборки. */
export function autoMore(pager: PagerState, total: number): PagerState {
  const limit = Math.min(total, pager.autoMax)
  if (pager.shown >= limit) return pager
  return { ...pager, shown: Math.min(limit, pager.shown + PAGE) }
}

/** Нажатие «Показать ещё»: следующая порция и новый запас автоподгрузки в пределах потолка. */
export function manualMore(pager: PagerState, total: number): PagerState {
  const shown = Math.min(total, pager.shown + PAGE)
  return { ...pager, shown, autoMax: Math.min(total, shown + AUTO_LIMIT) }
}

/** Сколько карточек реально видно с учётом размера выборки. */
export function shownCount(pager: PagerState, total: number): number {
  return Math.min(total, pager.shown)
}

/**
 * Состояние пейджера для текущего фильтра: при смене ключа — начальное, без лишнего кадра.
 * Возвращённое состояние нужно сохранять вместо прежнего: иначе при возврате к старому
 * ключу всплывёт старое состояние с прежними shown и autoMax.
 */
export function pagerFor(state: PagerState, key: string): PagerState {
  return state.key === key ? state : initialPager(key)
}
