// Стража W13-08 (F1) + W14-01 (L3/L4/L6) + раунд 2 (L1/L2): возврат из статьи грамматики к списку
// центрирует карточку раздела. Раньше эффект App.tsx по [route.path] безусловно вызывал scrollToTop()
// и выполнялся после дочернего эффекта GrammarPage, обнуляя прокрутку к карточке в том же тике.
// Теперь GrammarPage при возврате к списку сама прокручивает (к центру карточки или к началу,
// если карточки нет) и помечает переход обработанным для текущего пути, а эффект маршрута App
// в этом случае не прокручивает; флаг всегда сбрасывается (протухший флаг не пропустит переход).
// Переход к статье прокручивает только эффект маршрута App (один вызов scrollToTop() на переход).
// Тест разбирает реальные исходники без привязки к форматированию и к именам локальных
// переменных (top → targetY, rect → box, card → node, prev → previous, selectedId → chosenId,
// prevSelected → lastSelected, markRouteScrollHandled → markHandled не ломают проверку), но
// удаление или изменение охраняемого поведения даёт нарушения. Обновление ref предыдущего
// раздела (prevSelected.current = selectedId) до ветвления — часть контракта F1 (L2): без него
// ветка возврата не выполняется и карточка не центрируется.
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

/** Индекс парной закрывающей скобки с учётом строк; -1, если пара не найдена. */
function matchBalanced(code: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    const ch = code[i]
    if (ch === "'" || ch === '"' || ch === '\u0060') {
      const quote = ch
      i += 1
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2
          continue
        }
        if (code[i] === quote) break
        i += 1
      }
      continue
    }
    if (ch === openCh) depth += 1
    else if (ch === closeCh) {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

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
  const close = matchBalanced(code, open, '{', '}')
  if (close < 0) return null
  const params = (signature[1] ?? '')
    .split(',')
    .map((raw) => (raw.split(':')[0] ?? '').trim())
    .filter(Boolean)
  return { params, body: code.slice(open + 1, close) }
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

/** App передаёт эффекту маршрута текущий путь и ref-флаг, а GrammarPage — стабильный маркер (имя извлекается). */
function checkAppWiring(source: string, grammarProp: string): string[] {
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
  const pageProp = new RegExp('<GrammarPage\\s+' + escapeRe(grammarProp) + '=\\{([A-Za-z_$][\\w$]*)\\}\\s*/>').exec(
    app,
  )
  if (!pageProp) {
    violations.push('GrammarPage не получает маркер перехода через ' + grammarProp)
  } else {
    const markerName = pageProp[1] as string
    const marker = escapeRe(markerName)
    const mark = new RegExp(
      'const\\s+' + marker + '\\s*=\\s*useCallback\\(\\s*\\(\\s*([A-Za-z_$][\\w$]*)[^)]*\\)\\s*=>\\s*\\{\\s*',
    ).exec(app)
    if (!mark) {
      violations.push('нет ' + markerName + ' через useCallback')
    } else {
      const param = escapeRe(mark[1] as string)
      const rest = app.slice(mark.index + mark[0].length)
      const assign = new RegExp(
        '^' + ref + '\\.current\\s*=\\s*' + param + '\\s*;?\\s*\\}\\s*,\\s*\\[\\s*\\]\\s*\\)',
      )
      if (!assign.test(rest)) {
        violations.push(markerName + ' не записывает путь в флаг (или не стабилен через useCallback([]))')
      }
    }
  }
  return violations
}

interface EffectCall {
  body: string
  deps: string[]
}

/** Все вызовы useEffect(...) в исходнике: тело стрелочной функции и элементы массива зависимостей. */
function useEffectCalls(code: string): EffectCall[] {
  const calls: EffectCall[] = []
  const re = /\buseEffect\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code)) !== null) {
    const open = m.index + m[0].length - 1
    const close = matchBalanced(code, open, '(', ')')
    if (close < 0) continue
    const inner = code.slice(open + 1, close)
    const arrow = inner.indexOf('=>')
    if (arrow < 0) continue
    let i = arrow + 2
    while (i < inner.length && /\s/.test(inner[i] as string)) i += 1
    let body = ''
    if (inner[i] === '{') {
      const bodyClose = matchBalanced(inner, i, '{', '}')
      if (bodyClose < 0) continue
      body = inner.slice(i + 1, bodyClose)
      i = bodyClose + 1
    } else {
      let depth = 0
      let j = i
      for (; j < inner.length; j += 1) {
        const c = inner[j]
        if (c === '(' || c === '[' || c === '{') depth += 1
        else if (c === ')' || c === ']' || c === '}') depth -= 1
        else if (c === ',' && depth === 0) break
      }
      body = inner.slice(i, j)
      i = j
    }
    while (i < inner.length && (/\s/.test(inner[i] as string) || inner[i] === ',')) i += 1
    let deps: string[] = []
    if (inner[i] === '[') {
      const depsClose = matchBalanced(inner, i, '[', ']')
      if (depsClose > 0) {
        deps = inner
          .slice(i + 1, depsClose)
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean)
      }
    }
    calls.push({ body, deps })
  }
  return calls
}

