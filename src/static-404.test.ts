// Стража статичной 404 (public/404.html): GitHub Pages отдаёт её для несуществующих путей.
// Редирект на корень с сохранением маршрута допустим только для хэша вида #/…; без него
// показывается самодостаточная страница (noindex, ссылки на /topics/, /grammar/, /,
// только встроенные стили и скрипт-условие, ни одного внешнего ресурса и приложения).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const html = readFileSync(fileURLToPath(new URL('../public/404.html', import.meta.url)), 'utf8')

type Call = { method: string; url: string }
type Redirect = { hash: string; calls: Call[] }

/** Встроенные скрипты документа (без src): только они могут исполняться на 404-странице. */
function inlineScripts(source: string): string[] {
  return [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => !/\bsrc\s*=/.test(match[1] as string))
    .map((match) => match[2] as string)
}

/** Прогон встроенных скриптов с подставным location: что страница делает при данном hash. */
function run404(source: string, hash: string): Redirect {
  const calls: Call[] = []
  const location = {
    hash,
    replace(url: string) {
      calls.push({ method: 'replace', url })
    },
    assign(url: string) {
      calls.push({ method: 'assign', url })
    },
    get href() {
      return 'https://learn.qazaqstan.world/no-such-page/' + hash
    },
    set href(url: string) {
      calls.push({ method: 'href', url })
    },
  }
  const context = { location, window: { location } }
  for (const script of inlineScripts(source)) runInNewContext(script, context)
  return { hash, calls }
}

const LINKS = ['/topics/', '/grammar/', '/'] as const
const REDIRECT_LINE = "if (location.hash.indexOf('#/') === 0) location.replace('/' + location.hash);"

// Тач-цели навигационных ссылок: кнопки в <nav> не ниже 44 px (на 360 px замер 312×44 px).
// Инлайновые ссылки в абзацах — исключение для встроенных ссылок (19 px), поэтому правило — только nav a.
const MIN_TOUCH_TARGET_PX = 44
const BLOCK_DISPLAYS = new Set(['block', 'flex', 'grid', 'inline-block', 'inline-flex', 'inline-grid', 'table'])

/** Содержимое встроенных <style> без комментариев. */
function styleSheet(source: string): string {
  return [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1] as string)
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Объявления CSS-правил верхнего уровня с указанным селектором (последнее правило выигрывает). */
function declarations(source: string, selector: string): Map<string, string> {
  const css = styleSheet(source)
  const wanted = selector.replace(/\s+/g, ' ').trim()
  const result = new Map<string, string>()
  let index = 0
  while (index < css.length) {
    const open = css.indexOf('{', index)
    if (open === -1) break
    const prelude = css.slice(index, open).replace(/\s+/g, ' ').trim()
    // Закрывающая скобка блока с учётом вложенности (@media/@supports пропускаются целиком).
    let depth = 1
    let cursor = open + 1
    while (cursor < css.length && depth > 0) {
      const char = css[cursor]
      if (char === '{') depth += 1
      else if (char === '}') depth -= 1
      cursor += 1
    }
    const selectors = prelude.split(',').map((part) => part.trim())
    if (selectors.includes(wanted)) {
      const body = css.slice(open + 1, cursor - 1)
      for (const part of body.split(';')) {
        const colon = part.indexOf(':')
        if (colon <= 0) continue
        const property = part.slice(0, colon).trim().toLowerCase()
        const value = part
          .slice(colon + 1)
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/\s*!important$/i, '')
        if (property) result.set(property, value)
      }
    }
    index = cursor
  }
  return result
}

/** CSS-длина в px: только px и rem (1rem = 16px); неизвестные единицы — null (fail-closed). */
function lengthInPx(value: string): number | null {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem)$/i.exec(value.trim())
  if (!match) return null
  const number = Number(match[1])
  return (match[2] as string).toLowerCase() === 'rem' ? number * 16 : number
}

/** Правка тела правила nav a без привязки к отступам и комментариям. */
function mutateNavRule(source: string, edit: (body: string) => string): string {
  const navRule = /(nav\s+a\s*\{)([^}]*)(\})/
  if (!navRule.test(source)) return source
  return source.replace(navRule, (_match, open: string, body: string, close: string) => open + edit(body) + close)
}

