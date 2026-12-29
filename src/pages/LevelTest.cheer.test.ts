import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Страховка тоста цели дня в LevelTest: тост живёт в постоянном слоте в потоке под шапкой
// (как в Session.tsx, PR #109), а не в fixed-оверлее поверх кнопок.
// Проверяется разметка исходника без DOM, и охраняемая зона (слот с тостом: сам слот, блок
// role="status", плашка и иконка Flame) проверяется на allowlist-контракте:
// - любой токен класса вне документированного allowlist роли — нарушение: без префикса,
//   с вариантным префиксом, важностью, произвольным значением или свойством (fail closed);
// - инлайновый style в любом теге слота и тоста запрещён;
// - атрибуты hidden, inert и aria-hidden="true" запрещены (aria-hidden базовый только у Flame),
//   лишние элементы внутри слота запрещены;
// - корневая обёртка страницы (предок слота) на allowlist по позиции и тегу: только точные
//   токены flex, min-h-dvh, flex-col и только атрибут className; любой неизвестный токен (в том
//   числе вариантный, с маркером важности, произвольным значением и дубль), пропуск токена,
//   любой другой атрибут (style, hidden, inert, aria-hidden в любом регистре, data-*, id) —
//   нарушение; выше корневой обёртки в исходнике предков нет (App.tsx монтирует focused-страницы
//   без AppShell, а div#root и body из index.html без классов и вне исходника — ограничение
//   области, описано в отчёте);
// - сам слот постоянный, стоит после шапки и до main, вне условия; старый fixed-оверлей не вернулся.
// Allowlist собран с реальных исходников страницы.
const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

/** Текст без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

/**
 * HTML делит атрибут class только по ASCII whitespace (U+0020, U+0009, U+000A, U+000C, U+000D).
 * JS \s дополнительно режет U+000B, U+00A0, U+FEFF, U+2028, U+2029, U+2009, U+3000 и т.п.: для
 * браузера это один класс (утилиты не применены), поэтому токены — только по ASCII whitespace.
 */
const ASCII_WS = /[ \t\n\f\r]+/

function classTokens(value: string): string[] {
  return value.split(ASCII_WS).filter(Boolean)
}

/** Классы из атрибута className тега (или пустой список). */
function classesOfTag(tag: string): string[] {
  const match = /\bclassName="([^"]*)"/.exec(tag)
  return match ? classTokens(match[1] ?? '') : []
}

/** Карта атрибутов JSX-тега: имя → сырое значение (строка, выражение или пусто для boolean-атрибута). */
function attrMap(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*([^}]*)\}))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrText))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''
  return attrs
}

function isTruthyAttr(value: string | undefined): boolean {
  if (value === undefined) return false
  const clean = value.trim().replace(/^\{|\}$/g, '').trim().toLowerCase()
  return clean !== 'false' && clean !== '0'
}

