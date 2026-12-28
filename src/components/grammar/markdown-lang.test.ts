import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../Markdown'
import { KazakhText, splitKazakh } from './kazakh'

/** Ждёт ленивой загрузки marked: до неё renderMarkdown возвращает экранированный текст. */
async function rendered(text: string): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const html = renderMarkdown(text)
    if (/<(p|h1|table)[\s>]/.test(html)) return html
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return renderMarkdown(text)
}

/** Атрибуты обёртки таблицы: сравнение не зависит от порядка атрибутов в HTML-строке. */
function tableWrapAttrs(html: string): Record<string, string> {
  const tag = [...html.matchAll(/<div\b[^>]*>/g)]
    .map((match) => match[0])
    .find((candidate) => /class="[^"]*\btable-wrap\b[^"]*"/.test(candidate))
  expect(tag, 'в выводе нет обёртки таблицы').toBeTruthy()
  const attrs: Record<string, string> = {}
  for (const attr of tag!.matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2]
  return attrs
}

describe('разбиение текста на казахские фрагменты', () => {
  it('оборачивает слова с буквами ә і ң ғ ү ұ қ ө һ и сохраняет текст без потерь', () => {
    const text = 'Әке мен әже, жол — көл.'
    const parts = splitKazakh(text)
    expect(parts.map((p) => p.text).join('')).toBe(text)
    expect(parts.filter((p) => p.kk).map((p) => p.text)).toEqual(['Әке', 'әже', 'көл'])
    // Казахские слова без особых букв эвристика не ловит — это ограничение по буквам.
    expect(parts.find((p) => p.text === 'жол')?.kk).toBeFalsy()
  })

  it('русский и английский текст не помечает казахским', () => {
    for (const text of ['Отец и мать дома.', 'My father is a doctor.']) {
      expect(splitKazakh(text)).toEqual([{ text, kk: false }])
    }
  })

  it('KazakhText выводит span lang="kk" только вокруг казахских слов', () => {
    expect(renderToStaticMarkup(h(KazakhText, { text: 'Менің әкем — дәрігер.' }))).toBe(
      '<span lang="kk">Менің</span> <span lang="kk">әкем</span> — <span lang="kk">дәрігер</span>.',
    )
    // «Отец» и «дома» без казахских букв остаются обычным текстом.
    expect(renderToStaticMarkup(h(KazakhText, { text: 'Отец дома.' }))).toBe('Отец дома.')
    expect(renderToStaticMarkup(h(KazakhText, { text: 'My father is a doctor.' }))).toBe('My father is a doctor.')
  })
})

describe('markdown: lang="kk" у казахских слов в тексте статьи', () => {
  it('размечает абзац, жирный текст, заголовок и ячейки таблицы; русский и английский не трогает', async () => {
    const html = await rendered(
      '# Сабақ әке\n\nВ казахском **әке** и әже, а также отец и father.\n\n| Слово | Перевод |\n| --- | --- |\n| көл | озеро |',
    )
    expect(html).toContain('<h1><span lang="kk">Сабақ</span> <span lang="kk">әке</span></h1>')
    expect(html).toContain('<strong><span lang="kk">әке</span></strong>')
    expect(html).toContain('<span lang="kk">әже</span>')
    expect(html).not.toContain('<span lang="kk">отец</span>')
    expect(html).not.toContain('<span lang="kk">father</span>')
    expect(html).toContain('<td><span lang="kk">көл</span></td>')
    expect(html).toContain('<td>озеро</td>')
    expect(tableWrapAttrs(html)).toEqual({
      class: 'table-wrap',
      tabindex: '0',
      role: 'group',
      'aria-label': 'Слово, Перевод',
    })
  })

  it('код не размечается, сырой HTML экранируется, сущности не кодируются повторно', async () => {
    const html = await rendered('Код `әке` и <b>тег</b> & әже &amp; көл')
    expect(html).toContain('<code>әке</code>')
    expect(html).not.toContain('<span lang="kk">әке</span>')
    expect(html).toContain('&lt;b&gt;тег&lt;/b&gt;')
    expect(html).toContain(' &amp; ')
    expect(html).not.toContain('&amp;amp;')
    expect(html).toContain('<span lang="kk">әже</span>')
    expect(html).toContain('<span lang="kk">көл</span>')
  })

  it('ссылки открываются в новой вкладке и помечены data-touch="exempt" (инлайновая ссылка в тексте)', async () => {
    const html = await rendered('Смотрите [әке](https://example.com/kz) и [отец](https://example.com/ru)')
    expect(html).toContain(
      '<a target="_blank" rel="noopener noreferrer" data-touch="exempt" href="https://example.com/kz"><span lang="kk">әке</span></a>',
    )
    expect(html).toContain('>отец</a>')
  })
})
