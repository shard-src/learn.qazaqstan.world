// Стража предзагрузки шрифтов первого экрана: index.html собирается плагином preloadFonts
// (vite.config.ts). В собранной странице — ровно три link[rel=preload][as=font][type=font/woff2]
// [crossorigin] на файлы сборки (cyrillic, cyrillic-ext, latin); лишние сабсеты не предзагружаются;
// crossorigin обязателен, иначе браузер скачает шрифт дважды (preload и CORS-запрос @font-face).

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import viteConfig, { injectFontPreloads } from '../vite.config'

const DIST_INDEX = fileURLToPath(new URL('../dist/index.html', import.meta.url))
const DIST_ASSETS = fileURLToPath(new URL('../dist/assets', import.meta.url))

const SUBSETS = ['cyrillic', 'cyrillic-ext', 'latin'] as const
const ALL_SUBSETS = ['cyrillic', 'cyrillic-ext', 'latin', 'latin-ext', 'math', 'symbols', 'vietnamese'] as const

const distExists = existsSync(DIST_INDEX)
const distHtml = distExists ? readFileSync(DIST_INDEX, 'utf8') : ''
const distAssetFiles = existsSync(DIST_ASSETS)
  ? readdirSync(DIST_ASSETS).map((name) => 'assets/' + name)
  : []

const SAMPLE_BUNDLE = [
  'assets/index-test.css',
  ...ALL_SUBSETS.map((subset) => 'assets/onest-' + subset + '-wght-normal-HASH' + subset.toUpperCase() + '.woff2'),
]
const SAMPLE_HTML =
  '<!doctype html><html><head><title>t</title>' +
  '<link rel="preload" as="style" crossorigin href="./assets/index-test.css" onload="this.rel=\'stylesheet\'">' +
  '</head><body><script type="module" src="./assets/index-test.js"></script></body></html>'
const SAMPLE_BUILT = injectFontPreloads(SAMPLE_HTML, SAMPLE_BUNDLE)

type Attrs = Record<string, string | true>

/** Атрибуты тега: имя в нижнем регистре → значение (true для булевых вроде crossorigin). */
function parseAttrs(source: string): Attrs {
  const attrs: Attrs = {}
  for (const match of source.matchAll(
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g,
  )) {
    attrs[(match[1] as string).toLowerCase()] = (match[2] ?? match[3] ?? match[4] ?? true) as string | true
  }
  return attrs
}

/** Все <link> документа: атрибуты каждого. */
function links(source: string): Attrs[] {
  return [...source.matchAll(/<link\b([^>]*)>/gi)].map((match) => parseAttrs(match[1] as string))
}

