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
