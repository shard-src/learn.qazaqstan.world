// Стража W13-08 (F1) + W14-01 (L3/L4/L6): возврат из статьи грамматики к списку центрирует
// карточку раздела. Раньше эффект App.tsx по [route.path] безусловно вызывал scrollToTop() и
// выполнялся после дочернего эффекта GrammarPage, обнуляя прокрутку к карточке в том же тике.
// Теперь GrammarPage при возврате к списку сама прокручивает (к центру карточки или к началу,
// если карточки нет) и помечает переход обработанным для текущего пути, а эффект маршрута App
// в этом случае не прокручивает; флаг всегда сбрасывается (протухший флаг не пропустит переход).
// Переход к статье прокручивает только эффект маршрута App (один вызов scrollToTop() на переход).
// Тест разбирает реальные исходники без привязки к форматированию и к именам локальных
// переменных (переименование top → targetY не ломает проверку), но удаление или изменение
// охраняемого поведения даёт нарушения.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8')
const GRAMMAR = readFileSync(fileURLToPath(new URL('./Grammar.tsx', import.meta.url)), 'utf8')

/** Исходник без комментариев: проверяем только исполняемый код. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'\w])\/\/.*$/gm, '$1')
}

const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface HookShape {
  params: string[]
  body: string
}

/** Экспортированный хук useRouteScroll из App.tsx: имена параметров и тело (с балансом скобок). */
function extractHook(source: string): HookShape | null {
  const code = stripComments(source)
  const signature = /export\s+function\s+useRouteScroll\s*\(([^)]*)\)[^{]*\{/.exec(code)
  if (!signature) return null
  const open = signature.index + signature[0].length - 1
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1
    else if (code[i] === '}') {
      depth -= 1
      if (depth === 0) {
        const params = (signature[1] ?? '')
          .split(',')
          .map((raw) => (raw.split(':')[0] ?? '').trim())
          .filter(Boolean)
        return { params, body: code.slice(open + 1, i) }
      }
    }
  }
  return null
}

/**
 * Эффект маршрута: флаг привязан к пути, всегда сбрасывается до прокрутки,
 * а scrollToTop() вызывается только если переход не помечен для этого пути.
 */
