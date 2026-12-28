import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { translate } from '@/app/i18n'
import '@/i18n/practice'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

/** Сбалансированный фрагмент начиная с открывающей скобки (строки пропускаются). */
function balanced(text: string, openIndex: number): string {
  const open = text[openIndex]
  const close = open === '(' ? ')' : open === '{' ? '}' : open === '[' ? ']' : ''
  let depth = 0
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      i += 1
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1
        i += 1
      }
      continue
    }
    if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) return text.slice(openIndex, i + 1)
    }
  }
  return text.slice(openIndex)
}

interface TagEntry {
  tag: string
  index: number
}

/** Открывающие теги <name …> с позицией, с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagEntries(text: string, name: string): TagEntry[] {
  const out: TagEntry[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i += 1) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    out.push({ tag: text.slice(m.index, i + 1), index: m.index })
  }
  return out
}

function tagsOf(text: string, name: string): string[] {
  return tagEntries(text, name).map((entry) => entry.tag)
}

/** Классы тега как набор токенов — проверки не зависят от порядка классов и формы className. */
function classTokens(tag: string): string[] {
  const plain = tag.match(/\bclassName="([^"]*)"/)
  if (plain) return plain[1].split(/\s+/).filter(Boolean)
  const exprAt = tag.search(/\bclassName=\{/)
  if (exprAt >= 0) {
    const open = tag.indexOf('{', exprAt)
    const slice = balanced(tag, open).slice(1, -1)
    const tokens: string[] = []
    for (const m of slice.matchAll(/['"]([^'"]*)['"]/g)) tokens.push(...m[1].split(/\s+/).filter(Boolean))
    return tokens
  }
  return []
}

function classesOf(tag: string): string[] {
  return classTokens(tag)
}

function hasAll(tokens: string[], required: string[]): boolean {
  return required.every((token) => tokens.includes(token))
}

const intro = flat(read('../components/LessonIntro.tsx'))
const onboarding = flat(read('../components/Onboarding.tsx'))
const course = flat(read('../pages/Course.tsx'))

