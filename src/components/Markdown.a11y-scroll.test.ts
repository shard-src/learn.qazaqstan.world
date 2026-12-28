import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { Markdown, renderMarkdown } from './Markdown'

/** Ждёт ленивой загрузки marked: до неё renderMarkdown возвращает экранированный текст. */
async function rendered(text: string, tableLabel?: string): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const html = renderMarkdown(text, tableLabel)
    if (/<(p|h1|table)[\s>]/.test(html)) return html
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return renderMarkdown(text, tableLabel)
}

/** Атрибуты обёрток таблицы: сравнение не зависит от порядка атрибутов в HTML-строке. */
function tableWraps(html: string): Array<Record<string, string>> {
  return [...html.matchAll(/<div\b[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => /class="[^"]*\btable-wrap\b[^"]*"/.test(tag))
    .map((tag) => {
      const attrs: Record<string, string> = {}
      for (const attr of tag.matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2]
      return attrs
    })
}

const TABLE_MD = '| Слово | Перевод |\n| --- | --- |\n| нан | хлеб |'
const TABLE_MD_EN = '| Word | Meaning |\n| --- | --- |\n| nan | bread |'

describe('markdown: прокручиваемые таблицы доступны с клавиатуры', () => {
  it('обёртка таблицы фокусируется, имеет роль и имя из шаблона и заголовков столбцов', async () => {
    const html = await rendered(TABLE_MD, 'Таблица: {cols}')
    expect(html).toMatch(/<div\b[^>]*class="table-wrap"[^>]*>\s*<table>/)
    expect(tableWraps(html)).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Таблица: Слово, Перевод' },
    ])
  })

  it('английский шаблон и подписи со span lang="kk" дают осмысленное имя без тегов', async () => {
    const html = await rendered('| Сөз | Аударма |\n| --- | --- |\n| көл | озеро |', 'Table: {cols}')
    const [wrap] = tableWraps(html)
    expect(wrap.tabindex).toBe('0')
    expect(wrap.role).toBe('group')
    expect(wrap['aria-label']).toBe('Table: Сөз, Аударма')
    expect(wrap['aria-label']).not.toContain('<span')
    expect(wrap['aria-label']).not.toContain('<')
  })

  it('каждая таблица получает своё имя; кавычки и амперсанд экранируются в атрибуте', async () => {
    const md =
      '| "Слово" & ещё | Перевод |\n| --- | --- |\n| нан | хлеб |\n\n| Другая | Таблица |\n| --- | --- |\n| су | вода |'
    const html = await rendered(md, 'Таблица: {cols}')
    expect(tableWraps(html).map((wrap) => wrap['aria-label'])).toEqual([
      'Таблица: &quot;Слово&quot; &amp; ещё, Перевод',
      'Таблица: Другая, Таблица',
    ])
  })

  it('без шаблона (чистая функция) имя всё равно не пустое — из заголовков столбцов', async () => {
    const html = await rendered(TABLE_MD)
    const wraps = tableWraps(html)
    expect(wraps).toEqual([
      { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Слово, Перевод' },
    ])
    expect(wraps[0]['aria-label']).not.toBe('')
  })
})

describe('markdown: компонент Markdown передаёт локализованный шаблон common.tableRegion', () => {
  for (const lang of ['ru', 'en'] as const) {
    it(`Markdown (${lang}): aria-label обёртки собран из ключа common.tableRegion и столбцов`, async () => {
      const md = lang === 'en' ? TABLE_MD_EN : TABLE_MD
      await rendered(TABLE_MD) // прогревает кэш marked: компонент рендерится сразу готовым
      const html = renderToStaticMarkup(h(I18nProvider, { lang, children: h(Markdown, { text: md }) }))
      const [wrap] = tableWraps(html)
      expect(wrap, 'в выводе Markdown нет обёртки таблицы').toBeTruthy()
      const template = translate(lang, 'common.tableRegion')
      expect(template).toBe(lang === 'en' ? 'Table: {cols}' : 'Таблица: {cols}')
      const prefix = template.replace('{cols}', '')
      expect(wrap['aria-label'].startsWith(prefix)).toBe(true)
      expect(wrap['aria-label']).toBe(
        template.replace('{cols}', lang === 'en' ? 'Word, Meaning' : 'Слово, Перевод'),
      )
      if (lang === 'en') expect(wrap['aria-label']).not.toMatch(/[А-Яа-яЁё]/)
    })
  }
})