/** Имя пропа-маркера из сигнатуры GrammarPage (например, onRouteScrollHandled). */
function grammarPropName(source: string): string | null {
  const code = stripComments(source)
  const m = /export\s+function\s+GrammarPage\s*\(\s*\{([^}]*)\}/.exec(code)
  if (!m) return null
  const first = ((m[1] ?? '').split(',')[0] ?? '').split(/[=:]/)[0]?.trim() ?? ''
  return /^[A-Za-z_$][\w$]*$/.test(first) ? first : null
}

interface GrammarShape {
  prop: string
  selected: string
  ref: string
  prev: string
  body: string
  article: string
  returnBranch: string
}

/**
 * Извлекает имена и части эффекта GrammarPage: переменную выбранного раздела, ref предыдущего,
 * локальную prev, ветку статьи и ветку возврата. Имена берутся из исходника — переименования
 * не ломают стражу, но исчезновение связки (ref обновляется выбранным разделом до ветвления) ловится.
 */
function extractGrammarEffect(source: string): { shape: GrammarShape | null; violations: string[] } {
  const code = stripComments(source)
  const violations: string[] = []
  const prop = grammarPropName(source)
  if (!prop) return { shape: null, violations: ['не найден компонент GrammarPage с пропом-маркером'] }
  const selectedDecl = /const\s+([A-Za-z_$][\w$]*)\s*=\s*selected\s*\?\s*selected\.id\s*:\s*null/.exec(code)
  if (!selectedDecl) {
    return { shape: null, violations: ['не найдена переменная выбранного раздела (selected ? selected.id : null)'] }
  }
  const selected = selectedDecl[1] as string
  const refDecl = new RegExp(
    'const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*useRef<[^>]*>\\(\\s*' + escapeRe(selected) + '\\s*\\)',
  ).exec(code)
  if (!refDecl) {
    return { shape: null, violations: ['не найден ref предыдущего выбранного раздела (useRef(selectedId))'] }
  }
  const ref = refDecl[1] as string
  const refCurrent = new RegExp('\\b' + escapeRe(ref) + '\\.current\\b')
  const effects = useEffectCalls(code)
  const found =
    effects.find((e) => e.deps.includes(selected) || e.deps.includes(prop) || refCurrent.test(e.body)) ?? null
  if (!found) {
    return { shape: null, violations: ['не найден эффект по [' + selected + ', ' + prop + ']'] }
  }
  const depsOk = found.deps.length === 2 && found.deps.includes(selected) && found.deps.includes(prop)
  if (!depsOk) violations.push('эффект должен зависеть от [' + selected + ', ' + prop + ']')
  const body = flat(found.body)
  const prevMatch = new RegExp('const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*' + escapeRe(ref) + '\\.current\\b').exec(body)
  if (!prevMatch) {
    violations.push('эффект не читает предыдущий раздел из ref (' + ref + '.current)')
    return { shape: null, violations }
  }
  const prev = prevMatch[1] as string
  const articleIf = new RegExp('if\\s*\\(\\s*' + escapeRe(selected) + '\\s*\\)\\s*\\{').exec(body)
  if (!articleIf) {
    violations.push('нет ветки перехода к статье (if (' + selected + '))')
    return { shape: null, violations }
  }
  const elseMatch = new RegExp(
    '\\}\\s*else\\s+if\\s*\\(\\s*' + escapeRe(prev) + '\\s*\\)\\s*\\{',
  ).exec(body.slice(articleIf.index))
  if (!elseMatch) {
    violations.push('нет ветки возврата к списку (else if (' + prev + '))')
    return { shape: null, violations }
  }
  const elseAt = articleIf.index + elseMatch.index
  const article = body.slice(articleIf.index + articleIf[0].length, elseAt)
  const returnBranch = body.slice(elseAt)
  return { shape: { prop, selected, ref, prev, body, article, returnBranch }, violations }
}

