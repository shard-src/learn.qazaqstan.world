import '@/i18n/dictionary'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { Lang, Word } from '@/lib/types'
import { WordItem } from './WordItem'

const word: Word = {
  id: 'family:әке',
  catId: 'family',
  kk: 'әке',
  ex: 'Менің әкем — дәрігер.',
  ru: { w: 'отец', ex: 'Мой отец — врач.' },
  en: { w: 'father', ex: 'My father is a doctor.' },
}

function render(lang: Lang): string {
  return renderToStaticMarkup(
    h(I18nProvider, { lang, children: h('ul', null, h(WordItem, { word, status: 'new', wordState: undefined, lang })) }),
  )
}

describe('карточка словаря: lang="kk" у казахского текста, а не у интерфейса', () => {
  it('казахское слово и пример помечены lang="kk"', () => {
    const html = render('ru')
    expect(html).toContain('<span class="kk text-heading break-words" lang="kk">әке</span>')
    expect(html).toContain('<span class="kk break-words" lang="kk">Менің әкем — дәрігер.</span>')
    expect(html.match(/lang="kk"/g)).toHaveLength(2)
  })

  it('русский перевод, статус и корень карточки не помечены lang="kk"', () => {
    const html = render('ru')
    expect(html).toContain('<li class="clay flex flex-col gap-3 p-4">')
    expect(html).not.toMatch(/<li[^>]*lang=/)
    expect(html).toContain('<p class="text-muted-foreground">отец</p>')
    expect(html).toContain('<p class="text-caption text-muted-foreground">Мой отец — врач.</p>')
    expect(html).toContain('Новое')
    expect(html).not.toMatch(/<p class="text-muted-foreground"[^>]*lang=/)
  })

  it('на английском интерфейсе перевод остаётся без lang="kk"', () => {
    const html = render('en')
    expect(html).toContain('<span class="kk text-heading break-words" lang="kk">әке</span>')
    expect(html).toContain('<span class="kk break-words" lang="kk">Менің әкем — дәрігер.</span>')
    expect(html.match(/lang="kk"/g)).toHaveLength(2)
    expect(html).toContain('<p class="text-muted-foreground">father</p>')
    expect(html).toContain('<p class="text-caption text-muted-foreground">My father is a doctor.</p>')
    expect(html).toContain('New')
  })
})
