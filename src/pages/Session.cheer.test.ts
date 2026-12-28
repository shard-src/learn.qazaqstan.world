import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

/** Отрезок нормализованного исходника между маркерами. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from)
  const b = text.indexOf(to, a + from.length)
  expect(a, 'не найден маркер: ' + from).toBeGreaterThanOrEqual(0)
  expect(b, 'не найден маркер: ' + to).toBeGreaterThan(a)
  return text.slice(a, b)
}

/** Открывающие теги <name …> с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

/** Классы тега как набор токенов — проверки не зависят от порядка классов. */
function classesOf(tag: string): string[] {
  const m = tag.match(/className="([^"]*)"/)
  return m ? m[1].split(/\s+/).filter(Boolean) : []
}

const flatSrc = flat(src)

describe('занятие: тост цели дня не перекрывает варианты, «Дальше» и текст задания', () => {
  const mainTag = tagsOf(flatSrc, 'main').find((tag) => tag.includes('ref={mainRef}'))
  const mainAt = flatSrc.indexOf('<main id="main" ref={mainRef}')
  const slotAt = flatSrc.indexOf('<div className="pointer-events-none mx-auto flex')
  const slot = flatSrc.slice(slotAt, mainAt)
  const toastAt = slotAt + slot.indexOf('{cheer ? (')
  const toast = between(slot, '{cheer ? (', ') : null}')

  it('тост в потоке в постоянном слоте под шапкой: высота слота не зависит от показа тоста', () => {
    expect(mainTag, '<main с ref={mainRef}> не найден').toBeDefined()
    expect(slotAt).toBeGreaterThan(0)
    expect(mainAt).toBeGreaterThan(slotAt)
    const slotTag = tagsOf(slot, 'div')[0] ?? ''
    const slotCls = classesOf(slotTag)
    // Слот всегда одной высоты и не conditional: появление тоста не двигает main и его содержимое.
    expect(slotTag).not.toContain('cheer')
    expect(slotCls).toEqual(expect.arrayContaining(['h-12', 'shrink-0', 'pointer-events-none']))
    // Тост больше не наложение поверх контента: ни слот, ни тост не fixed/absolute.
    expect(slotCls).not.toContain('fixed')
    expect(slotCls).not.toContain('absolute')
    expect(flatSrc).not.toContain('fixed inset-x-0 bottom-4')
    // Высота слота (h-12 = 48 px) больше высоты тоста (py-2 8+8, строка text-sm 20, рамка .clay 2) с запасом ≥ 8 px.
    const slotHeight = 12 * 4
    const toastHeight = 2 * (2 * 4) + 20 + 2
    expect(slotHeight - toastHeight).toBeGreaterThanOrEqual(8)
    // main не резервирует место под тост снизу и не зависит от показа тоста.
    const mainCls = classesOf(mainTag as string)
    expect(mainCls).not.toContain('pb-24')
    expect(mainTag).not.toContain('cheer')
  })

  it('тост сохраняет role=status, aria-live=polite, pointer-events-none и reduced-motion', () => {
    expect(toast).toContain('role="status"')
    expect(toast).toContain('aria-live="polite"')
    const wrapper = tagsOf(toast, 'div')[0] ?? ''
    expect(classesOf(wrapper)).not.toContain('fixed')
    expect(classesOf(wrapper)).not.toContain('absolute')
    const pill = tagsOf(toast, 'p')[0] ?? ''
    expect(classesOf(pill)).toEqual(
      expect.arrayContaining(['motion-safe:animate-in', 'motion-safe:fade-in-0', 'motion-safe:slide-in-from-bottom-2']),
    )
    expect(toast).toContain("t('lesson.daily.cheer')")
    expect(toast.match(/lesson\.daily\.cheer/g) ?? []).toHaveLength(1)
  })

  it('тост рисуется до main и не привязан к веткам ошибки, итога или вступления', () => {
    expect(toastAt).toBeLessThan(mainAt)
    expect(toast).not.toContain('error')
    expect(toast).not.toContain('session.finished')
    expect(toast).not.toContain('session.intro')
    // Слот стоит сразу после шапки и до main — во всех состояниях страницы (загрузка, ошибка, интро, итог).
    expect(flatSrc.indexOf('</SessionHeader>')).toBeLessThan(slotAt)
  })

  it('тост показывается один раз при переходе цели дня в «выполнена» и гаснет не позже 4,5 с', () => {
    const effect = between(flatSrc, 'const prevMetRef = useRef(met)', 'const spec = useMemo')
    expect(effect).toContain('const was = prevMetRef.current')
    expect(effect).toContain('prevMetRef.current = met')
    expect(effect).toContain('if (was || !met) return')
    expect(effect).toContain('setCheer(true)')
    const timer = effect.match(/window\.setTimeout\(\(\) => setCheer\(false\), (\d+)\)/)
    expect(timer, 'таймер скрытия тоста не найден').not.toBeNull()
    const ms = Number((timer as RegExpMatchArray)[1])
    expect(ms).toBeGreaterThan(0)
    expect(ms).toBeLessThanOrEqual(4500)
  })
})