function checkRouteScrollHook(source: string): string[] {
  const hook = extractHook(source)
  if (hook === null) return ['не найден экспортированный хук useRouteScroll']
  const [pathParam, refParam] = hook.params
  if (!pathParam || !refParam) return ['хук useRouteScroll должен принимать путь и ref флага']
  const body = flat(hook.body)
  const violations: string[] = []
  const path = escapeRe(pathParam)
  const ref = escapeRe(refParam)
  const scrollMatch = /scrollToTop\s*\(\s*\)/.exec(body)
  const scrollAt = scrollMatch ? scrollMatch.index : -1
  if (scrollAt < 0) violations.push('нет scrollToTop() для остальных переходов')
  const scrollCount = (body.match(/\bscrollToTop\s*\(/g) ?? []).length
  if (scrollCount !== 1) violations.push('scrollToTop() должен вызываться ровно в одном месте')
  const compareRe = new RegExp(
    '(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:' +
      ref +
      '\\.current\\s*===\\s*' +
      path +
      '\\b|' +
      path +
      '\\b\\s*===\\s*' +
      ref +
      '\\.current\\b)',
  )
  const compare = compareRe.exec(body)
  if (!compare) violations.push('флаг не привязан к пути перехода (нет сравнения с путём)')
  const resetRe = new RegExp('\\b' + ref + '\\.current\\s*=\\s*null\\b')
  const reset = resetRe.exec(body)
  if (!reset) violations.push('флаг не сбрасывается')
  if (reset && scrollAt >= 0 && reset.index > scrollAt) violations.push('флаг сбрасывается после прокрутки')
  if (compare && scrollAt >= 0 && compare.index > scrollAt) violations.push('проверка флага идёт после прокрутки')
  if (compare) {
    const handledVar = escapeRe(compare[1] as string)
    const guardRe = new RegExp(
      'if\\s*\\(\\s*!\\s*' + handledVar + '\\s*\\)\\s*(?:\\{\\s*)?scrollToTop\\s*\\(\\s*\\)',
    )
    if (!guardRe.test(body)) violations.push('scrollToTop() не пропускает переход, помеченный флагом для этого пути')
  }
  return violations
}

/** App передаёт эффекту маршрута текущий путь и ref-флаг, а GrammarPage — стабильный маркер. */
function checkAppWiring(source: string): string[] {
  const app = flat(stripComments(source))
  const violations: string[] = []
  const call = /useRouteScroll\(\s*route\.path\s*,\s*([A-Za-z_$][\w$]*)\s*\)/.exec(app)
  if (!call) {
    violations.push('App не вызывает useRouteScroll(route.path, флаг)')
    return violations
  }
  const ref = escapeRe(call[1] as string)
  const refRe = new RegExp(
    'const\\s+' + ref + '\\s*=\\s*useRef<\\s*string\\s*\\|\\s*null\\s*>\\(\\s*null\\s*\\)',
  )
  if (!refRe.test(app)) violations.push('флаг ' + call[1] + ' не хранит путь (useRef<string | null>(null))')
  const mark = /const\s+markRouteScrollHandled\s*=\s*useCallback\(\s*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*=>\s*\{\s*/.exec(app)
  if (!mark) {
    violations.push('нет markRouteScrollHandled через useCallback')
  } else {
    const param = escapeRe(mark[1] as string)
    const rest = app.slice(mark.index + mark[0].length)
    const assign = new RegExp(
      '^' + ref + '\\.current\\s*=\\s*' + param + '\\s*;?\\s*\\}\\s*,\\s*\\[\\s*\\]\\s*\\)',
    )
    if (!assign.test(rest)) {
      violations.push('markRouteScrollHandled не записывает путь в флаг (или не стабилен через useCallback([]))')
    }
  }
  if (!/<GrammarPage\s+onRouteScrollHandled=\{markRouteScrollHandled\}\s*\/>/.test(app)) {
    violations.push('GrammarPage не получает markRouteScrollHandled')
  }
  return violations
}

/** Тело эффекта GrammarPage по [selectedId, onRouteScrollHandled] (без комментариев, в одну строку). */
function grammarEffectBody(source: string): string | null {
  const code = stripComments(source)
  const re =
    /useEffect\(\(\)\s*=>\s*\{([\s\S]*?)\}\s*,\s*\[\s*selectedId\s*,\s*onRouteScrollHandled\s*\]\s*\)/
  const match = re.exec(code)
  return match ? flat(match[1] ?? '') : null
}

/** Ветка возврата к списку: сначала прокрутка (центр карточки или начало), затем пометка перехода. */
function checkGrammarReturnBranch(source: string): string[] {
  const body = grammarEffectBody(source)
  if (body === null) return ['не найден эффект по [selectedId, onRouteScrollHandled]']
  const branchAt = body.indexOf('} else if (prev) {')
  if (branchAt < 0) return ['нет ветки возврата к списку (else if (prev))']
  const branch = body.slice(branchAt)
  const violations: string[] = []

  const cardDecl =
    /const\s+([A-Za-z_$][\w$]*)\s*=\s*document\.getElementById\(\s*'grammar-'\s*\+\s*prev\s*\)/.exec(branch)
  if (!cardDecl) violations.push('возврат к списку не находит карточку раздела')
  const cardVar = cardDecl ? escapeRe(cardDecl[1] as string) : null
  if (cardVar && !new RegExp('if\\s*\\(\\s*' + cardVar + '\\s*\\)\\s*\\{').test(branch)) {
    violations.push('найденная карточка не проверяется перед прокруткой')
  }

  const boxDecl = /const\s+([A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\.getBoundingClientRect\(\)/.exec(branch)
  if (!boxDecl) violations.push('нет замера карточки (getBoundingClientRect)')
  const boxVar = boxDecl ? escapeRe(boxDecl[1] as string) : null
  const center = boxVar
    ? new RegExp(
        'const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*window\\.scrollY\\s*\\+\\s*' +
          boxVar +
          '\\.top\\s*\\+\\s*' +
          boxVar +
          '\\.height\\s*\\/\\s*2\\s*-\\s*window\\.innerHeight\\s*\\/\\s*2\\b',
      ).exec(branch)
    : null
  if (!center) violations.push('цель прокрутки не равна центру карточки в центре вьюпорта')
  const centerVar = center ? escapeRe(center[1] as string) : null
  const centerScroll = centerVar
    ? new RegExp('scrollToY\\(\\s*Math\\.max\\(\\s*0\\s*,\\s*' + centerVar + '\\s*\\)\\s*\\)').exec(
        branch,
      )
    : null
  if (!centerScroll) violations.push('возврат к списку не прокручивает к центру карточки')

  const elseTop = /\}\s*else\s*\{\s*scrollToTop\s*\(\s*\)\s*\}/.exec(branch)
  if (!elseTop) violations.push('при отсутствии карточки возврат к списку не прокручивает к началу')
  if (cardDecl && centerScroll && cardDecl.index > centerScroll.index) {
    violations.push('прокрутка к центру идёт до поиска карточки')
  }
  if (center && centerScroll && center.index > centerScroll.index) {
    violations.push('прокрутка к центру идёт до расчёта её цели')
  }
  if (centerScroll && elseTop && !(centerScroll.index < elseTop.index)) {
    violations.push('порядок веток прокрутки изменён')
  }

  const notifyRe = /onRouteScrollHandled\?\.\(\s*route\.path\s*\)/g
  const notifyMatches = [...branch.matchAll(notifyRe)]
  if (notifyMatches.length === 0) {
    violations.push('возврат к списку не помечает переход обработанным для текущего пути')
  } else if (notifyMatches.length !== 1 || (branch.match(/onRouteScrollHandled/g) ?? []).length !== 1) {
    violations.push('пометка обработанного перехода должна быть ровно одна')
  } else {
    const notifyAt = notifyMatches[0].index ?? -1
    const afterCenter = centerScroll ? notifyAt > centerScroll.index : false
    const afterTop = elseTop ? notifyAt > elseTop.index : false
    if (!afterCenter || !afterTop) violations.push('переход помечается обработанным до прокрутки')
  }
  return violations
}

/** Ветка перехода к статье: фокус без прокрутки, но без собственного scrollToTop/пометки (один вызов на переход). */
function articleBranch(source: string): string | null {
  const body = grammarEffectBody(source)
  if (body === null) return null
  const start = body.indexOf('if (selectedId) {')
  const end = body.indexOf('} else if (prev) {')
  if (start < 0 || end < 0 || end <= start) return null
  return body.slice(start, end)
}

const FIXED_EFFECT =
  "useEffect(() => { const prev = prevSelected.current; if (prev === selectedId) return; prevSelected.current = selectedId; if (selectedId) { articleRef.current?.focus({ preventScroll: true }) } else if (prev) { listRef.current?.focus({ preventScroll: true }); const card = document.getElementById('grammar-' + prev); if (card) { const rect = card.getBoundingClientRect(); const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2; scrollToY(Math.max(0, top)) } else { scrollToTop() } onRouteScrollHandled?.(route.path) } }, [selectedId, onRouteScrollHandled])"

const FIXED_HOOK =
  'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled): void { useEffect(() => { const handled = routeScrollHandled.current === routePath; routeScrollHandled.current = null; if (!handled) scrollToTop() }, [routePath, routeScrollHandled]) }'

describe('стража W13-08 / W14-01: эффект маршрута App пропускает обработанный возврат', () => {
  it('до-фиксовая форма (безусловный scrollToTop() по [route.path]) — нарушение', () => {
    const old =
      'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled) { useEffect(() => { scrollToTop() }, [routePath]) }'
    expect(checkRouteScrollHook(old).length).toBeGreaterThan(0)
  })

  it('старый булев флаг без привязки к пути и без сброса — нарушение (протухший флаг не ловится)', () => {
    const old =
      'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled) { useEffect(() => { if (routeScrollHandled.current) { routeScrollHandled.current = false; return } scrollToTop() }, [routePath, routeScrollHandled]) }'
    expect(checkRouteScrollHook(old).length).toBeGreaterThan(0)
  })

  it('нет сброса флага — нарушение', () => {
    const noReset =
      'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled) { useEffect(() => { const handled = routeScrollHandled.current === routePath; if (!handled) scrollToTop() }, [routePath, routeScrollHandled]) }'
    expect(checkRouteScrollHook(noReset).length).toBeGreaterThan(0)
  })

  it('сброс флага после прокрутки — нарушение', () => {
    const lateReset =
      'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled) { useEffect(() => { const handled = routeScrollHandled.current === routePath; if (!handled) scrollToTop(); routeScrollHandled.current = null }, [routePath, routeScrollHandled]) }'
    expect(checkRouteScrollHook(lateReset).length).toBeGreaterThan(0)
  })

  it('безусловный scrollToTop() после проверки флага — нарушение (F1 вернётся)', () => {
    const unconditional =
      'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled) { useEffect(() => { const handled = routeScrollHandled.current === routePath; routeScrollHandled.current = null; scrollToTop() }, [routePath, routeScrollHandled]) }'
    expect(checkRouteScrollHook(unconditional).length).toBeGreaterThan(0)
  })

  it('исправленная форма хука: флаг привязан к пути, сбрасывается до условного scrollToTop()', () => {
    expect(checkRouteScrollHook(FIXED_HOOK)).toEqual([])
  })

  it('безобидное переименование параметров и локальной переменной хука — зелёное', () => {
    const renamed =
      'export function useRouteScroll(path: string, flag: RouteScrollHandled): void { useEffect(() => { const wasHandled = flag.current === path; flag.current = null; if (!wasHandled) scrollToTop() }, [path, flag]) }'
    expect(checkRouteScrollHook(renamed)).toEqual([])
  })

  it('App.tsx: эффект [route.path] идёт через useRouteScroll, флаг хранит путь и ставится GrammarPage', () => {
    expect(checkRouteScrollHook(APP)).toEqual([])
    expect(checkAppWiring(APP)).toEqual([])
    const app = flat(stripComments(APP))
    expect(app).toContain('const routeScrollHandled = useRef<string | null>(null)')
    expect(app).toContain('useRouteScroll(route.path, routeScrollHandled)')
    expect(app).toContain('<GrammarPage onRouteScrollHandled={markRouteScrollHandled} />')
  })

  it('App без вызова useRouteScroll (старая форма с эффектом в теле) — нарушение', () => {
    const old =
      'function App() { const routeScrollHandled = useRef(false); const markRouteScrollHandled = useCallback(() => { routeScrollHandled.current = true }, []); useEffect(() => { if (routeScrollHandled.current) { routeScrollHandled.current = false; return } scrollToTop() }, [route.path]); return <GrammarPage onRouteScrollHandled={markRouteScrollHandled} /> }'
    expect(checkAppWiring(old).length).toBeGreaterThan(0)
  })

  it('App без стабильного маркера или без передачи маркера в GrammarPage — нарушение', () => {
    const noStable =
      'function App() { const routeScrollHandled = useRef<string | null>(null); const markRouteScrollHandled = useCallback((path: string) => { routeScrollHandled.current = path }, [route.path]); useRouteScroll(route.path, routeScrollHandled); return <GrammarPage onRouteScrollHandled={markRouteScrollHandled} /> }'
    expect(checkAppWiring(noStable).length).toBeGreaterThan(0)
    const notWired =
      'function App() { const routeScrollHandled = useRef<string | null>(null); const markRouteScrollHandled = useCallback((path: string) => { routeScrollHandled.current = path }, []); useRouteScroll(route.path, routeScrollHandled); return <GrammarPage /> }'
    expect(checkAppWiring(notWired).length).toBeGreaterThan(0)
  })
})

describe('стража W13-08 / W14-01: GrammarPage центрирует карточку и помечает возврат обработанным', () => {
  it('ветка возврата без пометки (до-фиксовая) — нарушение', () => {
    const old =
      "useEffect(() => { const prev = prevSelected.current; if (prev === selectedId) return; if (selectedId) { scrollToTop() } else if (prev) { const card = document.getElementById('grammar-' + prev); if (card) scrollIntoViewInstant(card); else scrollToTop() } }, [selectedId, onRouteScrollHandled])"
    expect(checkGrammarReturnBranch(old).length).toBeGreaterThan(0)
  })

  it('пометка перехода до прокрутки к центру — нарушение', () => {
    const early = FIXED_EFFECT.replace(
      'scrollToY(Math.max(0, top)) } else { scrollToTop() } onRouteScrollHandled?.(route.path)',
      'onRouteScrollHandled?.(route.path); scrollToY(Math.max(0, top)) } else { scrollToTop() }',
    )
    expect(checkGrammarReturnBranch(early).length).toBeGreaterThan(0)
  })

  it('цель прокрутки не центр карточки — нарушение', () => {
    const wrongCenter = FIXED_EFFECT.replace('rect.height / 2', 'rect.height / 3')
    expect(checkGrammarReturnBranch(wrongCenter).length).toBeGreaterThan(0)
  })

  it('нет запасного scrollToTop() при отсутствии карточки — нарушение', () => {
    const noFallback = FIXED_EFFECT.replace('} else { scrollToTop() }', '}')
    expect(checkGrammarReturnBranch(noFallback).length).toBeGreaterThan(0)
  })

  it('пометка переходом без пути (старый вызов onRouteScrollHandled?.()) — нарушение', () => {
    const noPath = FIXED_EFFECT.replace('onRouteScrollHandled?.(route.path)', 'onRouteScrollHandled?.()')
    expect(checkGrammarReturnBranch(noPath).length).toBeGreaterThan(0)
  })

  it('Grammar.tsx: возврат к списку прокручивает к центру карточки/началу и затем сообщает App путь', () => {
    expect(checkGrammarReturnBranch(GRAMMAR)).toEqual([])
  })

  it('безобидное переименование локальных (top → targetY, rect → box) — зелёное (L3)', () => {
    expect(checkGrammarReturnBranch(FIXED_EFFECT)).toEqual([])
    const renamed = FIXED_EFFECT.replace(/(?<!\.)\btop\b/g, 'targetY').replace(/\brect\b/g, 'box')
    expect(checkGrammarReturnBranch(renamed)).toEqual([])
    const renamedReal = GRAMMAR.replace(/const top =/, 'const targetY =').replace(
      /scrollToY\(Math\.max\(0, top\)\)/,
      'scrollToY(Math.max(0, targetY))',
    )
    expect(checkGrammarReturnBranch(renamedReal)).toEqual([])
  })

  it('переход к статье: фокус без прокрутки, без своего scrollToTop() и без пометки возврата (один вызов на переход)', () => {
    const branch = articleBranch(GRAMMAR)
    expect(branch).not.toBeNull()
    expect(branch).toContain('articleRef.current?.focus({ preventScroll: true })')
    expect(branch).not.toContain('scrollToTop')
    expect(branch).not.toContain('scrollToY')
    expect(branch).not.toContain('onRouteScrollHandled')
  })
})
