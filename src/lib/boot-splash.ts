/** Сколько ждём применения неблокирующего CSS, прежде чем снять заставку без него. */
const STYLE_WAIT_MS = 1500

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

/**
 * Ждёт применения таблицы стилей, опрашивая её на каждом кадре (не дольше timeoutMs):
 * событие load у preload приходит раньше, чем браузер применит лист, а отдельного события
 * о применении нет. Возвращает управление в кадре, следующем за применением (или таймаутом).
 */
function waitForStyles(links: HTMLLinkElement[], timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now()
    const tick = () => {
      if (links.every(isApplied) || performance.now() - start >= timeoutMs) {
        window.requestAnimationFrame(() => resolve())
        return
      }
      window.requestAnimationFrame(tick)
    }
    tick()
  })
}

/**
 * Снимает статичную заставку из index.html, когда React отрисовал приложение.
 * CSS-бандл подключается неблокирующе (preload as="style"), поэтому, если стили ещё не
 * применены (например, JS пришёл из кэша, а CSS ещё грузится), заставка держится до их
 * применения, но не дольше STYLE_WAIT_MS — чтобы не показать приложение без стилей.
 */
export function removeBootSplash(): void {
  const splash = document.getElementById('boot-splash')
  if (!splash) return
  const links = stylesheetLinks()
  if (links.length === 0 || links.every(isApplied)) {
    splash.remove()
    return
  }
  void waitForStyles(links, STYLE_WAIT_MS).then(() => splash.remove())
}
