import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Страховка тоста цели дня в LevelTest: тост живёт в постоянном слоте в потоке под шапкой
// (как в Session.tsx, PR #109), а не в fixed-оверлее поверх кнопок. Проверяется разметка
// исходника без DOM: слот не условный, тост с role="status" рендерится внутри слота,
// старый fixed-оверлей не вернулся, а main освободил верхний отступ под слот.
const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

/** Текст без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

function classTokens(value: string): string[] {
  return value.split(/\s+/).filter(Boolean)
}

/** Классы из атрибута className тега (или пустой список). */
function classesOfTag(tag: string): string[] {
  const match = /\bclassName="([^"]*)"/.exec(tag)
  return match ? classTokens(match[1] ?? '') : []
}

/** Инлайновый style в JSX-теге: обходит проверки классов раскладки, поэтому запрещён (fail closed). */
function hasInlineStyle(tag: string): boolean {
  return /\bstyle\s*=/.test(tag)
}

/**
 * Произвольные свойства и CSS-переменные в классах (квадратные скобки со свойством и значением)
 * с любыми префиксами и важностью; обходят именованные утилиты и потому запрещены.
 */
function arbitraryClasses(classes: string[]): string[] {
  return classes.filter((c) => /\[[^\]]*:[^\]]*\]/.test(c))
}

/** Все открывающие теги элемента с данным именем в исходнике. */
function tagsOf(name: string, source = src): string[] {
  return source.match(new RegExp('<' + name + '\\b[^>]*>', 'g')) ?? []
}

/** Ближайший открывающий тег перед позицией атрибута в исходнике. */
function tagAt(source: string, at: number): string {
  const start = source.lastIndexOf('<', at)
  const end = source.indexOf('>', at)
  return start >= 0 && end >= 0 ? source.slice(start, end + 1) : ''
}

/** Исходник без JSX-комментариев и пробелов: между узлами не должно быть обёрток. */
function bare(source: string): string {
  return source.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\s+/g, '')
}

/** Постоянный слот тоста: div с h-12, shrink-0 и pointer-events-none. */
function slotOf(source = src): { start: number; openEnd: number; end: number; tag: string } {
  const re = /<div\b[^>]*>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source))) {
    const cls = classesOfTag(match[0])
    if (cls.includes('h-12') && cls.includes('shrink-0') && cls.includes('pointer-events-none')) {
      const start = match.index
      const mainAt = source.indexOf('<main id="main"', start)
      expect(mainAt, 'main не найден после слота тоста').toBeGreaterThan(start)
      const end = source.lastIndexOf('</div>', mainAt)
      expect(end, 'закрывающий тег слота тоста не найден').toBeGreaterThan(match.index + match[0].length)
      return { start, openEnd: start + match[0].length, end, tag: match[0] }
    }
  }
  throw new Error('постоянный слот тоста (h-12 shrink-0 pointer-events-none) не найден')
}

