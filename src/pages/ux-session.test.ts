import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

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
    expect(intro.match(/t\('lesson\.intro\.start'\)/g) ?? []).toHaveLength(1)
    expect(intro.match(/t\('lesson\.draft\.continue'\)/g) ?? []).toHaveLength(1)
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
    const heroStart = course.indexOf('<section className="clay clay-raised')
    const heroEnd = course.indexOf('aria-labelledby="course-today-title"')
    expect(heroStart).toBeGreaterThan(0)
    expect(heroEnd).toBeGreaterThan(heroStart)
    const hero = course.slice(heroStart, heroEnd)
    expect(hero).toContain('{!draftsReady ? (')
    expect(hero).toContain(') : continueTo ? (')
    expect(hero).toContain('{continueLabel}')
    expect(hero).toContain('navigate(continueTo as string)')
    expect(hero).not.toContain("t(started ? 'course.continue' : 'course.start'")
  })
})

const practiceSrc = flat(read('../pages/Practice.tsx'))
const practiceI18n = read('../i18n/practice.ts')

describe('тренажёр: читаемый выбор режима', () => {
  it('у выбора режима видимый заголовок «Режим» (h2) и ключ в ru и en', () => {
    expect(practiceSrc).toContain('<h2 id="practice-mode-title" className="text-heading">{t(\'practice.mode.label\')}</h2>')
    expect(practiceSrc).toContain('<section aria-labelledby="practice-mode-title"')
    expect(practiceI18n).toContain("'practice.mode.label': { ru: 'Режим', en: 'Mode' }")
  })

  it('порядок режимов не изменён: как в MODES, так и в разметке списка', () => {
    const ids = [...read('../pages/Practice.tsx').matchAll(/\{ id: '(\w+)', icon: \w+ \}/g)].map((m) => m[1])
    expect(ids).toEqual(['quick', 'cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak'])
  })

  it('выбранный режим отмечен без опоры на цвет: галочка и aria-pressed', () => {
    expect(practiceSrc).toContain('aria-pressed={active}')
    expect(practiceSrc).toContain('{active ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}')
    // Галочка и имя в одной строке с переносом: название не обрезается на 360 px.
    expect(practiceSrc).toContain('className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-label font-medium"')
    expect(practiceSrc).toContain('className="min-w-0 break-words"')
    expect(practiceSrc).not.toContain('truncate')
  })

  it('на мобильном режимы — одна колонка с описаниями, на sm+ — прежняя сетка 2/3 колонки', () => {
    expect(practiceSrc).toContain('className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3"')
    expect(practiceSrc).toContain('clay flex min-h-touch w-full min-w-0 items-start gap-3 p-4 text-left sm:min-h-0')
    expect(practiceSrc).toContain('mt-1 block text-caption text-muted-foreground')
    expect(practiceSrc).not.toContain('hidden text-caption text-muted-foreground sm:block')
    // Режим идёт первым шагом, тема — ниже; порядок режимов остаётся порядком MODES.
    const modesAt = practiceSrc.indexOf('practice-mode-title')
    const filterAt = practiceSrc.indexOf("t('practice.filter')")
    expect(modesAt).toBeGreaterThan(0)
    expect(filterAt).toBeGreaterThan(modesAt)
  })
})