function isAriaHiddenTrue(value: string | undefined): boolean {
  if (value === undefined) return false
  const clean = value.trim().replace(/^\{|\}$/g, '').trim().toLowerCase()
  return clean === '' || clean === 'true'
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

/** Allowlist ролей охраняемой зоны: элемент → токены и обязательные токены. */
interface RoleSpec {
  tokens: string[]
  required: string[]
  /** Разрешён ли базовый aria-hidden="true" (иконка Flame). */
  ariaHidden?: boolean
}

const CHEER_ROLES: Record<string, RoleSpec> = {
  slot: {
    tokens: ['pointer-events-none', 'mx-auto', 'flex', 'h-12', 'w-full', 'max-w-3xl', 'shrink-0', 'items-center', 'justify-center', 'px-4', 'sm:px-6'],
    required: ['pointer-events-none', 'mx-auto', 'flex', 'h-12', 'w-full', 'max-w-3xl', 'shrink-0', 'items-center', 'justify-center', 'px-4', 'sm:px-6'],
  },
  status: { tokens: ['flex', 'justify-center'], required: ['flex', 'justify-center'] },
  pill: {
    tokens: [
      'clay',
      'flex',
      'items-center',
      'gap-2',
      'rounded-full',
      'px-4',
      'py-2',
      'text-sm',
      'motion-safe:animate-in',
      'motion-safe:fade-in-0',
      'motion-safe:slide-in-from-bottom-2',
    ],
    required: [
      'clay',
      'flex',
      'items-center',
      'gap-2',
      'rounded-full',
      'px-4',
      'py-2',
      'text-sm',
      'motion-safe:animate-in',
      'motion-safe:fade-in-0',
      'motion-safe:slide-in-from-bottom-2',
    ],
  },
  flame: { tokens: ['size-4', 'text-gold'], required: ['size-4', 'text-gold'], ariaHidden: true },
}

const EXPECTED_CHEER_COUNTS: Record<string, number> = { slot: 1, status: 1, pill: 1, flame: 1 }

interface CheerTag {
  name: string
  raw: string
  attrs: Record<string, string>
  tokens: string[]
}

/**
 * Аудит слота с тостом: теги слота и его поддерева разбираются как JSX-открывающие теги,
 * роль определяется по смыслу (слот, блок role="status", плашка p с clay, иконка Flame).
 * Возвращает нарушения: посторонние элементы, токены вне allowlist, style, скрывающие атрибуты.
 */
function auditCheerSlot(source = src): string[] {
  const violations: string[] = []
  const slot = slotOf(source)
  const markup = source.slice(slot.start, slot.end + '</div>'.length)
  const tags: CheerTag[] = []
  const tagRe = /<([A-Za-z][\w.]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(markup))) {
    const attrs = attrMap(m[2])
    tags.push({ name: m[1], raw: m[0], attrs, tokens: classTokens(attrs['classname'] ?? '') })
  }
  const counts = new Map<string, number>()
  for (let i = 0; i < tags.length; i += 1) {
    const tag = tags[i]
    let role: string | null = null
    if (i === 0) role = 'slot'
    else if ((tag.attrs['role'] ?? '') === 'status') role = 'status'
    else if (tag.name === 'p' && tag.tokens.includes('clay')) role = 'pill'
    else if (tag.name === 'Flame') role = 'flame'
    const where = 'слот/тост <' + tag.name + '>'
    if (role === null) {
      violations.push(where + ': посторонний элемент внутри слота с тостом')
      continue
    }
    counts.set(role, (counts.get(role) ?? 0) + 1)
    const spec = CHEER_ROLES[role]
    const allowed = new Set(spec.tokens)
    const seenTokens = new Map<string, number>()
    for (const token of tag.tokens) {
      seenTokens.set(token, (seenTokens.get(token) ?? 0) + 1)
      if (!allowed.has(token)) violations.push(where + ' (' + role + '): токен вне allowlist: ' + token)
      else if ((seenTokens.get(token) ?? 0) > 1) violations.push(where + ' (' + role + '): дубль токена: ' + token)
    }
    for (const token of spec.required) {
      if (!tag.tokens.includes(token)) violations.push(where + ' (' + role + '): нет обязательного токена: ' + token)
    }
    if ('style' in tag.attrs || /\bstyle\s*=/.test(tag.raw)) {
      violations.push(where + ' (' + role + '): инлайновый style запрещён в слоте с тостом')
    }
    if (isTruthyAttr(tag.attrs['hidden'])) violations.push(where + ' (' + role + '): атрибут hidden')
    if (isTruthyAttr(tag.attrs['inert'])) violations.push(where + ' (' + role + '): атрибут inert')
    if (isAriaHiddenTrue(tag.attrs['aria-hidden']) && !(spec.ariaHidden ?? false)) {
      violations.push(where + ' (' + role + '): атрибут aria-hidden="true"')
    }
  }
  for (const [role, expected] of Object.entries(EXPECTED_CHEER_COUNTS)) {
    const got = counts.get(role) ?? 0
    if (got !== expected) violations.push('роль ' + role + ': ожидалось ' + expected + ', найдено ' + got)
  }
  return violations
}

/** Корневая обёртка страницы — предок слота (первый div после return, перед шапкой). */
function rootWrapper(source = src): { raw: string; attrs: Record<string, string>; tokens: string[] } {
  const m = /\n\s*(<div\b[^>]*>)\s*\n\s*<(?:header\b|TestHeader\b)/.exec(source)
  if (!m) throw new Error('корневая обёртка страницы перед шапкой не найдена')
  const raw = m[1]
  const attrText = /^<div\b([^>]*)>$/.exec(raw)?.[1] ?? ''
  const attrs = attrMap(attrText)
  return { raw, attrs, tokens: classTokens(attrs['classname'] ?? '') }
}

/**
 * Allowlist корневой обёртки страницы (предок слота), собран с реального исходника:
 * тег div, точный набор токенов flex min-h-dvh flex-col, единственный атрибут className.
 */
const ROOT_WRAPPER_ALLOWLIST = {
  tag: 'div',
  tokens: ['flex', 'min-h-dvh', 'flex-col'],
  attrs: ['classname'],
}

/**
 * Нарушения предка по allowlist-контракту (никакого денилиста): чужой тег, неизвестный токен
 * (в том числе вариантный, с важностью или произвольным значением), дубль токена, пропуск
 * обязательного токена, любой атрибут вне allowlist (style, hidden, inert, aria-hidden в любом
 * регистре, data-*, id и т.п.) — нарушение.
 */
