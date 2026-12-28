import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
const flatSrc = flat(src)

/** Отрезок нормализованного исходника между маркерами (маркер конца не входит). */
function between(from: string, to: string): string {
  const a = flatSrc.indexOf(from)
  const b = flatSrc.indexOf(to, a + from.length)
  expect(a, 'не найден маркер: ' + from).toBeGreaterThanOrEqual(0)
  expect(b, 'не найден маркер: ' + to).toBeGreaterThan(a)
  return flatSrc.slice(a, b)
}

describe('тест уровня: кнопка «Дальше» видна после ответа на длинный вопрос', () => {
  const effect = between('useEffect(() => { if (!answered) return', '}, [answered])')

  it('фокус переносится на «Дальше» и кнопка прокручивается в зону видимости', () => {
    expect(effect).toContain('const button = nextRef.current')
    expect(effect).toContain('button.focus({ preventScroll: true })')
    expect(effect).toContain("button.scrollIntoView({ block: 'nearest', inline: 'nearest' })")
  })

  it('прокрутка к «Дальше» только если кнопка вне окна: иначе слот тоста цели дня уезжает под шапку', () => {
    expect(effect).toContain('const rect = button.getBoundingClientRect()')
    expect(effect).toContain('if (rect.top < 0 || rect.bottom > window.innerHeight)')
    expect(effect).toContain("button.scrollIntoView({ block: 'nearest', inline: 'nearest' })")
  })

  it('фокус без прокрутки (кнопка под сгибом после длинного вопроса) не возвращается', () => {
    expect(flatSrc).not.toContain('nextRef.current?.focus({ preventScroll: true })')
  })

  it('у кнопки есть поля прокрутки сверху и снизу: не под липкой шапкой и не под нижней панелью', () => {
    const tag = flatSrc.match(/<Button ref=\{nextRef\}[^>]*>/)
    expect(tag, 'не найдена кнопка «Дальше»').not.toBeNull()
    const cls = ((tag as RegExpMatchArray)[0].match(/className="([^"]*)"/) ?? ['', ''])[1]
      .split(/\s+/)
      .filter(Boolean)
    // 128 px сверху (шапка на 360 переносится в две строки), 80 px снизу на телефоне (нижняя панель 56 + запас) и 24 px от md.
    expect(cls).toEqual(expect.arrayContaining(['scroll-mt-32', 'scroll-mb-20', 'md:scroll-mb-6']))
    expect((tag as RegExpMatchArray)[0]).not.toContain('data-touch="exempt"')
  })

  it('следующий вопрос и итог открываются с начала страницы, а не с места автопрокрутки', () => {
    const nextFn = between('const next = () => {', 'const exit = () =>')
    const scroll = "window.scrollTo({ top: 0, behavior: 'instant' })"
    expect(nextFn).toContain(scroll)
    expect(nextFn.indexOf(scroll)).toBeLessThan(nextFn.indexOf('if (index + 1 < questions.length)'))
  })
})