describe('LevelTest: тост цели дня в постоянном слоте под шапкой, без fixed-оверлея', () => {
  it('слот зарезервирован всегда: стоит сразу после шапки и до main, вне условия, h-12 / shrink-0 / pointer-events-none', () => {
    const slot = slotOf()
    const slotCls = classesOfTag(slot.tag)
    expect(slotCls).not.toContain('fixed')
    expect(slotCls).not.toContain('absolute')
    expect(arbitraryClasses(slotCls), 'слот не должен использовать произвольные CSS-свойства').toEqual([])
    expect(hasInlineStyle(slot.tag), 'слот не должен задавать инлайновый style').toBe(false)
    // Инлайновый style в любом теге слота и тоста (включая вложенные) обходит классы раскладки.
    const slotMarkup = src.slice(slot.start, slot.end + '</div>'.length)
    expect(hasInlineStyle(slotMarkup), 'в слоте тоста не должно быть инлайновых стилей').toBe(false)
    expect(slotCls).toEqual(
      expect.arrayContaining(['h-12', 'shrink-0', 'pointer-events-none', 'w-full', 'max-w-3xl', 'mx-auto', 'items-center', 'justify-center']),
    )

    // Слот идёт после шапки и до main; между ними нет других обёрток и условий.
    const header = src.indexOf('/>', src.indexOf('<TestHeader')) + '/>'.length
    expect(header, 'шапка TestHeader не найдена').toBeGreaterThanOrEqual(0)
    expect(header, 'слот должен идти после шапки').toBeLessThan(slot.start)
    expect(bare(src.slice(header, slot.start)), 'между шапкой и слотом не должно быть условий/обёрток').toBe('')

    const mainAt = src.indexOf('<main id="main"', slot.end)
    expect(mainAt, 'main не найден').toBeGreaterThan(slot.end)
    expect(bare(src.slice(slot.end + '</div>'.length, mainAt)), 'между слотом и main не должно быть условий/обёрток').toBe('')

    // Условие {cheer ? ...} живёт внутри слота и прячет только тост: сам слот постоянный.
    const inside = flat(src.slice(slot.openEnd, slot.end))
    expect(inside.startsWith('{cheer ? (')).toBe(true)
    expect(inside.endsWith(') : null}')).toBe(true)
    expect(inside).toContain("t('lesson.daily.cheer')")
    expect((src.match(/lesson\.daily\.cheer/g) ?? []).length, 'ключ тоста должен использоваться ровно один раз').toBe(1)
  })

  it('тост в слоте: role="status", aria-live="polite", Flame, плашка clay rounded-full с motion-safe анимацией', () => {
    const slot = slotOf()
    const inside = src.slice(slot.openEnd, slot.end)

    // Тост с role="status" находится внутри слота и не является fixed/absolute оверлеем.
    const roleAt = inside.indexOf('role="status"')
    expect(roleAt, 'у тоста нет role="status"').toBeGreaterThanOrEqual(0)
    expect(inside.match(/role="status"/g) ?? []).toHaveLength(1)
    expect(inside).toContain('aria-live="polite"')
    const statusTag = tagAt(inside, roleAt)
    const statusCls = classesOfTag(statusTag)
    expect(statusCls).not.toContain('fixed')
    expect(statusCls).not.toContain('absolute')
    expect(statusCls).not.toContain('bottom-4')
    expect(arbitraryClasses(statusCls), 'тост не должен использовать произвольные CSS-свойства').toEqual([])
    expect(hasInlineStyle(statusTag), 'тост не должен задавать инлайновый style').toBe(false)

    // Иконка Flame и текст тоста из i18n.
    expect(inside).toMatch(/<Flame\b[^>]*className="size-4 text-gold"[^>]*aria-hidden="true"[^>]*\/>/)
    expect(inside).toContain("t('lesson.daily.cheer')")

    // Плашка: те же классы, что в Session.tsx; анимация только при разрешённом движении.
    const pillTag = tagsOf('p', inside).find((tag) => classesOfTag(tag).includes('clay')) ?? ''
    expect(pillTag, 'плашка тоста (p.clay) не найдена').not.toBe('')
    const pillCls = classesOfTag(pillTag)
    expect(arbitraryClasses(pillCls), 'плашка не должна использовать произвольные CSS-свойства').toEqual([])
    expect(hasInlineStyle(pillTag), 'плашка не должна задавать инлайновый style').toBe(false)
    expect(pillCls).toEqual(
      expect.arrayContaining(['clay', 'flex', 'items-center', 'gap-2', 'rounded-full', 'px-4', 'py-2', 'text-sm']),
    )
    const j = (...parts: string[]): string => parts.join('-')
    const motionUtilities = [j('animate', 'in'), j('fade', 'in', '0'), j('slide', 'in', 'from', 'bottom', '2')]
    expect(pillCls).toEqual(expect.arrayContaining(motionUtilities.map((name) => 'motion-safe:' + name)))
    for (const bareName of motionUtilities) expect(pillCls).not.toContain(bareName)
  })

  it('старого fixed-оверлея тоста нет, а main освободил верхний отступ под слот', () => {
    // Ни один тег с role="status" не лежит поверх страницы.
    for (const tag of tagsOf('div')) {
      if (!tag.includes('role="status"')) continue
      const cls = classesOfTag(tag)
      expect(cls, 'роль status не должна быть у fixed/absolute оверлея: ' + tag).not.toContain('fixed')
      expect(cls, 'роль status не должна быть у fixed/absolute оверлея: ' + tag).not.toContain('absolute')
      expect(cls).not.toEqual(expect.arrayContaining(['inset-x-0', 'bottom-4']))
      expect(arbitraryClasses(cls), 'роль status не должна использовать произвольные CSS-свойства: ' + tag).toEqual([])
      expect(hasInlineStyle(tag), 'роль status не должна задавать инлайновый style: ' + tag).toBe(false)
    }
    // Полосы старого оверлея нет ни у одного элемента.
    expect(flat(src)).not.toContain('pointer-events-none fixed inset-x-0 bottom-4')
    for (const tag of tagsOf('div')) {
      const cls = classesOfTag(tag)
      expect(cls.includes('fixed') && cls.includes('inset-x-0') && cls.includes('bottom-4')).toBe(false)
    }

    // Верхний отступ main убран (остался только нижний, pb-6), чтобы слот занимал место под шапкой.
    const mainAt = src.indexOf('<main id="main"', slotOf().end)
    const mainTagEnd = src.indexOf('>', mainAt)
    const mainTag = mainAt >= 0 && mainTagEnd > mainAt ? src.slice(mainAt, mainTagEnd + 1) : ''
    expect(mainTag, 'main не найден').not.toBe('')
    const mainCls = classesOfTag(mainTag)
    expect(mainCls).toContain('pb-6')
    expect(arbitraryClasses(mainCls), 'main не должен использовать произвольные CSS-свойства').toEqual([])
    expect(hasInlineStyle(mainTag), 'main не должен задавать инлайновый style').toBe(false)
    // Токен собирается из частей, чтобы Tailwind-скан не видел его в тесте и не плодил мёртвое правило.
    const verticalPadding = ['py', '6'].join('-')
    expect(mainCls).not.toContain(verticalPadding)
  })
})