/** Контракт предзагрузки шрифтов: список нарушений (пусто — всё в порядке). */
function violations(source: string, assetFiles: string[] | null): string[] {
  const errors: string[] = []
  const all = links(source)
  const fonts = all.filter((attrs) => attrs.rel === 'preload' && attrs.as === 'font')
  if (fonts.length !== SUBSETS.length) {
    errors.push('ожидается ровно ' + SUBSETS.length + ' предзагрузки шрифтов (as="font"), найдено ' + fonts.length)
  }
  const hrefs: string[] = []
  for (const attrs of fonts) {
    const href = typeof attrs.href === 'string' ? attrs.href : ''
    const fileName = href.replace(/^\.\//, '')
    const match = /^assets\/onest-(cyrillic(?:-ext)?|latin(?:-ext)?|math|symbols|vietnamese)-wght-normal-[A-Za-z0-9_-]+\.woff2$/.exec(
      fileName,
    )
    if (!match) {
      errors.push('предзагрузка не на файл Onest из assets/: ' + href)
      continue
    }
    const subset = match[1] as string
    if (!(SUBSETS as readonly string[]).includes(subset)) errors.push('лишний сабсет предзагружается: ' + subset)
    if (attrs.type !== 'font/woff2') errors.push('нет type="font/woff2": ' + href)
    if (!('crossorigin' in attrs)) errors.push('нет crossorigin (браузер скачает шрифт дважды): ' + href)
    else if (attrs.crossorigin !== true && attrs.crossorigin !== 'anonymous') {
      errors.push('crossorigin должен быть анонимным: ' + href)
    }
    if (hrefs.includes(fileName)) errors.push('дубль предзагрузки: ' + href)
    hrefs.push(fileName)
    if (assetFiles && !assetFiles.includes(fileName)) errors.push('файла нет в сборке: ' + href)
  }
  const preloaded = hrefs.map((file) => /onest-([a-z-]+)-wght/.exec(file)?.[1])
  for (const subset of SUBSETS) {
    if (!preloaded.includes(subset)) errors.push('нет предзагрузки сабсета: ' + subset)
  }
  // Ссылки шрифтов стоят после module-скрипта: preload as="font" раньше него в Chromium
  // откладывает первую отрисовку; из конца <body> preload-сканер стартует шрифты вместе с CSS.
  const moduleScript = /<script\b[^>]*type="module"/i.exec(source)
  const firstFont = /<link\b[^>]*\bas="font"[^>]*>/i.exec(source)
  if (moduleScript && firstFont && firstFont.index < moduleScript.index) {
    errors.push('preload шрифтов стоит раньше module-скрипта (откладывает FCP)')
  }
  // CSS по-прежнему подключается неблокирующе через preload as=style; шрифты его не заменяют.
  const style = all.find((attrs) => attrs.rel === 'preload' && attrs.as === 'style' && typeof attrs.href === 'string')
  if (!style) errors.push('нет preload as="style" для CSS')
  else if (assetFiles && !assetFiles.includes(String(style.href).replace(/^\.\//, ''))) {
    errors.push('CSS-файла нет в сборке: ' + String(style.href))
  }
  return errors
}

/** Мутация: у первой предзагрузки шрифта убираем атрибут (или меняем значение). */
function mutateFirstFont(source: string, change: (tag: string) => string): string {
  let done = false
  return source.replace(/<link\b[^>]*\bas="font"[^>]*>/i, (tag) => {
    if (done) return tag
    done = true
    return change(tag)
  })
}

describe('предзагрузка шрифтов: плагин и собранная страница', () => {
  it('плагин preload-fonts подключён к сборке', () => {
    const plugins = (Array.isArray(viteConfig.plugins) ? viteConfig.plugins : []) as unknown as Array<{
      name?: string
      apply?: unknown
    }>
    const plugin = plugins.find((item) => item && item.name === 'preload-fonts')
    expect(plugin, 'нет плагина preload-fonts в vite.config.ts').toBeTruthy()
    expect(plugin?.apply).toBe('build')
  })

  it('редуцированная вставка: три ссылки на нужные сабсеты и только на них', () => {
    expect(violations(SAMPLE_BUILT, SAMPLE_BUNDLE)).toEqual([])
    expect(SAMPLE_BUILT).toContain('onest-cyrillic-wght-normal-')
    expect(SAMPLE_BUILT).not.toContain('onest-math-')
    expect(SAMPLE_BUILT).not.toContain('onest-latin-ext-')
  })

  it.skipIf(!distExists)('dist/index.html: ровно три preload-шрифта на существующие файлы dist/assets', () => {
    expect(distAssetFiles.length, 'нет файлов в dist/assets').toBeGreaterThan(0)
    expect(violations(distHtml, distAssetFiles)).toEqual([])
  })

  it.skipIf(!distExists)('dist/index.html: все preload-шрифты в документе, после module-скрипта, CSS-ссылка на месте', () => {
    const fontLinks = links(distHtml).filter((attrs) => attrs.rel === 'preload' && attrs.as === 'font')
    expect(fontLinks).toHaveLength(3)
    expect(distHtml.indexOf('as="font"')).toBeGreaterThan(distHtml.indexOf('type="module"'))
    expect(distHtml.indexOf('as="font"')).toBeLessThan(distHtml.indexOf('</body>'))
    expect(links(distHtml).some((attrs) => attrs.rel === 'preload' && attrs.as === 'style')).toBe(true)
  })
})

describe('предзагрузка шрифтов: мутации ловятся, безобидные правки проходят', () => {
  it('нет crossorigin — красный', () => {
    const mutated = mutateFirstFont(SAMPLE_BUILT, (tag) => tag.replace(/\s+crossorigin=?/i, ''))
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).some((error) => error.includes('crossorigin'))).toBe(true)
  })

  it('нет as="font" (в том числе подмена на as="style") — красный', () => {
    const removed = mutateFirstFont(SAMPLE_BUILT, (tag) => tag.replace(/\s+as="font"/i, ''))
    expect(removed).not.toBe(SAMPLE_BUILT)
    expect(violations(removed, SAMPLE_BUNDLE).length).toBeGreaterThan(0)

    const swapped = mutateFirstFont(SAMPLE_BUILT, (tag) => tag.replace(/as="font"/i, 'as="style"'))
    expect(swapped).not.toBe(SAMPLE_BUILT)
    expect(violations(swapped, SAMPLE_BUNDLE).length).toBeGreaterThan(0)
  })

  it('лишний сабсет (latin-ext / math) — красный', () => {
    const extra =
      '<link rel="preload" href="./assets/onest-math-wght-normal-HASHMATH.woff2" as="font" type="font/woff2" crossorigin />'
    const mutated = SAMPLE_BUILT.replace('</head>', extra + '</head>')
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).some((error) => error.includes('лишний сабсет'))).toBe(true)
  })

  it('preload шрифтов раньше module-скрипта — красный', () => {
    const fontTags = SAMPLE_BUILT.match(/<link\b[^>]*\bas="font"[^>]*>/gi) ?? []
    const stripped = SAMPLE_BUILT.replace(/<link\b[^>]*\bas="font"[^>]*>/gi, '')
    const mutated = stripped.replace(/<script\b[^>]*type="module"[^>]*><\/script>/i, (tag) => fontTags.join('') + tag)
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).some((error) => error.includes('module-скрипта'))).toBe(true)
  })

  it('неверный type — красный', () => {
    const mutated = mutateFirstFont(SAMPLE_BUILT, (tag) => tag.replace(/type="font\/woff2"/i, 'type="font/woff"'))
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).length).toBeGreaterThan(0)
  })

  it('href на несуществующий файл — красный', () => {
    const mutated = mutateFirstFont(SAMPLE_BUILT, (tag) => tag.replace(/href="[^"]+"/i, 'href="./assets/onest-cyrillic-wght-normal-NOPE.woff2"'))
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).some((error) => error.includes('файла нет в сборке'))).toBe(true)
  })

  it('дубль предзагрузки — красный', () => {
    const first = /<link\b[^>]*\bas="font"[^>]*>/i.exec(SAMPLE_BUILT)?.[0] ?? ''
    const mutated = SAMPLE_BUILT.replace('</head>', first + '</head>')
    expect(mutated).not.toBe(SAMPLE_BUILT)
    expect(violations(mutated, SAMPLE_BUNDLE).length).toBeGreaterThan(0)
  })

  it('безобидные правки (перестановка ссылок, комментарий, порядок атрибутов) — зелёные', () => {
    const fontTags = SAMPLE_BUILT.match(/<link\b[^>]*\bas="font"[^>]*>/gi) ?? []
    expect(fontTags).toHaveLength(3)
    const stripped = SAMPLE_BUILT.replace(/<link\b[^>]*\bas="font"[^>]*>\n?/gi, '')
    const reordered = stripped.replace('</body>', [...fontTags].reverse().join('\n') + '\n</body>')
    expect(reordered).not.toBe(SAMPLE_BUILT)
    expect(violations(reordered, SAMPLE_BUNDLE)).toEqual([])

    const commented = SAMPLE_BUILT.replace('</head>', '<!-- шрифты первого экрана -->\n</head>')
    expect(violations(commented, SAMPLE_BUNDLE)).toEqual([])

    const reattributed = mutateFirstFont(SAMPLE_BUILT, (tag) =>
      tag.replace(/<link\b[^>]*?>/i, '<link crossorigin type="font/woff2" as="font" href="' + /href="([^"]+)"/i.exec(tag)?.[1] + '" rel="preload" />'),
    )
    expect(reattributed).not.toBe(SAMPLE_BUILT)
    expect(violations(reattributed, SAMPLE_BUNDLE)).toEqual([])
  })
})