describe('вступление урока: основное действие закреплено внизу экрана', () => {
  it('панель действий sticky у нижнего края экрана', () => {
    const bars = tagsOf(intro, 'div').filter((tag) => {
      const cls = classesOf(tag)
      return cls.includes('sticky') && cls.includes('bottom-0')
    })
    expect(bars).toHaveLength(1)
  })

  it('в DOM по одной кнопке каждого основного действия', () => {
    expect(intro.match(/t\(\s*['"]lesson\.intro\.start['"]\s*\)/g) ?? []).toHaveLength(1)
    expect(intro.match(/t\(\s*['"]lesson\.draft\.continue['"]\s*\)/g) ?? []).toHaveLength(1)
  })

  it('кнопки озвучки в списке слов — тач-цели не меньше 44 px', () => {
    const speaks = tagsOf(intro, 'SpeakButton')
    expect(speaks.length).toBeGreaterThanOrEqual(1)
    for (const tag of speaks) {
      expect(classesOf(tag), 'озвучка: ' + tag.slice(0, 120)).toEqual(expect.arrayContaining(['min-h-11', 'min-w-11']))
    }
  })
})

describe('онбординг: «Начать с A1» выставляет уровень, если он не выбран', () => {
  it('уровень A1 пишется через setLevel и не перетирает уже выбранный', () => {
    expect(onboarding).toMatch(/import \{[^}]*\bsetLevel\b[^}]*\} from '@\/lib\/store'/)
    const start = onboarding.indexOf('const startA1 = () => {')
    const end = onboarding.indexOf('const openIntro =')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    const startA1 = onboarding.slice(start, end)
    expect(startA1).toMatch(/setLevel\(s, 'a1'\)/)
    expect(startA1).toContain('s.level')
  })
})

describe('главная: главный CTA учитывает черновик', () => {
  it('кнопка в шапке строится от тех же continueTo/continueLabel, что и блок «Сегодня»', () => {
    const heroTag = tagEntries(course, 'section').find((entry) => {
      const tokens = classTokens(entry.tag)
      return tokens.includes('clay') && tokens.includes('clay-raised')
    })
    expect(heroTag, 'секция первого экрана (clay clay-raised) не найдена').toBeDefined()
    const heroStart = (heroTag as TagEntry).index
    const heroEnd = course.indexOf('aria-labelledby="course-today-title"', heroStart)
    expect(heroEnd).toBeGreaterThan(heroStart)
    const hero = course.slice(heroStart, heroEnd)
    expect(hero).toContain('{!draftsReady ? (')
    expect(hero).toContain(') : continueTo ? (')
    expect(hero).toContain('{continueLabel}')
    expect(hero).toContain('navigate(continueTo as string)')
    expect(hero).not.toContain("t(started ? 'course.continue' : 'course.start'")
  })
})

const practiceRaw = read('../pages/Practice.tsx')
const practiceSrc = flat(practiceRaw)

describe('тренажёр: читаемый выбор режима', () => {
  it('у выбора режима видимый заголовок «Режим» (h2) и ключ в ru и en', () => {
    const titleTags = tagEntries(practiceSrc, 'h2').filter((entry) => /\bid="practice-mode-title"/.test(entry.tag))
    expect(titleTags, 'h2#practice-mode-title не найден').toHaveLength(1)
    expect(classTokens(titleTags[0].tag)).toEqual(expect.arrayContaining(['text-heading']))
    const afterTitle = practiceSrc.slice(titleTags[0].index)
    expect(afterTitle).toMatch(/^<h2\b[^>]*>\s*\{\s*t\(\s*['"]practice\.mode\.label['"]\s*\)\s*\}/)
    const sections = tagsOf(practiceSrc, 'section').filter((tag) => /\baria-labelledby="practice-mode-title"/.test(tag))
    expect(sections).toHaveLength(1)
    expect(translate('ru', 'practice.mode.label')).toBe('Режим')
    expect(translate('en', 'practice.mode.label')).toBe('Mode')
  })

  it('порядок режимов не изменён: как в MODES, так и в разметке списка', () => {
    const modes = /export const MODES\b[^=]*=\s*\[([^\]]*)\]/.exec(practiceSrc)
    expect(modes, 'массив MODES не найден').not.toBeNull()
    const ids = [...(modes as RegExpExecArray)[1].matchAll(/\bid:\s*['"](\w+)['"]/g)].map((m) => m[1])
    expect(ids).toEqual(['quick', 'cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak'])
    // Список режимов строится по порядку MODES.
    expect(practiceSrc).toMatch(/MODES\.map\(/)
  })

  it('выбранный режим отмечен без опоры на цвет: галочка и aria-pressed', () => {
    const buttons = tagEntries(practiceSrc, 'button')
    expect(buttons, 'кнопка режима в PracticeModeButton должна быть одна').toHaveLength(1)
    const button = buttons[0]
    const buttonBody = practiceSrc.slice(button.index, practiceSrc.indexOf('</button>', button.index) + '</button>'.length)
    expect(buttonBody.length).toBeGreaterThan(0)

    const pressed = /\baria-pressed=\{([^}]*)\}/.exec(button.tag)
    expect(pressed, 'у кнопки режима нет aria-pressed').not.toBeNull()
    const pressedVar = ((pressed as RegExpExecArray)[1] ?? '').trim()
    expect(pressedVar, 'aria-pressed должен зависеть от состояния выбранного режима').toMatch(/^[A-Za-z_$][\w$]*$/)

    const btnCls = classTokens(button.tag)
    expect(hasAll(btnCls, ['clay', 'flex', 'min-h-touch', 'w-full', 'min-w-0', 'items-start', 'gap-3', 'p-4', 'text-left', 'sm:min-h-0'])).toBe(true)
    expect(btnCls, 'min-h-0 без sm: ломает тач-цель').not.toContain('min-h-0')
    expect(btnCls).not.toContain('hidden')

    const checks = tagEntries(buttonBody, 'Check')
    expect(checks, 'галочка выбранного режима не найдена').toHaveLength(1)
    expect(hasAll(classTokens(checks[0].tag), ['size-4', 'shrink-0', 'text-primary'])).toBe(true)
    expect(checks[0].tag).toContain('aria-hidden="true"')
    // Допускаем скобки вокруг JSX-элемента и переносы строк (стиль Prettier).
    expect(buttonBody).toMatch(new RegExp('\\{\\s*' + pressedVar + '\\s*\\?\\s*\\(?\\s*<Check\\b'))

    // Галочка и имя в одной строке с переносом: название не обрезается на 360 px.
    const nameRows = tagsOf(practiceSrc, 'span').filter((tag) =>
      hasAll(classTokens(tag), ['flex', 'flex-wrap', 'items-center', 'gap-x-1.5', 'gap-y-0.5', 'text-label', 'font-medium']),
    )
    expect(nameRows).toHaveLength(1)
    const nameSpans = tagsOf(practiceSrc, 'span').filter((tag) => hasAll(classTokens(tag), ['min-w-0', 'break-words']))
    expect(nameSpans.length).toBeGreaterThanOrEqual(1)
    for (const name of ['div', 'span', 'button', 'h2', 'section']) {
      for (const tag of tagsOf(practiceSrc, name)) expect(classTokens(tag)).not.toContain('truncate')
    }
  })

  it('на мобильном режимы — одна колонка с описаниями, на sm+ — прежняя сетка 2/3 колонки', () => {
    const gridTags = tagEntries(practiceSrc, 'div').filter((entry) =>
      classTokens(entry.tag).some((token) => /^(?:sm:|lg:)?grid-cols-\d+$/.test(token)),
    )
    expect(gridTags, 'сетка режимов не найдена').toHaveLength(1)
    const gridCls = classTokens(gridTags[0].tag)
    expect(hasAll(gridCls, ['grid', 'grid-cols-1', 'gap-2', 'sm:grid-cols-2', 'sm:gap-3', 'lg:grid-cols-3'])).toBe(true)
    expect(gridCls, 'grid-cols-2 без sm: ломает мобильную колонку').not.toContain('grid-cols-2')
    expect(gridCls, 'grid-cols-3 без lg: ломает мобильную колонку').not.toContain('grid-cols-3')

    // Описание режима видно на всех ширинах: block + text-caption, без скрытия (hidden/sr-only/sm:hidden/sm:block).
    const descTags = tagsOf(practiceSrc, 'span').filter((tag) => {
      const tokens = classTokens(tag)
      return tokens.includes('text-caption') && tokens.includes('text-muted-foreground')
    })
    expect(descTags.length).toBeGreaterThanOrEqual(1)
    const descCls = classTokens(descTags[0])
    expect(descCls).toEqual(expect.arrayContaining(['mt-1', 'block', 'text-caption', 'text-muted-foreground']))
    for (const hiddenToken of ['hidden', 'sr-only', 'sm:hidden', 'sm:block', 'invisible']) {
      expect(descCls, 'описание режима скрыто токеном ' + hiddenToken).not.toContain(hiddenToken)
    }
    expect(descTags.some((tag) => hasAll(classTokens(tag), ['mt-1', 'block', 'text-caption', 'text-muted-foreground']))).toBe(true)

    // Режим идёт первым шагом, тема — ниже; порядок режимов остаётся порядком MODES.
    const modesAt = practiceSrc.indexOf('practice-mode-title')
    const filterAt = practiceSrc.search(/practice\.filter/)
    expect(modesAt).toBeGreaterThan(0)
    expect(filterAt).toBeGreaterThan(modesAt)
  })
})