/** Ветка возврата к списку: обновление ref, прокрутка (центр карточки/начало), затем пометка перехода. */
function checkGrammarReturnBranch(source: string): string[] {
  const { shape, violations: v } = extractGrammarEffect(source)
  if (!shape) return v
  const { prop, selected, ref, prev, body, returnBranch: branch } = shape

  // L2: ref предыдущего раздела обновляется выбранным разделом после раннего выхода и до ветки прокрутки.
  const early = new RegExp(
    'if\\s*\\(\\s*' + escapeRe(prev) + '\\s*===\\s*' + escapeRe(selected) + '\\s*\\)\\s*(?:\\{\\s*)?return\\b',
  ).exec(body)
  if (!early) v.push('нет раннего выхода if (' + prev + ' === ' + selected + ') return')
  const allAssigns = [...body.matchAll(new RegExp('\\b' + escapeRe(ref) + '\\.current\\s*=(?!=)', 'g'))]
  if (allAssigns.length === 0) {
    v.push('ref предыдущего раздела не обновляется (' + ref + '.current = ' + selected + ')')
  } else if (allAssigns.length > 1) {
    v.push('обновление ref предыдущего раздела должно быть ровно одно')
  } else {
    const assignAt = allAssigns[0].index ?? -1
    const assignValue = new RegExp(
      '\\b' + escapeRe(ref) + '\\.current\\s*=\\s*(?!=)([A-Za-z_$][\\w$]*)\\b',
    ).exec(body)
    if (!assignValue || assignValue[1] !== selected) {
      v.push('ref предыдущего раздела обновляется не выбранным разделом')
    }
    if (early && assignAt < early.index + early[0].length) v.push('ref обновляется до раннего выхода')
    const articleIf = new RegExp('if\\s*\\(\\s*' + escapeRe(selected) + '\\s*\\)\\s*\\{').exec(body)
    if (articleIf && assignAt > articleIf.index) {
      v.push('ref обновляется после ветки прокрутки (должен до if (' + selected + '))')
    }
  }

  const cardDecl = new RegExp(
    "const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*document\\.getElementById\\(\\s*'grammar-'\\s*\\+\\s*" +
      escapeRe(prev) +
      '\\s*\\)',
  ).exec(branch)
  if (!cardDecl) v.push('возврат к списку не находит карточку раздела по ' + prev)
  const cardVar = cardDecl ? escapeRe(cardDecl[1] as string) : null
  if (cardVar && !new RegExp('if\\s*\\(\\s*' + cardVar + '\\s*\\)\\s*\\{').test(branch)) {
    v.push('найденная карточка не проверяется перед прокруткой')
  }

  const boxDecl = cardVar
    ? new RegExp('const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*' + cardVar + '\\.getBoundingClientRect\\(\\)').exec(branch)
    : null
  if (!boxDecl) v.push('нет замера карточки (' + (cardDecl ? 'getBoundingClientRect' : 'карточки') + ')')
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
  if (!center) v.push('цель прокрутки не равна центру карточки в центре вьюпорта')
  const centerVar = center ? escapeRe(center[1] as string) : null
  const centerScroll = centerVar
    ? new RegExp('scrollToY\\(\\s*Math\\.max\\(\\s*0\\s*,\\s*' + centerVar + '\\s*\\)\\s*\\)').exec(branch)
    : null
  if (!centerScroll) v.push('возврат к списку не прокручивает к центру карточки')

  const elseTop = /\}\s*else\s*\{\s*scrollToTop\s*\(\s*\)\s*\}/.exec(branch)
  if (!elseTop) v.push('при отсутствии карточки возврат к списку не прокручивает к началу')
  if (cardDecl && centerScroll && cardDecl.index > centerScroll.index) {
    v.push('прокрутка к центру идёт до поиска карточки')
  }
  if (center && centerScroll && center.index > centerScroll.index) {
    v.push('прокрутка к центру идёт до расчёта её цели')
  }
  if (centerScroll && elseTop && !(centerScroll.index < elseTop.index)) {
    v.push('порядок веток прокрутки изменён')
  }

  const notifyRe = new RegExp(escapeRe(prop) + '\\?\\.\\(\\s*route\\.path\\s*\\)', 'g')
  const notifyMatches = [...branch.matchAll(notifyRe)]
  const propCount = (branch.match(new RegExp('\\b' + escapeRe(prop) + '\\b', 'g')) ?? []).length
  if (notifyMatches.length === 0) {
    v.push('возврат к списку не помечает переход обработанным для текущего пути (' + prop + '?.(route.path))')
  } else if (notifyMatches.length !== 1 || propCount !== 1) {
    v.push('пометка обработанного перехода должна быть ровно одна')
  } else {
    const notifyAt = notifyMatches[0].index ?? -1
    const afterCenter = centerScroll ? notifyAt > centerScroll.index : false
    const afterTop = elseTop ? notifyAt > elseTop.index : false
    if (!afterCenter || !afterTop) v.push('переход помечается обработанным до прокрутки')
  }
  return v
}

