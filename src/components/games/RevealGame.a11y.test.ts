import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { translate } from '@/app/i18n'
import { KazakhText } from '@/components/grammar/kazakh'
import { games } from '@/i18n/games'

const src = readFileSync(fileURLToPath(new URL('./RevealGame.tsx', import.meta.url)), 'utf8')

/** Особые буквы казахского алфавита — именно они должны получить lang="kk" в сообщении. */
const KK_LETTERS = Array.from('ӘҒҚҢӨҰҮҺІ')
/** Русские буквы без особых казахских — их разметка не касается. */
const RU_LETTERS = Array.from('АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ')

function liveRegion(): string {
  const at = src.indexOf('role="status"')
  expect(at).toBeGreaterThanOrEqual(0)
  const start = src.lastIndexOf('<p', at)
  const end = src.indexOf('</p>', at)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end + 4)
}

describe('игра «Открой слово»: буква в live-регионе размечена lang="kk"', () => {
  it('live-регион рендерит сообщение через KazakhText, а не голой строкой', () => {
    const live = liveRegion()
    expect(src).toContain("import { KazakhText } from '@/components/grammar/kazakh'")
    expect(live).toContain('<KazakhText text={message} />')
    expect(live.replace('<KazakhText text={message} />', '')).not.toContain('message')
    expect(live).toContain('role="status"')
    expect(live).toContain('aria-live="polite"')
    expect(live).toContain('aria-atomic="true"')
  })

  it('i18n-ключи games.reveal.hit/miss и тексты не изменились', () => {
    expect(games['games.reveal.hit']).toEqual({ ru: 'Буква {l} есть в слове', en: 'The letter {l} is in the word' })
    expect(games['games.reveal.miss']).toEqual({ ru: 'Буквы {l} нет в слове', en: 'The letter {l} is not in the word' })
  })

  it('казахская буква в «hit» и «miss» (ru и en) оборачивается в <span lang="kk">', () => {
    for (const key of ['games.reveal.hit', 'games.reveal.miss']) {
      for (const lang of ['ru', 'en'] as const) {
        const template = (games as Record<string, { ru: string; en: string }>)[key]?.[lang] ?? ''
        expect(template).toContain('{l}')
        const [before, after] = template.split('{l}') as [string, string]
        for (const letter of KK_LETTERS) {
          const message = translate(lang, key, { l: letter })
          expect(message).toBe(before + letter + after)
          const html = renderToStaticMarkup(h(KazakhText, { text: message }))
          expect(html, key + ' / ' + lang + ' / ' + letter).toBe(
            before + '<span lang="kk">' + letter + '</span>' + after,
          )
        }
      }
    }
  })

  it('русские буквы остаются текстом без lang="kk"', () => {
    for (const key of ['games.reveal.hit', 'games.reveal.miss']) {
      for (const lang of ['ru', 'en'] as const) {
        for (const letter of RU_LETTERS) {
          const message = translate(lang, key, { l: letter })
          const html = renderToStaticMarkup(h(KazakhText, { text: message }))
          expect(html, key + ' / ' + lang + ' / ' + letter).toBe(message)
          expect(html).not.toContain('lang="kk"')
        }
      }
    }
  })
})
