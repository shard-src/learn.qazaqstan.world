import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./Progress.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

const flatSrc = flat(src)

describe('прогресс: прогрессивная подача разделов', () => {
  it('разделы с данными скрыты, пока в них нет данных', () => {
    expect(flatSrc).toMatch(/\{sections\.activity \? \( <section aria-labelledby="progress-activity-title"/)
    expect(flatSrc).toMatch(/\{sections\.words \? \( <section aria-labelledby="progress-words-title"/)
    expect(flatSrc).toMatch(/\{sections\.lessons \? \( <section aria-labelledby="progress-lessons-title"/)
    expect(flatSrc).toMatch(/\{sections\.results \? \( <section aria-labelledby="progress-results-title"/)
  })

  it('видимость разделов считается в модели и не дублируется в разметке', () => {
    expect(flatSrc).toContain('progressSections(state, course)')
    expect(flatSrc).toContain('SECTION_LINKS.filter((item) => !item.section || sections[item.section])')
  })

  it('оглавление перечисляет только видимые разделы и ведёт к существующим заголовкам', () => {
    expect(flatSrc).toContain('{sectionLinks.map((item) => (')
    // Каждая ссылка оглавления соответствует заголовку с тем же id в разметке.
    const links = [...src.matchAll(/\{ id: '([\w-]+)', labelKey/g)].map((m) => m[1])
    expect(links.length).toBeGreaterThan(0)
    for (const id of links) {
      expect(src).toContain(`id="${id}"`)
    }
    expect(links).not.toContain('progress-settings-title')
    expect(links).toContain('progress-storage-title')
    // Якоря не должны попадать под перехват старых адресов #progress-settings* и #progress-data* в App.tsx.
    expect(links.filter((id) => id.startsWith('progress-data') || id.startsWith('progress-settings'))).toEqual([])
  })

  it('у нового пользователя вместо пустых разделов одна короткая карточка', () => {
    expect(flatSrc).toContain("{hasAnyData ? null : ( <section aria-labelledby=\"progress-empty-title\">")
    expect(flatSrc).toContain("t('progress.empty.title')")
    expect(flatSrc).toContain("t('progress.empty.text')")
  })
})

describe('прогресс: «Настройки» в шапке и секция «Данные» не путаются', () => {
  it('кнопка в шапке ведёт в настройки и называется «Настройки»', () => {
    const header = flatSrc.slice(flatSrc.indexOf('<header'), flatSrc.indexOf('</header>'))
    expect(header).toContain('<Link to="/settings">')
    expect(header).toContain("t('progress.settings.open')")
  })

  it('секция называется «Данные», а её кнопка — «Открыть настройки»', () => {
    const start = flatSrc.indexOf('aria-labelledby="progress-storage-title"')
    const section = flatSrc.slice(start)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(section).toContain("t('progress.data.section')")
    expect(section).toContain("t('progress.data.cardLead')")
    expect(section).toContain("t('progress.data.open')")
    expect(section).not.toContain("t('progress.settings.title')")
    expect(section).not.toContain("t('progress.settings.cardLead')")
    expect(flatSrc.match(/t\('progress\.settings\.open'\)/g) ?? []).toHaveLength(1)
  })
})