/** Ветка перехода к статье: фокус без прокрутки, без своего scrollToTop/scrollToY и без пометки возврата. */
function checkGrammarArticleBranch(source: string): string[] {
  const { shape, violations } = extractGrammarEffect(source)
  if (!shape) return violations
  const article = shape.article
  if (!/articleRef\.current\?\.focus\(\s*\{\s*preventScroll:\s*true\s*\}\s*\)/.test(article)) {
    violations.push('переход к статье не фокусирует статью без прокрутки (focus({ preventScroll: true }))')
  }
  if (/\bscrollToTop\s*\(|\bscrollToY\s*\(/.test(article)) {
    violations.push('ветка статьи не должна сама прокручивать (один вызов на переход)')
  }
  if (new RegExp('\\b' + escapeRe(shape.prop) + '\\b').test(article)) {
    violations.push('переход к статье не должен помечаться как обработанный')
  }
  return violations
}

const FIXED_EFFECT =
  "useEffect(() => { const prev = prevSelected.current; if (prev === selectedId) return; prevSelected.current = selectedId; if (selectedId) { articleRef.current?.focus({ preventScroll: true }) } else if (prev) { listRef.current?.focus({ preventScroll: true }); const card = document.getElementById('grammar-' + prev); if (card) { const rect = card.getBoundingClientRect(); const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2; scrollToY(Math.max(0, top)) } else { scrollToTop() } onRouteScrollHandled?.(route.path) } }, [selectedId, onRouteScrollHandled])"

const FIXED_HOOK =
  'export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled): void { useEffect(() => { const handled = routeScrollHandled.current === routePath; routeScrollHandled.current = null; if (!handled) scrollToTop() }, [routePath, routeScrollHandled]) }'

/** Минимальный исходник GrammarPage для синтетических форм эффекта. */
function grammarSource(effect: string): string {
  return [
    'export function GrammarPage({ onRouteScrollHandled }: { onRouteScrollHandled?: (path: string) => void }) {',
    '  const selectedId = selected ? selected.id : null',
    '  const prevSelected = useRef<string | null>(selectedId)',
    '  const articleRef = useRef<HTMLElement>(null)',
    '  const listRef = useRef<HTMLDivElement>(null)',
    '  ' + effect,
    '  return <div />',
    '}',
  ].join('\n')
}

const FIXED_GRAMMAR = grammarSource(FIXED_EFFECT)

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
    const prop = grammarPropName(GRAMMAR)
    expect(prop).not.toBeNull()
    expect(checkRouteScrollHook(APP)).toEqual([])
    expect(checkAppWiring(APP, prop as string)).toEqual([])
    const app = flat(stripComments(APP))
    expect(app).toContain('const routeScrollHandled = useRef<string | null>(null)')
    expect(app).toContain('useRouteScroll(route.path, routeScrollHandled)')
    expect(app).toContain('<GrammarPage ' + (prop as string) + '={')
  })

  it('App без вызова useRouteScroll (старая форма с эффектом в теле) — нарушение', () => {
    const old =
      'function App() { const routeScrollHandled = useRef(false); const markRouteScrollHandled = useCallback(() => { routeScrollHandled.current = true }, []); useEffect(() => { if (routeScrollHandled.current) { routeScrollHandled.current = false; return } scrollToTop() }, [route.path]); return <GrammarPage onRouteScrollHandled={markRouteScrollHandled} /> }'
    expect(checkAppWiring(old, 'onRouteScrollHandled').length).toBeGreaterThan(0)
  })

  it('App без стабильного маркера или без передачи маркера в GrammarPage — нарушение', () => {
    const noStable =
      'function App() { const routeScrollHandled = useRef<string | null>(null); const markRouteScrollHandled = useCallback((path: string) => { routeScrollHandled.current = path }, [route.path]); useRouteScroll(route.path, routeScrollHandled); return <GrammarPage onRouteScrollHandled={markRouteScrollHandled} /> }'
    expect(checkAppWiring(noStable, 'onRouteScrollHandled').length).toBeGreaterThan(0)
    const notWired =
      'function App() { const routeScrollHandled = useRef<string | null>(null); const markRouteScrollHandled = useCallback((path: string) => { routeScrollHandled.current = path }, []); useRouteScroll(route.path, routeScrollHandled); return <GrammarPage /> }'
    expect(checkAppWiring(notWired, 'onRouteScrollHandled').length).toBeGreaterThan(0)
    const wrongProp =
      'function App() { const routeScrollHandled = useRef<string | null>(null); const markRouteScrollHandled = useCallback((path: string) => { routeScrollHandled.current = path }, []); useRouteScroll(route.path, routeScrollHandled); return <GrammarPage onOther={markRouteScrollHandled} /> }'
    expect(checkAppWiring(wrongProp, 'onRouteScrollHandled').length).toBeGreaterThan(0)
  })

  it('безобидное переименование маркера (markRouteScrollHandled → markHandled) в App.tsx — зелёное (L1)', () => {
    const prop = grammarPropName(GRAMMAR) as string
    const app = flat(stripComments(APP))
    const anchor = '<GrammarPage ' + prop + '={'
    const at = app.indexOf(anchor)
    expect(at).toBeGreaterThanOrEqual(0)
    const rest = app.slice(at + anchor.length)
    const marker = rest.slice(0, rest.indexOf('}'))
    expect(marker.length).toBeGreaterThan(0)
    const target = marker === 'markRouteScrollHandled' ? 'markHandled' : marker + 'Next'
    const renamed = APP.split(marker).join(target)
    expect(renamed).not.toBe(APP)
    expect(checkRouteScrollHook(renamed)).toEqual([])
    expect(checkAppWiring(renamed, prop)).toEqual([])
  })
})