function auditRootWrapper(source = src): string[] {
  const violations: string[] = []
  const wrapper = rootWrapper(source)
  const tagName = /^<([A-Za-z][\w.]*)\b/.exec(wrapper.raw)?.[1].toLowerCase()
  if (tagName !== ROOT_WRAPPER_ALLOWLIST.tag) {
    violations.push('предок: тег <' + (tagName ?? '?') + '>, ожидался <' + ROOT_WRAPPER_ALLOWLIST.tag + '>')
  }
  const counts = new Map<string, number>()
  for (const token of wrapper.tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
  for (const [token, count] of counts) {
    if (!ROOT_WRAPPER_ALLOWLIST.tokens.includes(token)) violations.push('предок: токен вне allowlist: ' + token)
    else if (count > 1) violations.push('предок: дубль токена: ' + token)
  }
  for (const token of ROOT_WRAPPER_ALLOWLIST.tokens) {
    if (!counts.has(token)) violations.push('предок: нет обязательного токена: ' + token)
  }
  for (const name of Object.keys(wrapper.attrs)) {
    const lower = name.toLowerCase()
    if (lower === 'hidden' || lower === 'inert' || lower === 'aria-hidden') {
      violations.push('предок: скрывающий атрибут ' + lower)
    } else if (!ROOT_WRAPPER_ALLOWLIST.attrs.includes(lower)) {
      violations.push('предок: атрибут вне allowlist: ' + lower)
    }
  }
  return violations
}

describe('LevelTest: тост цели дня в постоянном слоте под шапкой, без fixed-оверлея (allowlist-контракт)', () => {
  it('слот зарезервирован всегда: стоит сразу после шапки и до main, вне условия, обязательные токены на месте', () => {
    const slot = slotOf()
    const slotCls = classesOfTag(slot.tag)
    expect(slotCls).not.toContain('fixed')
    expect(slotCls).not.toContain('absolute')
    expect(hasStyle(slot.tag), 'слот не должен задавать инлайновый style').toBe(false)
    expect(arbitraryClasses(slotCls), 'слот не должен использовать произвольные CSS-свойства').toEqual([])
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
    expect(hasStyle(statusTag), 'тост не должен задавать инлайновый style').toBe(false)
    expect(arbitraryClasses(statusCls), 'тост не должен использовать произвольные CSS-свойства').toEqual([])

    // Иконка Flame и текст тоста из i18n.
    expect(inside).toMatch(/<Flame\b[^>]*className="size-4 text-gold"[^>]*aria-hidden="true"[^>]*\/>/)
    expect(inside).toContain("t('lesson.daily.cheer')")

    // Плашка: те же классы, что в Session.tsx; анимация только при разрешённом движении.
    const pillTag = tagsOf('p', inside).find((tag) => classesOfTag(tag).includes('clay')) ?? ''
    expect(pillTag, 'плашка тоста (p.clay) не найдена').not.toBe('')
    const pillCls = classesOfTag(pillTag)
    expect(hasStyle(pillTag), 'плашка не должна задавать инлайновый style').toBe(false)
    expect(arbitraryClasses(pillCls), 'плашка не должна использовать произвольные CSS-свойства').toEqual([])
    expect(pillCls).toEqual(
      expect.arrayContaining(['clay', 'flex', 'items-center', 'gap-2', 'rounded-full', 'px-4', 'py-2', 'text-sm']),
    )
    const j = (...parts: string[]): string => parts.join('-')
    const motionUtilities = [j('animate', 'in'), j('fade', 'in', '0'), j('slide', 'in', 'from', 'bottom', '2')]
    expect(pillCls).toEqual(expect.arrayContaining(motionUtilities.map((name) => 'motion-safe:' + name)))
    for (const bareName of motionUtilities) expect(pillCls).not.toContain(bareName)
  })

  it('слот и тост — только из allowlist: токены, style и скрывающие атрибуты (fail closed)', () => {
    expect(auditCheerSlot(), 'элементы слота с тостом нарушают allowlist-контракт').toEqual([])
  })

  it('корневая обёртка страницы (предок слота) без CSS-переменных, скрытия и инлайн-стилей', () => {
    expect(auditRootWrapper(), 'предок слота (корневая обёртка) нарушает контракт').toEqual([])
  })

  it('старого fixed-оверлея тоста нет, а main освободил верхний отступ под слот', () => {
    // Ни один тег с role="status" не лежит поверх страницы.
    for (const tag of tagsOf('div')) {
      if (!tag.includes('role="status"')) continue
      const cls = classesOfTag(tag)
      expect(cls, 'роль status не должна быть у fixed/absolute оверлея: ' + tag).not.toContain('fixed')
      expect(cls, 'роль status не должна быть у fixed/absolute оверлея: ' + tag).not.toContain('absolute')
      expect(cls).not.toEqual(expect.arrayContaining(['inset-x-0', 'bottom-4']))
      expect(hasStyle(tag), 'роль status не должна задавать инлайновый style: ' + tag).toBe(false)
      expect(arbitraryClasses(cls), 'роль status не должна использовать произвольные CSS-свойства: ' + tag).toEqual([])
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
    expect(hasStyle(mainTag), 'main не должен задавать инлайновый style').toBe(false)
    // Токен собирается из частей, чтобы Tailwind-скан не видел его в тесте и не плодил мёртвое правило.
    const verticalPadding = ['py', '6'].join('-')
    expect(mainCls).not.toContain(verticalPadding)
  })
})

/** Инлайновый style в JSX-теге: обходит проверки классов раскладки, поэтому запрещён (fail closed). */
function hasStyle(tag: string): boolean {
  return /\bstyle\s*=/.test(tag)
}

/** Произвольные свойства и CSS-переменные в классах (скобки со свойством и значением) — обходят утилиты. */
function arbitraryClasses(classes: string[]): string[] {
  return classes.filter((c) => /\[[^\]]*:[^\]]*\]/.test(c))
}
