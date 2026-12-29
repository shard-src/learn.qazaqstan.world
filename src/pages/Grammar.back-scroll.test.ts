// Стража W13-08 (F1): возврат из статьи грамматики к списку центрирует карточку раздела.
// Раньше эффект App.tsx по [route.path] безусловно вызывал scrollToTop() и выполнялся после
// дочернего эффекта GrammarPage, обнуляя прокрутку к карточке в том же тике. Теперь GrammarPage
// при возврате к списку сама прокручивает (к центру карточки или к началу, если карточки нет)
// и помечает переход обработанным, а эффект маршрута в App.tsx в этом случае не прокручивает.
// Тест разбирает реальные исходники App.tsx и Grammar.tsx без привязки к форматированию
// и отдельно проверяет, что до-фиксовая форма (безусловный scrollToTop()) даёт нарушения.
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

/** Тело эффекта App.tsx по [route.path] (без комментариев, в одну строку). */
function appRouteEffect(source: string): string | null {
  const code = flat(stripComments(source))
  const endMarker = '}, [route.path])'
  const end = code.lastIndexOf(endMarker)
  if (end < 0) return null
  const startMarker = 'useEffect(() => {'
  const start = code.lastIndexOf(startMarker, end)
  if (start < 0) return null
  return code.slice(start + startMarker.length, end).trim()
}

/**
 * Эффект маршрута не должен прокручивать безусловно: обработанный возврат к списку
 * (GrammarPage уже прокрутила к карточке или к началу) пропускается по флагу routeScrollHandled.
 */
function checkAppRouteEffect(source: string): string[] {
  const body = appRouteEffect(source)
  if (body === null) return ['не найден useEffect по [route.path]']
  const violations: string[] = []
  if (!body.includes('scrollToTop()')) violations.push('нет scrollToTop() для остальных переходов')
  const guard = /if \(routeScrollHandled\.current\) \{ routeScrollHandled\.current = false;? return;? \} scrollToTop\(\);?/.exec(body)
  if (!guard) violations.push('scrollToTop() вызывается безусловно, без пропуска обработанного возврата: ' + body)
  return violations
}

/** Тело эффекта GrammarPage по [selectedId, onRouteScrollHandled]. */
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
  const scrollAt = branch.indexOf('const card = document.getElementById(\'grammar-\' + prev)')
  const centerAt = branch.indexOf('scrollToY(Math.max(0, top))')
  const topAt = branch.indexOf('} else { scrollToTop() }')
  if (scrollAt < 0 || centerAt < 0) violations.push('возврат к списку не прокручивает к центру карточки')
  if (topAt < 0) violations.push('при отсутствии карточки возврат к списку не прокручивает к началу')
  if (centerAt >= 0 && topAt >= 0 && !(centerAt < topAt)) violations.push('порядок веток прокрутки изменён')
  if (centerAt >= 0 && !branch.slice(0, centerAt).includes('rect.top + rect.height / 2 - window.innerHeight / 2')) {
    violations.push('цель прокрутки не равна центру карточки в центре вьюпорта')
  }
  const notifyAt = branch.indexOf('onRouteScrollHandled?.()')
  if (notifyAt < 0) violations.push('возврат к списку не помечает переход обработанным')
  else if (notifyAt < centerAt || notifyAt < topAt) violations.push('переход помечается обработанным до прокрутки')
  if ((branch.match(/onRouteScrollHandled\?\.\(\)/g) ?? []).length !== 1) {
    violations.push('пометка обработанного перехода должна быть ровно одна')
  }
  return violations
}

describe('стража W13-08: эффект маршрута App.tsx пропускает возврат из статьи грамматики', () => {
  it('до-фиксовая форма (безусловный scrollToTop() по [route.path]) — нарушение', () => {
    const old = 'function App() { useEffect(() => { scrollToTop() }, [route.path]) }'
    expect(checkAppRouteEffect(old).length).toBeGreaterThan(0)
  })

  it('scrollToTop() без защиты флагом в реальном эффекте ловится', () => {
    const mutated = 'function App() { const x = 1; useEffect(() => { scrollToTop() }, [route.path]) }'
    expect(appRouteEffect(mutated)).toBe('scrollToTop()')
    expect(checkAppRouteEffect(mutated).length).toBeGreaterThan(0)
  })

  it('исправленная форма: флаг сбрасывается, затем scrollToTop() для остальных переходов', () => {
    const fixed =
      'useEffect(() => { if (routeScrollHandled.current) { routeScrollHandled.current = false; return; } scrollToTop() }, [route.path])'
    expect(checkAppRouteEffect(fixed)).toEqual([])
  })

  it('App.tsx: эффект [route.path] под охраной routeScrollHandled, флаг ставит GrammarPage', () => {
    expect(checkAppRouteEffect(APP)).toEqual([])
    const app = flat(stripComments(APP))
    expect(app).toContain('const routeScrollHandled = useRef(false)')
    expect(app).toContain('const markRouteScrollHandled = useCallback(() => { routeScrollHandled.current = true }, [])')
    expect(app).toContain('<GrammarPage onRouteScrollHandled={markRouteScrollHandled} />')
  })
})

describe('стража W13-08: GrammarPage центрирует карточку и помечает возврат обработанным', () => {
  it('ветка возврата без пометки (до-фиксовая) — нарушение', () => {
    const old =
      'useEffect(() => { const prev = prevSelected.current; if (prev === selectedId) return; if (selectedId) { scrollToTop() } else if (prev) { const card = document.getElementById(\'grammar-\' + prev); if (card) scrollIntoViewInstant(card); else scrollToTop() } }, [selectedId, onRouteScrollHandled])'
    expect(checkGrammarReturnBranch(old).length).toBeGreaterThan(0)
  })

  it('Grammar.tsx: возврат к списку прокручивает к центру карточки/началу и затем сообщает App', () => {
    expect(checkGrammarReturnBranch(GRAMMAR)).toEqual([])
  })

  it('переход к статье по-прежнему начинается с начала и не помечается как возврат к списку', () => {
    const body = grammarEffectBody(GRAMMAR)
    expect(body).not.toBeNull()
    const articleBranch = (body as string).slice(
      (body as string).indexOf('if (selectedId) {'),
      (body as string).indexOf('} else if (prev) {'),
    )
    expect(articleBranch).toContain('articleRef.current?.focus({ preventScroll: true })')
    expect(articleBranch).toContain('scrollToTop()')
    expect(articleBranch).not.toContain('onRouteScrollHandled')
  })
})
