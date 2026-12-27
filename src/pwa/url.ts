/**
 * Адрес service worker от корня сайта, а не от текущей страницы: при base: './' это важно
 * на вложенных адресах (404.html, статические SEO-страницы). Основной якорь — адрес самого
 * модуля приложения (assets/index-*.js): sw.js лежит на уровень выше, в корне сайта.
 */
export function resolveServiceWorkerUrl(moduleUrl: string, fallbackBase?: string): string | null {
  const isHttp = (url: URL) => url.protocol === 'http:' || url.protocol === 'https:'
  try {
    const url = new URL('../sw.js', moduleUrl)
    if (isHttp(url)) return url.href
  } catch {
    // адрес модуля не подходит — пробуем запасной
  }
  try {
    if (fallbackBase) {
      const url = new URL('sw.js', fallbackBase)
      if (isHttp(url)) return url.href
    }
  } catch {
    // запасной адрес тоже не подошёл
  }
  return null
}
