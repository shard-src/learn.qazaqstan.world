import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import '@/i18n/lesson'
import { ExplainPanel, FeedbackPanel, type Explanation, type Issue } from './ExplainPanel'

// Страж заголовка панели обратной связи: h2 с классом text-heading, без пропуска уровня h3.
// Дополнительно (L5) заголовок не должен быть скрыт: ни токенами классов (скрывающие утилиты
// и произвольные свойства display/visibility/opacity), ни инлайновым style, ни атрибутами
// hidden / inert / aria-hidden="true". Лишние не скрывающие атрибуты и классы допустимы,
// маркер важности у text-heading не ломает опознание заголовка.

interface Heading {
  tag: string
  classes: string[]
  attrs: Record<string, string>
  text: string
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function attrMap(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? '')
  return attrs
}

/** Заголовки разметки: имя тега, классы, атрибуты и текст без вложенных тегов. */
function headings(html: string): Heading[] {
  return [...html.matchAll(/<(h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/gi)].map((m) => {
    const cls = /\bclass="([^"]*)"/.exec(m[2])
    return {
      tag: m[1].toLowerCase(),
      classes: cls ? decodeEntities(cls[1]).split(/\s+/).filter(Boolean) : [],
      attrs: attrMap(m[2]),
      text: m[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    }
  })
}

/** Утилита токена без вариантных префиксов и маркеров важности. */
function utilityOf(token: string): string {
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    else if (ch === ':' && depth === 0) lastColon = i
  }
  const utility = lastColon >= 0 ? token.slice(lastColon + 1) : token
  return utility.replace(/^!+/, '').replace(/!+$/, '')
}

const HIDING_UTILITIES = new Set(['hid' + 'den', 'invis' + 'ible', 'sr' + '-only', 'coll' + 'apse'])

/** Токен скрывает заголовок: скрывающая утилита (в любом варианте) или произвольное свойство скрытия. */
function isHidingToken(token: string): boolean {
  const utility = utilityOf(token)
  if (HIDING_UTILITIES.has(utility)) return true
  const arbitrary = /^\[([A-Za-z-]+)\s*:\s*([\s\S]+)\]$/.exec(utility)
  if (!arbitrary) return false
  const property = arbitrary[1].toLowerCase()
  const value = arbitrary[2].replace(/\s+/g, '').toLowerCase()
  if (property === 'display' && value === 'none') return true
  if (property === 'visibility' && value === 'hidden') return true
  if (property === 'opacity' && (value === '0' || value === '0%')) return true
  return false
}

/** Инлайновый style скрывает заголовок или не разобран (fail closed). */
function styleHides(raw: string): boolean {
  let depth = 0
  let start = 0
  const parts: string[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      parts.push(raw.slice(start, i))
      start = i + 1
    }
  }
  parts.push(raw.slice(start))
  for (const part of parts) {
    const text = part.trim()
    if (text === '') continue
    const colon = text.indexOf(':')
    if (colon <= 0) return true
    const property = text.slice(0, colon).trim().toLowerCase()
    const value = text.slice(colon + 1).trim().toLowerCase()
    if (property === 'display' && value.includes('none')) return true
    if (property === 'visibility' && value === 'hidden') return true
    if (property === 'opacity' && (value === '0' || value === '0%')) return true
  }
  return false
}

/** Требование к панели: есть видимый h2 с классом text-heading, тегов h3 нет; не скрывающие детали не важны. */
function expectHeading(html: string): Heading {
  const hs = headings(html)
  const h2 = hs.find((item) => item.tag === 'h2' && item.classes.some((token) => utilityOf(token) === 'text-heading'))
  expect(h2, 'нужен заголовок h2 с классом text-heading').toBeTruthy()
  expect(hs.filter((item) => item.tag === 'h3'), 'в панели не должно быть h3').toEqual([])
  const heading = h2!
  const hiding = heading.classes.filter(isHidingToken)
  expect(hiding, 'заголовок h2 не должен содержать скрывающих токенов: ' + hiding.join(', ')).toEqual([])
  expect(heading.attrs['hid' + 'den'], 'у заголовка h2 не должно быть атрибута hidden').toBeUndefined()
  expect(heading.attrs['inert'], 'у заголовка h2 не должно быть атрибута inert').toBeUndefined()
  expect(heading.attrs['aria-hidden'] ?? '', 'у заголовка h2 не должно быть aria-hidden="true"').not.toBe('true')
  const style = heading.attrs['style']
  if (style !== undefined) {
    expect(styleHides(style), 'инлайновый style заголовка h2 не должен его скрывать: ' + style).toBe(false)
  }
  return heading
}

function issue(): Issue {
  return {
    type: 'ending',
    pos: 0,
    wrong: '-ды',
    right: '-ді',
    wrongLabel: null,
    rightLabel: null,
    rule: null,
    reason: 'Нужно другое окончание.',
    grammar: [],
    title: 'Не то окончание',
  }
}

describe('панель обратной связи: заголовок h2, без пропуска уровня h1 → h2', () => {
  it('FeedbackPanel во всех тонах рисует h2.text-heading и не содержит h3', () => {
    const tones = [
      ['ok', 'Верно!'],
      ['bad', 'Не совсем так'],
      ['neutral', 'Вы не знали это слово'],
    ] as const
    for (const [tone, title] of tones) {
      const html = renderToStaticMarkup(h(FeedbackPanel, { tone, title }, h('p', null, 'пояснение')))
      const h2 = expectHeading(html)
      expect(h2.text).toContain(title)
    }
  })

  it('ExplainPanel в ветках «верно» и «ошибка» рисует h2.text-heading и не содержит h3', () => {
    const error: Explanation = {
      ok: false,
      title: 'Почему это неверно',
      issues: [issue()],
      hint: '',
      solution: 'балаға',
      prompt: 'ребёнку',
    }
    const right: Explanation = { ok: true, title: '', issues: [], hint: '', solution: 'сәлем', prompt: '' }
    for (const result of [error, right]) {
      const html = renderToStaticMarkup(
        h(I18nProvider, {
          lang: 'ru',
          children: h(ExplainPanel, {
            result,
            lang: 'ru',
            grammar: [],
            onOpenGrammar: () => {},
            showSolution: false,
            onToggleSolution: () => {},
          }),
        }),
      )
      expectHeading(html)
    }
  })
})
