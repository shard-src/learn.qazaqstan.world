import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flatSrc = src.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

/** Отрезок нормализованного исходника между маркерами. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from)
  const b = text.indexOf(to, a + from.length)
  expect(a, 'не найден маркер: ' + from).toBeGreaterThanOrEqual(0)
  expect(b, 'не найден маркер: ' + to).toBeGreaterThan(a)
  return text.slice(a, b)
}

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

/** Открывающие теги <name …> с позицией, с учётом вложенных фигурных скобок. */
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

function findDivWithClasses(text: string, required: string[]): TagEntry | undefined {
  return tagEntries(text, 'div').find((entry) => hasAll(classTokens(entry.tag), required))
}

describe('урок: «Вступление» — вторичная кнопка', () => {
  const stage = between(flatSrc, 'function Stage({', 'function TaskView({')
  const introEntry = tagEntries(stage, 'Button').find((entry) => /\bonClick=\{onIntro\}/.test(entry.tag))
  const introTag = introEntry?.tag ?? ''

  it('кнопка variant="outline" (вторичная по DESIGN.md), а не ghost', () => {
    expect(introEntry, 'не найдена кнопка вступления в Stage').toBeDefined()
    expect(introTag).toMatch(/\bvariant="outline"/)
    expect(introTag).not.toMatch(/\bvariant="ghost"/)
  })

  it('тач-цель не меньше 44 px на всех устройствах', () => {
    const cls = classesOf(introTag)
    expect(cls).toEqual(expect.arrayContaining(['min-h-11']))
    expect(introTag).not.toContain('data-touch="exempt"')
  })

  it('доступное имя сохраняется: текст lesson.intro.open, иконка скрыта от скринридера', () => {
    expect(stage).toMatch(/t\(\s*'lesson\.intro\.open'\s*\)/)
    const icons = tagEntries(stage, 'ListOrdered')
    expect(icons, 'иконка ListOrdered не найдена').toHaveLength(1)
    expect(classesOf(icons[0].tag)).toContain('size-4')
    expect(icons[0].tag).toContain('aria-hidden="true"')
    expect(introTag).not.toContain('aria-label=')
  })
})