describe('стража W13-08 / W14-01: GrammarPage центрирует карточку и помечает возврат обработанным', () => {
  it('ветка возврата без пометки (до-фиксовая) — нарушение', () => {
    const old =
      "useEffect(() => { const prev = prevSelected.current; if (prev === selectedId) return; prevSelected.current = selectedId; if (selectedId) { scrollToTop() } else if (prev) { const card = document.getElementById('grammar-' + prev); if (card) scrollIntoViewInstant(card); else scrollToTop() } }, [selectedId, onRouteScrollHandled])"
    expect(checkGrammarReturnBranch(grammarSource(old)).length).toBeGreaterThan(0)
  })

  it('исправленная форма эффекта — зелёная', () => {
    expect(checkGrammarReturnBranch(FIXED_GRAMMAR)).toEqual([])
    expect(checkGrammarArticleBranch(FIXED_GRAMMAR)).toEqual([])
  })

  it('L2: без обновления ref перед веткой (удалена строка prevSelected.current = selectedId) — нарушение', () => {
    const removed = FIXED_EFFECT.replace('prevSelected.current = selectedId; ', '')
    expect(removed).not.toBe(FIXED_EFFECT)
    expect(checkGrammarReturnBranch(grammarSource(removed)).length).toBeGreaterThan(0)
  })

  it('L2: ref обновляется не выбранным разделом (= prev / = null) — нарушение', () => {
    const prevValue = FIXED_EFFECT.replace('prevSelected.current = selectedId;', 'prevSelected.current = prev;')
    expect(checkGrammarReturnBranch(grammarSource(prevValue)).length).toBeGreaterThan(0)
    const nullValue = FIXED_EFFECT.replace('prevSelected.current = selectedId;', 'prevSelected.current = null;')
    expect(checkGrammarReturnBranch(grammarSource(nullValue)).length).toBeGreaterThan(0)
  })

  it('L2: присваивание перенесено после ветки возврата — нарушение', () => {
    const moved = FIXED_EFFECT.replace('prevSelected.current = selectedId; ', '').replace(
      'onRouteScrollHandled?.(route.path) } }, [selectedId',
      'onRouteScrollHandled?.(route.path) } prevSelected.current = selectedId }, [selectedId',
    )
    expect(moved).not.toBe(FIXED_EFFECT)
    expect(checkGrammarReturnBranch(grammarSource(moved)).length).toBeGreaterThan(0)
  })

  it('L2: присваивание до раннего выхода — нарушение', () => {
    const early = FIXED_EFFECT.replace(
      'const prev = prevSelected.current; if (prev === selectedId) return; prevSelected.current = selectedId;',
      'const prev = prevSelected.current; prevSelected.current = selectedId; if (prev === selectedId) return;',
    )
    expect(early).not.toBe(FIXED_EFFECT)
    expect(checkGrammarReturnBranch(grammarSource(early)).length).toBeGreaterThan(0)
  })

  it('пометка перехода до прокрутки к центру — нарушение', () => {
    const early = FIXED_EFFECT.replace(
      'scrollToY(Math.max(0, top)) } else { scrollToTop() } onRouteScrollHandled?.(route.path)',
      'onRouteScrollHandled?.(route.path); scrollToY(Math.max(0, top)) } else { scrollToTop() }',
    )
    expect(checkGrammarReturnBranch(grammarSource(early)).length).toBeGreaterThan(0)
  })

  it('цель прокрутки не центр карточки — нарушение', () => {
    const wrongCenter = FIXED_EFFECT.replace('rect.height / 2', 'rect.height / 3')
    expect(checkGrammarReturnBranch(grammarSource(wrongCenter)).length).toBeGreaterThan(0)
  })

  it('нет запасного scrollToTop() при отсутствии карточки — нарушение', () => {
    const noFallback = FIXED_EFFECT.replace('} else { scrollToTop() }', '}')
    expect(checkGrammarReturnBranch(grammarSource(noFallback)).length).toBeGreaterThan(0)
  })

  it('пометка переходом без пути (старый вызов onRouteScrollHandled?.()) — нарушение', () => {
    const noPath = FIXED_EFFECT.replace('onRouteScrollHandled?.(route.path)', 'onRouteScrollHandled?.()')
    expect(checkGrammarReturnBranch(grammarSource(noPath)).length).toBeGreaterThan(0)
  })

  it('Grammar.tsx: возврат к списку прокручивает к центру карточки/началу и затем сообщает App путь', () => {
    expect(checkGrammarReturnBranch(GRAMMAR)).toEqual([])
  })

  it('безобидное переименование локальных (top → targetY, rect → box) — зелёное (L3)', () => {
    expect(checkGrammarReturnBranch(FIXED_GRAMMAR)).toEqual([])
    const renamed = FIXED_EFFECT.replace(/(?<!\.)\btop\b/g, 'targetY').replace(/\brect\b/g, 'box')
    expect(checkGrammarReturnBranch(grammarSource(renamed))).toEqual([])
    const renamedReal = GRAMMAR.replace(/const top =/, 'const targetY =').replace(
      /scrollToY\(Math\.max\(0, top\)\)/,
      'scrollToY(Math.max(0, targetY))',
    )
    expect(checkGrammarReturnBranch(renamedReal)).toEqual([])
  })

  it('безобидные переименования prev → previous, selectedId → chosenId, prevSelected → lastSelected — зелёные (L1)', () => {
    const renamedSynthetic = grammarSource(FIXED_EFFECT)
      .replace(/\bselectedId\b/g, 'chosenId')
      .replace(/\bprevSelected\b/g, 'lastSelected')
      .replace(/\bprev\b/g, 'previous')
    expect(renamedSynthetic).not.toBe(FIXED_GRAMMAR)
    expect(checkGrammarReturnBranch(renamedSynthetic)).toEqual([])
    expect(checkGrammarArticleBranch(renamedSynthetic)).toEqual([])
    const renamedReal = GRAMMAR.replace(/\bselectedId\b/g, 'chosenId')
      .replace(/\bprevSelected\b/g, 'lastSelected')
      .replace(/\bprev\b/g, 'previous')
    expect(renamedReal).not.toBe(GRAMMAR)
    expect(checkGrammarReturnBranch(renamedReal)).toEqual([])
    expect(checkGrammarArticleBranch(renamedReal)).toEqual([])
  })

  it('переход к статье: фокус без прокрутки, без своего scrollToTop() и без пометки возврата (один вызов на переход)', () => {
    const shape = extractGrammarEffect(GRAMMAR).shape
    expect(shape).not.toBeNull()
    expect(shape?.article).toContain('articleRef.current?.focus({ preventScroll: true })')
    expect(shape?.article).not.toContain('scrollToTop')
    expect(shape?.article).not.toContain('scrollToY')
    expect(shape?.article).not.toContain('onRouteScrollHandled')
    expect(checkGrammarArticleBranch(GRAMMAR)).toEqual([])
  })
})
