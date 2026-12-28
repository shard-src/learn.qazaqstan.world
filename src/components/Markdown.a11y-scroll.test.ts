import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './Markdown'

/** Ждёт ленивой загрузки marked: до неё renderMarkdown возвращает экранированный текст. */
async function rendered(text: string, tableLabel?: string): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const html = renderMarkdown(text, tableLabel)
    if (/<(p|h1|table)[\s>]/.test(html)) return html
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return renderMarkdown(text, tableLabel)
}

describe('markdown: прокручиваемые таблицы доступны с клавиатуры', () => {
  it('обёртка таблицы фокусируется, имеет роль и имя из шаблона и заголовков столбцов', async () => {
    const html = await rendered('| Слово | Перевод |\n| --- | --- |\n| нан | хлеб |', 'Таблица: {cols}')
    expect(html).toContain(
      '<div class="table-wrap" tabindex="0" role="group" aria-label="Таблица: Слово, Перевод"><table>',
    )
  })

  it('английский шаблон и подписи со span lang="kk" дают осмысленное имя без тегов', async () => {
    const html = await rendered('| Сөз | Аударма |\n| --- | --- |\n| көл | озеро |', 'Table: {cols}')
    expect(html).toContain('role="group" aria-label="Table: Сөз, Аударма"')
    expect(html).not.toContain('aria-label="Table: <span')
  })

  it('каждая таблица получает своё имя; кавычки и амперсанд экранируются в атрибуте', async () => {
    const md =
      '| "Слово" & ещё | Перевод |\n| --- | --- |\n| нан | хлеб |\n\n| Другая | Таблица |\n| --- | --- |\n| су | вода |'
    const html = await rendered(md, 'Таблица: {cols}')
    expect(html).toContain('aria-label="Таблица: &quot;Слово&quot; &amp; ещё, Перевод"')
    expect(html).toContain('aria-label="Таблица: Другая, Таблица"')
  })

  it('без шаблона (чистая функция) имя всё равно не пустое — из заголовков столбцов', async () => {
    const html = await rendered('| Слово | Перевод |\n| --- | --- |\n| нан | хлеб |')
    expect(html).toContain('<div class="table-wrap" tabindex="0" role="group" aria-label="Слово, Перевод"><table>')
    expect(html).not.toContain('aria-label=""')
  })
})
