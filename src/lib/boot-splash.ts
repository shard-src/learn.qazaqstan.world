/** Ссылки на таблицы стилей приложения: stylesheet или preload as="style" (плагин asyncCss). */
function stylesheetLinks(): HTMLLinkElement[] {
  return Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[href][rel~="stylesheet"], link[href][rel="preload"][as="style"]'),
  )
}

/** Таблица стилей применена: preload переключил rel на stylesheet (onload) и лист загружен. */
function isApplied(link: HTMLLinkElement): boolean {
  return link.rel.split(/\s+/).includes('stylesheet') && !!link.sheet
}

/** Загрузка CSS сорвалась: плагин asyncCss ставит data-error по onerror у ссылки. */
function hasFailed(links: HTMLLinkElement[]): boolean {
  return links.some((link) => link.hasAttribute('data-error'))
}

/** Переводит заставку в состояние ошибки (ru/en по языку на <html>), не снимая её. */
function showSplashError(splash: HTMLElement): void {
  const en = (document.documentElement.getAttribute('lang') || 'ru') === 'en'
  const title = splash.querySelector('.bs-error-title')
  const text = splash.querySelector('.bs-error-text')
  const link = splash.querySelector('.bs-error-link')
  if (title) title.textContent = en ? "The app couldn't load" : 'Не удалось загрузить приложение'
  if (text) {
    text.textContent = en
      ? 'Check your internet connection and try again.'
      : 'Проверьте подключение к интернету и попробуйте ещё раз.'
  }
  if (link) link.textContent = en ? 'Reload page' : 'Обновить страницу'
  splash.setAttribute('data-state', 'error')
}

/**
 * Ждёт фактического применения CSS (без таймаута, пока JS жив): опрос по кадрам, потому что
 * надёжного события о применении таблицы стилей нет (load у preload приходит раньше).
 * Пока стили не применены, заставка не снимается — приложение без стилей не показывается.
 * Если загрузка CSS сорвалась (data-error), заставка остаётся и показывает сообщение
 * с перезагрузкой.
 */
function waitForStyles(splash: HTMLElement, links: HTMLLinkElement[]): void {
  const tick = () => {
    if (hasFailed(links)) {
      showSplashError(splash)
      return
    }
    if (links.every(isApplied)) {
      // Кадр после применения таблицы стилей: приложение уже отрисовано со стилями.
      window.requestAnimationFrame(() => splash.remove())
      return
    }
    window.requestAnimationFrame(tick)
  }
  tick()
}

/**
 * Снимает статичную заставку из index.html, когда React отрисовал приложение.
 * CSS-бандл подключается неблокирующе (preload as="style"), поэтому при JS из кэша и ещё
 * грузящемся CSS заставка держится до фактического применения стилей (без таймаута),
 * а при ошибке CSS остаётся с сообщением об ошибке и кнопкой перезагрузки.
 */
export function removeBootSplash(): void {
  const splash = document.getElementById('boot-splash')
  if (!splash) return
  const links = stylesheetLinks()
  if (links.length === 0) {
    splash.remove()
    return
  }
  if (hasFailed(links)) {
    showSplashError(splash)
    return
  }
  if (links.every(isApplied)) {
    splash.remove()
    return
  }
  waitForStyles(splash, links)
}