describe('урок: карточка задания занимает место на экране', () => {
  const stage = between(flatSrc, 'function Stage({', 'function TaskView({')

  it('карточка и тело задания растягиваются по высоте, карточка — по паттерну p-4 sm:p-6', () => {
    const card = tagEntries(stage, 'div').find(
      (entry) => /\brole="group"/.test(entry.tag) && /\baria-label=\{t\(\s*'lesson\.stage'\s*\)\}/.test(entry.tag),
    )
    expect(card, 'карточка задания (role=group, aria-label=lesson.stage) не найдена').toBeDefined()
    const cls = classTokens((card as TagEntry).tag)
    expect(hasAll(cls, ['clay', 'flex', 'flex-1', 'flex-col', 'p-4', 'sm:p-6'])).toBe(true)
    // Тело карточки — div с flex flex-1 flex-col, непосредственно внутри которого TaskView.
    const body = tagEntries(stage, 'div').find((entry) => {
      const tokens = classTokens(entry.tag)
      if (!hasAll(tokens, ['flex', 'flex-1', 'flex-col'])) return false
      const rest = stage.slice(entry.index + entry.tag.length).trimStart()
      return rest.startsWith('<TaskView')
    })
    expect(body, 'TaskView не обёрнут в div flex flex-1 flex-col').toBeDefined()
  })

  it('задания с вариантами ответа: раскладка flex-1, варианты прижаты к низу на мобильном и центрируются на sm+', () => {
    // Контейнер и сетка вариантов живут в общем компоненте Options (его используют ChoiceView и QuizView).
    const optionsView = between(flatSrc, 'function Options(', 'function ChoiceView(')
    expect(
      findDivWithClasses(optionsView, ['flex', 'flex-1', 'flex-col', 'gap-4', 'sm:justify-center', 'sm:gap-6']),
      'контейнер вопроса flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6 не найден',
    ).toBeDefined()
    const options = findDivWithClasses(optionsView, ['mt-auto', 'grid', 'gap-3', 'sm:mt-0', 'sm:grid-cols-2'])
    expect(options, 'сетка вариантов mt-auto grid gap-3 sm:mt-0 sm:grid-cols-2 не найдена').toBeDefined()
    const views: [string, string][] = [
      ['function ChoiceView(', 'export function QuizView('],
      ['export function QuizView(', 'function TypeView('],
      ['function ClozeView(', 'function TranslateView('],
      ['function TranslateView(', 'function ListenView('],
      ['function ListenView(', 'function MatchView('],
    ]
    for (const [from, to] of views) {
      const view = between(flatSrc, from, to)
      expect(
        findDivWithClasses(view, ['flex', 'flex-1', 'flex-col', 'gap-4', 'sm:gap-6']),
        from + ': нет контейнера flex flex-1 flex-col gap-4 sm:gap-6',
      ).toBeDefined()
    }
  })

  it('ввод слова: поле, казахская клавиатура и «Проверить» — в нижней зоне, кегль поля из шкалы', () => {
    const view = between(flatSrc, 'function TypeView(', 'function BlocksView(')
    const forms = tagEntries(view, 'form')
    expect(forms, 'форма TypeView не найдена').toHaveLength(1)
    expect(forms[0].tag).toMatch(/\bonSubmit=\{submit\}/)
    expect(hasAll(classTokens(forms[0].tag), ['flex', 'flex-1', 'flex-col', 'gap-4', 'sm:justify-center', 'sm:gap-6'])).toBe(true)

    const bottomEntry = findDivWithClasses(view, ['mt-auto', 'flex', 'flex-col', 'gap-4', 'sm:mt-0', 'sm:gap-6'])
    expect(bottomEntry, 'нижняя зона TypeView не найдена').toBeDefined()
    const bottom = view.slice((bottomEntry as TagEntry).index)
    expect(bottom).toContain('<Input')
    expect(bottom).toContain('<KazakhKeyboard')
    expect(bottom).toMatch(/t\(\s*'lesson\.check'\s*\)/)
    for (const name of ['div', 'span', 'p', 'label', 'Input', 'Button', 'form']) {
      for (const tag of tagsOf(view, name)) expect(classesOf(tag), name).not.toContain('text-lg')
    }
    const input = tagEntries(view, 'Input')[0]
    expect(input, 'поле ввода TypeView не найдено').toBeDefined()
    expect(hasAll(classesOf((input as TagEntry).tag), ['kk', 'h-12', 'text-heading'])).toBe(true)
  })

  it('сборка блоков: блоки и «Проверить» — в нижней зоне, вопрос сверху кеглем text-title', () => {
    const view = between(flatSrc, 'function BlocksView(', 'function ClozeView(')
    expect(
      findDivWithClasses(view, ['flex', 'flex-1', 'flex-col', 'gap-4', 'sm:justify-center', 'sm:gap-6']),
      'контейнер BlocksView не найден',
    ).toBeDefined()
    const bottomEntry = findDivWithClasses(view, ['mt-auto', 'flex', 'flex-col', 'gap-4', 'sm:mt-0', 'sm:gap-6'])
    expect(bottomEntry, 'нижняя зона BlocksView не найдена').toBeDefined()
    const bottom = view.slice((bottomEntry as TagEntry).index)
    expect(bottom).toContain('<Blocks')
    expect(bottom).toMatch(/t\(\s*'lesson\.check'\s*\)/)
    const question = tagEntries(view, 'p').find((entry) => hasAll(classTokens(entry.tag), ['break-words', 'text-title']))
    expect(question, 'вопрос BlocksView (break-words text-title) не найден').toBeDefined()
    expect((question as TagEntry).index).toBeLessThan((bottomEntry as TagEntry).index)
  })

  it('колонка на десктопе ограничена max-w-3xl и не шире --content-max (72rem)', () => {
    // Над main — постоянный слот тоста цели дня (h-12), поэтому у main нет верхнего отступа.
    const mainEntry = tagEntries(flatSrc, 'main').find((entry) => /\bref=\{mainRef\}/.test(entry.tag))
    expect(mainEntry, '<main ref={mainRef}> не найден').toBeDefined()
    const cls = classesOf((mainEntry as TagEntry).tag)
    expect(
      hasAll(cls, ['mx-auto', 'flex', 'w-full', 'max-w-3xl', 'flex-1', 'flex-col', 'px-4', 'pb-6', 'outline-hidden', 'sm:px-6']),
    ).toBe(true)
    // 3xl = 48rem < 72rem (--content-max)
    expect(flatSrc).not.toMatch(/\bmax-w-content\b/)
  })
})
