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

/** Открывающие теги <name …> с учётом вложенных фигурных скобок. */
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

describe('урок: «Вступление» — вторичная кнопка', () => {
  const stage = between(flatSrc, 'function Stage({', 'function TaskView({')
  const introTag = tagsOf(stage, 'Button').find((tag) => tag.includes('onClick={onIntro}'))

  it('кнопка variant="outline" (вторичная по DESIGN.md), а не ghost', () => {
    expect(introTag, 'не найдена кнопка вступления в Stage').toBeDefined()
    expect(introTag).toContain('variant="outline"')
    expect(introTag).not.toContain('variant="ghost"')
  })

  it('тач-цель не меньше 44 px на всех устройствах', () => {
    const cls = classesOf(introTag ?? '')
    expect(cls).toEqual(expect.arrayContaining(['min-h-11']))
    expect(introTag).not.toContain('data-touch="exempt"')
  })

  it('доступное имя сохраняется: текст lesson.intro.open, иконка скрыта от скринридера', () => {
    expect(stage).toContain("{t('lesson.intro.open')}")
    expect(stage).toContain('<ListOrdered className="size-4" aria-hidden="true" />')
    expect(introTag).not.toContain('aria-label=')
  })
})

describe('урок: карточка задания занимает место на экране', () => {
  const stage = between(flatSrc, 'function Stage({', 'function TaskView({')

  it('карточка и тело задания растягиваются по высоте, карточка — по паттерну p-4 sm:p-6', () => {
    const card = stage.match(/role="group" aria-label=\{t\('lesson\.stage'\)\} className="([^"]+)"/)?.[1] ?? ''
    expect(card.length).toBeGreaterThan(0)
    const cls = card.split(/\s+/)
    expect(cls).toEqual(expect.arrayContaining(['clay', 'flex', 'flex-1', 'flex-col', 'p-4', 'sm:p-6']))
    expect(stage).toMatch(/className="flex flex-1 flex-col">\s*<TaskView/)
  })

  it('задания с вариантами ответа: раскладка flex-1, варианты прижаты к низу на мобильном и центрируются на sm+', () => {
    expect(flatSrc).toContain('<div className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">')
    expect(flatSrc).toContain('<div className="mt-auto grid gap-3 sm:mt-0 sm:grid-cols-2">')
    const views: [string, string][] = [
      ['function ChoiceView(', 'export function QuizView('],
      ['export function QuizView(', 'function TypeView('],
      ['function ClozeView(', 'function TranslateView('],
      ['function TranslateView(', 'function ListenView('],
      ['function ListenView(', 'function MatchView('],
    ]
    for (const [from, to] of views) {
      const view = between(flatSrc, from, to)
      expect(view, from).toContain('className="flex flex-1 flex-col gap-4 sm:gap-6"')
    }
  })

  it('ввод слова: поле, казахская клавиатура и «Проверить» — в нижней зоне, кегль поля из шкалы', () => {
    const view = between(flatSrc, 'function TypeView(', 'function BlocksView(')
    expect(view).toContain('<form onSubmit={submit} className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6">')
    const bottom = view.slice(view.indexOf('<div className="mt-auto flex flex-col gap-4 sm:mt-0 sm:gap-6">'))
    expect(bottom.length).toBeGreaterThan(0)
    expect(bottom).toContain('<Input')
    expect(bottom).toContain('<KazakhKeyboard')
    expect(bottom).toContain("t('lesson.check')")
    expect(view).not.toContain('text-lg')
    expect(view).toContain('className="kk h-12 text-heading"')
  })

  it('сборка блоков: блоки и «Проверить» — в нижней зоне, вопрос сверху кеглем text-title', () => {
    const view = between(flatSrc, 'function BlocksView(', 'function ClozeView(')
    expect(view).toContain('className="flex flex-1 flex-col gap-4 sm:justify-center sm:gap-6"')
    const bottom = view.slice(view.indexOf('<div className="mt-auto flex flex-col gap-4 sm:mt-0 sm:gap-6">'))
    expect(bottom.length).toBeGreaterThan(0)
    expect(bottom).toContain('<Blocks')
    expect(bottom).toContain("t('lesson.check')")
    expect(view.indexOf('<p className="break-words text-title">{prompt}</p>')).toBeLessThan(
      view.indexOf('<div className="mt-auto flex flex-col gap-4 sm:mt-0 sm:gap-6">'),
    )
  })

  it('колонка на десктопе ограничена max-w-3xl и не шире --content-max (72rem)', () => {
    // Над main — постоянный слот тоста цели дня (h-12), поэтому у main нет верхнего отступа.
    expect(flatSrc).toContain('className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6 outline-hidden sm:px-6"')
    // 3xl = 48rem < 72rem (--content-max)
    expect(flatSrc).not.toContain('max-w-content')
  })
})
