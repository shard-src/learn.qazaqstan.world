import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

const intro = flat(read('../components/LessonIntro.tsx'))
const onboarding = flat(read('../components/Onboarding.tsx'))
const course = flat(read('../pages/Course.tsx'))

describe('вступление урока: основное действие закреплено внизу экрана', () => {
  it('панель действий sticky у нижнего края экрана', () => {
    expect(intro).toMatch(/<div className="sticky bottom-0[^"]*">\s*\{draft && onResume \?/)
  })

  it('в DOM по одной кнопке каждого основного действия', () => {
    expect(intro.match(/t\('lesson\.intro\.start'\)/g) ?? []).toHaveLength(1)
    expect(intro.match(/t\('lesson\.draft\.continue'\)/g) ?? []).toHaveLength(1)
  })
})

describe('онбординг: «Начать с A1» выставляет уровень, если он не выбран', () => {
  it('уровень A1 пишется через setLevel и не перетирает уже выбранный', () => {
    expect(onboarding).toContain("import { GOAL_MAX, GOAL_MIN, setLevel } from '@/lib/store'")
    expect(onboarding).toContain("update((s) => (s.level ? s : setLevel(s, 'a1')))")
  })
})

describe('главная: главный CTA учитывает черновик', () => {
  it('кнопка в шапке строится от тех же continueTo/continueLabel, что и блок «Сегодня»', () => {
    const heroStart = course.indexOf('<section className="clay clay-raised')
    const heroEnd = course.indexOf('aria-labelledby="course-today-title"')
    expect(heroStart).toBeGreaterThan(0)
    expect(heroEnd).toBeGreaterThan(heroStart)
    const hero = course.slice(heroStart, heroEnd)
    expect(hero).toContain('{continueTo ? (')
    expect(hero).toContain('{continueLabel}')
    expect(hero).toContain('onClick={() => navigate(continueTo as string)}')
    expect(hero).not.toContain("t(started ? 'course.continue' : 'course.start'")
  })
})
