import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')

/** Вырезка исходника между маркерами: от start до ближайшего end после него. */
function slice(start: string, end: string): string {
  const a = src.indexOf(start)
  const b = src.indexOf(end, a + start.length)
  expect(a, `не найден маркер: ${start}`).toBeGreaterThanOrEqual(0)
  expect(b, `не найден маркер: ${end}`).toBeGreaterThan(a)
  return src.slice(a, b)
}

describe('занятие: пустое состояние итога', () => {
  const branch = slice('if (total === 0) {', '  return (\n    <section className="clay clay-raised my-auto flex flex-col items-center gap-6')

  it('не дублирует заголовок занятия: h1 карточки — текст пустого состояния', () => {
    expect(branch).not.toContain('{session.title}')
    expect(branch).toMatch(/<h1 className="max-w-\[55ch\] text-title">/)
    expect(branch).toMatch(/isWeak\s*\?\s*t\('practice\.weak\.empty'\)/)
    expect(branch).toContain("t('practice.empty')")
    expect(branch).toContain("t('lesson.empty')")
  })

  it('в карточке пустого состояния ровно один h1 и нет отдельного абзаца с тем же текстом', () => {
    expect(branch.match(/<h1\b/g) ?? []).toHaveLength(1)
    expect(branch).not.toMatch(/<p\b/)
  })

  it('заголовок занятия в шапке показывается один раз', () => {
    expect(src.match(/\{session\.title\}/g) ?? []).toHaveLength(0)
    expect(src).toMatch(/heading \? \(\s*<h1[^>]*>\{title\}<\/h1>\s*\) : \(\s*<span[^>]*>\{title\}<\/span>/)
  })

  it('кнопки возврата остаются в пустом состоянии', () => {
    expect(branch).toContain("t('lesson.summary.toCourse')")
    expect(branch).toContain("t('lesson.summary.toPractice')")
  })
})

describe('занятие: объявление панели объяснений в live-области', () => {
  const grade = slice('const grade = (wordId', 'const view: ViewProps')
  const check = slice("const check = () => {", '    <div className="flex flex-col gap-6">\n      <p className="break-words text-title">{prompt}</p>')

  it('сборка блоков передаёт сводку панели только при ошибке', () => {
    expect(check.match(/explainPanelSummary\(/g) ?? []).toHaveLength(1)
    expect(check).toMatch(/r\.ok \? undefined : explainPanelSummary\(r, course\.grammar, lang, t\)/)
  })

  it('live-область обновляется один раз за ответ: текст и сводка склеиваются в одно сообщение', () => {
    // Два присваивания — взаимоисключающие ветви if/else, за вызов выполняется одно.
    expect(grade.match(/liveRef\.current\.textContent =/g) ?? []).toHaveLength(2)
    expect(grade).toMatch(/if \(!panel\) \{[\s\S]*?liveRef\.current\.textContent = base[\s\S]*?\} else \{/)
    expect(grade).toMatch(/\/\[\.!\?…:\]\$\/\.test\(text\) \? ' ' : '\. '\}/)
  })

  it('тексты верного ответа, карточки и message без панели не меняются', () => {
    expect(grade).toContain("t('lesson.card.knewTitle')")
    expect(grade).toContain("`${t('lesson.card.didntKnowTitle')}. ${t('lesson.card.didntKnowHint')}`")
    expect(grade).toContain("t('lesson.correct')")
    expect(grade).toContain("t('lesson.wrong')")
    expect(grade).toContain('message ??')
  })
})