/** Контракт 404.html: список нарушений (пусто — страница соответствует). */
function violations(source: string): string[] {
  const errors: string[] = []

  // 1. Редирект: только для hash вида #/…, иначе — статичная страница без единого перехода.
  for (const hash of ['', '#dict', '#foo', '#?x=1']) {
    const { calls } = run404(source, hash)
    if (calls.length > 0) errors.push('при hash «' + hash + '» страница уводит с 404: ' + JSON.stringify(calls))
  }
  for (const hash of ['#/dict', '#/', '#/lesson/greetings/1']) {
    const { calls } = run404(source, hash)
    const expected = '/' + hash
    if (calls.length !== 1 || calls[0]?.url !== expected) {
      errors.push('при hash «' + hash + '» ожидается один переход на ' + expected + ', получено ' + JSON.stringify(calls))
    }
  }

  // 2. noindex на месте.
  if (!/<meta\s+name="robots"\s+content="noindex"\s*\/?>/i.test(source)) errors.push('нет meta robots noindex')

  // 3. Ссылки на разделы и главную.
  const hrefs = [...source.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((match) => match[1])
  for (const link of LINKS) {
    if (!hrefs.includes(link)) errors.push('нет ссылки на ' + link)
  }

  // 4. Самодостаточность: только встроенные стили и скрипт-условие; ни внешних ресурсов, ни приложения.
  if (!/<style>[\s\S]*<\/style>/i.test(source)) errors.push('нет встроенного <style>')
  if (/<script\b[^>]*\bsrc\s*=/i.test(source)) errors.push('внешний <script src>')
  if (/<link\b/i.test(source)) errors.push('есть <link> (внешний ресурс)')
  if (/<(img|iframe|video|audio|source)\b/i.test(source)) errors.push('встроенный медиа-элемент')
  if (/@import\b/i.test(source)) errors.push('CSS @import')
  if (/url\(\s*['"]?(?!#)/i.test(source)) errors.push('CSS url() на ресурс')
  if (/https?:\/\//i.test(source)) errors.push('внешний URL')
  if (/<script\b[^>]*type="module"/i.test(source)) errors.push('module-скрипт приложения')

  // 5. Обе темы и фолбэки цветов из #141: hex-база + oklch под @supports (полную сверку цветов ведёт
  //    src/static-color-fallbacks.test.ts, контраст — src/public-404.test.ts).
  if (!/color-scheme:\s*light dark/.test(source)) errors.push('нет color-scheme: light dark')
  if (!/@media\s*\(prefers-color-scheme:\s*dark\)/.test(source)) errors.push('нет тёмной темы')
  if (!/@supports\s*\(color:\s*oklch\(0% 0 0\)\)/.test(source)) errors.push('нет @supports для oklch')
  if (!/--background:\s*#f4f7f9/.test(source) || !/--background:\s*#0a1016/.test(source)) {
    errors.push('нет hex-фолбэка фона из #141 (светлая/тёмная)')
  }
  if (!/--foreground:\s*#141d25/.test(source)) errors.push('нет hex-фолбэка текста из #141')

  // 6. Человекочитаемый ответ на 404 на обоих языках.
  if (!/<main>/i.test(source) || !/<h1>/i.test(source)) errors.push('нет <main> с <h1>')
  if (!/Страница не найдена/.test(source) || !/Page not found/.test(source)) errors.push('нет текста 404 на ru/en')

  // 7. Тач-цели навигационных ссылок: в <nav> три ссылки, у nav a блочный display и min-height ≥ 44 px.
  let navLinks = 0
  for (const match of source.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/gi)) {
    navLinks += [...(match[1] as string).matchAll(/<a\b[^>]*\bhref="[^"]+"/gi)].length
  }
  if (navLinks < LINKS.length) errors.push('в навигации меньше ' + LINKS.length + ' ссылок: ' + navLinks)
  const navStyle = declarations(source, 'nav a')
  if (navStyle.size === 0) errors.push('нет CSS-правила nav a')
  const display = (navStyle.get('display') ?? '').split(' ')[0]?.toLowerCase() ?? ''
  if (!display) errors.push('nav a без display: ссылка остаётся inline, min-height не действует')
  else if (!BLOCK_DISPLAYS.has(display)) errors.push('nav a с display: ' + display + ' — тач-цель не гарантирована')
  const minProperties = ['min-height', 'min-block-size'].filter((property) => navStyle.has(property))
  if (minProperties.length === 0) errors.push('nav a без min-height: тач-цель меньше ' + MIN_TOUCH_TARGET_PX + ' px')
  for (const property of minProperties) {
    const raw = navStyle.get(property) as string
    const px = lengthInPx(raw)
    if (px === null || px < MIN_TOUCH_TARGET_PX) {
      errors.push('nav a ' + property + ': ' + raw + ' — меньше ' + MIN_TOUCH_TARGET_PX + ' px или не в px/rem')
    }
  }

  return errors
}

describe('public/404.html: статичная страница и условный редирект', () => {
  it('страница соответствует контракту', () => {
    expect(violations(html)).toEqual([])
  })

  it('пустой hash и hash не вида #/… остаются на статичной 404', () => {
    for (const hash of ['', '#dict', '#foo', '#?x=1']) {
      expect(run404(html, hash).calls, 'hash «' + hash + '»').toEqual([])
    }
  })

  it('hash вида #/… по-прежнему открывает приложение на том же маршруте', () => {
    expect(run404(html, '#/dict').calls).toEqual([{ method: 'replace', url: '/#/dict' }])
    expect(run404(html, '#/').calls).toEqual([{ method: 'replace', url: '/#/' }])
  })
})

describe('public/404.html: мутации ловятся, безобидные правки проходят', () => {
  it('безусловный редирект — красный', () => {
    const mutated = html.replace(REDIRECT_LINE, "location.replace('/' + location.hash);")
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('редирект при любом непустом hash — красный', () => {
    const mutated = html.replace("location.hash.indexOf('#/') === 0", "location.hash !== ''")
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('#dict'))).toBe(true)
  })

  it('редирект отключён для #/… — красный', () => {
    const mutated = html.replace(REDIRECT_LINE, '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('пропал noindex — красный', () => {
    const mutated = html.replace('<meta name="robots" content="noindex" />', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('пропала ссылка на грамматику — красный', () => {
    const mutated = html.replace('<li><a href="/grammar/">Грамматика / Grammar</a></li>', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('внешний stylesheet — красный', () => {
    const mutated = html.replace('</head>', '<link rel="stylesheet" href="https://cdn.example.com/x.css" /></head>')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('скрипт приложения — красный', () => {
    const mutated = html.replace('</body>', '<script type="module" src="/assets/index-abc.js"></script></body>')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('удалён hex-фолбэк фона в тёмной теме — красный', () => {
    const mutated = html.replace('          --background: #0a1016;\n', '')
    expect(mutated).not.toBe(html)
    expect(violations(mutated).length).toBeGreaterThan(0)
  })

  it('удалён min-height у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) => body.replace(/\s*(?:min-height|min-block-size)\s*:[^;]*;?/, ''))
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('min-height'))).toBe(true)
  })

  it('display: inline у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) =>
      body.replace(/(\bdisplay\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + 'inline'),
    )
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('display: inline'))).toBe(true)
  })

  it('min-height меньше 44 px (2rem) у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '2rem'),
    )
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('min-height'))).toBe(true)
  })

  it('убран display у ссылок навигации — красный', () => {
    const mutated = mutateNavRule(html, (body) => body.replace(/\s*display\s*:[^;]*;?/, ''))
    expect(mutated).not.toBe(html)
    expect(violations(mutated).some((error) => error.includes('без display'))).toBe(true)
  })

  it('безобидные правки CSS навигации (комментарий, форматирование, 44px) — зелёные', () => {
    const commented = mutateNavRule(
      html,
      (body) => '\n        /* тач-цель 44px */' + body.replace(/\n/g, '\n  ') + '  ',
    )
    expect(commented).not.toBe(html)
    expect(violations(commented)).toEqual([])

    const inPx = mutateNavRule(html, (body) =>
      body.replace(/(\bmin-height\s*:\s*)[^;]+/, (_match, prefix: string) => prefix + '44px'),
    )
    if (inPx !== html) expect(violations(inPx)).toEqual([])
  })

  it('безобидные правки (комментарий в скрипте, перестановка ссылок) — зелёные', () => {
    const commented = html.replace(
      "if (location.hash.indexOf('#/') === 0)",
      "// старые ссылки с хэш-маршрутом\n      if (location.hash.indexOf('#/') === 0)",
    )
    expect(commented).not.toBe(html)
    expect(violations(commented)).toEqual([])

    const navItems = html.match(/<li><a href="[^"]+">[^<]*<\/a><\/li>/g) ?? []
    expect(navItems).toHaveLength(3)
    const reordered = html.replace(navItems.join('\n          '), [...navItems].reverse().join('\n          '))
    expect(reordered).not.toBe(html)
    expect(violations(reordered)).toEqual([])
  })
})
