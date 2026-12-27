import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { Lang } from '@/lib/types'
import { SpeakButton } from './SpeakButton'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const SRC = fileURLToPath(new URL('..', import.meta.url))

// Казахский голос в системе: без него SpeakButton возвращает null.
const fakeSpeech = {
  getVoices: () => [{ lang: 'kk-KZ' } as SpeechSynthesisVoice],
  addEventListener: () => {},
  removeEventListener: () => {},
  cancel: () => {},
  speak: () => {},
}
const fakeWindow = { speechSynthesis: fakeSpeech }

beforeAll(() => {
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true })
})

afterAll(() => {
  delete (globalThis as { window?: unknown }).window
})

function render(lang: Lang, text: string): string {
  return renderToStaticMarkup(h(I18nProvider, { lang, children: h(SpeakButton, { text }) }))
}

function buttonOf(html: string): { attrs: string; inner: string } {
  const m = /<button\b([^>]*)>([\s\S]*?)<\/button>/.exec(html)
  expect(m, 'кнопка озвучки не отрисована: ' + html).not.toBeNull()
  return { attrs: m?.[1] ?? '', inner: m?.[2] ?? '' }
}

function textOf(inner: string): string {
  return inner
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

describe('кнопка озвучки: доступное имя из содержимого, казахское слово с lang="kk"', () => {
  it('на русском интерфейсе имя — «Прослушать: әке», слово в узле lang="kk", aria-label нет', () => {
    const { attrs, inner } = buttonOf(render('ru', 'әке'))
    expect(attrs).not.toContain('aria-label')
    expect(attrs).toContain('title="Прослушать"')
    expect(inner).toContain('<span lang="kk">әке</span>')
    expect(textOf(inner)).toBe('Прослушать: әке')
  })

  it('на английском интерфейсе подпись на английском, слово по-прежнему lang="kk"', () => {
    const { attrs, inner } = buttonOf(render('en', 'әке'))
    expect(attrs).not.toContain('aria-label')
    expect(inner).toContain('<span lang="kk">әке</span>')
    expect(textOf(inner)).toBe('Listen: әке')
  })

  it('иконка скрыта от скринридера и стоит перед .sr-only (тач-цель по правилу в index.css)', () => {
    const { inner } = buttonOf(render('ru', 'әке'))
    expect(inner).toMatch(/<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>\s*<span class="sr-only">/)
    // Подпись интерфейса не помечена lang="kk" — размечен только казахский текст.
    expect(inner.match(/lang="kk"/g)).toHaveLength(1)
  })
})

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sources(full))
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full)
  }
  return out
}

describe('кнопка озвучки: разметка и места использования не откатываются', () => {
  it('SpeakButton не задаёт имя через aria-label', () => {
    const src = readFileSync(join(HERE, 'SpeakButton.tsx'), 'utf8')
    expect(src).not.toContain('aria-label')
    expect(src).toContain('<Volume2 className="size-4" aria-hidden="true" />')
    expect(src).toMatch(/<span className="sr-only">\s*\{t\('common\.speak'\)\}: <span lang="kk">\{text\}<\/span>\s*<\/span>/)
  })

  it('все места использования передают казахский текст (8 вызовов)', () => {
    const usages: Array<{ file: string; text: string }> = []
    for (const file of sources(SRC)) {
      const src = readFileSync(file, 'utf8')
      const re = /<SpeakButton\b[^>]*\btext=\{([^}]+)\}/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src))) {
        usages.push({ file: relative(SRC, file).replace(/\\/g, '/'), text: (m[1] ?? '').trim() })
      }
    }
    expect(usages).toHaveLength(8)
    const kazakhFields = new Set(['word.kk', 'word.ex', 'line.kk', 'speak', 'question.word.kk', 'option.kk'])
    for (const u of usages) {
      expect(kazakhFields.has(u.text), u.file + ': SpeakButton text={' + u.text + '}').toBe(true)
    }
    expect(usages.filter((u) => u.text === 'word.ex').map((u) => u.file).sort()).toEqual([
      'components/dict/WordItem.tsx',
      'pages/Session.tsx',
    ])
    // «Скорость» озвучивает казахский вопрос и казахские варианты ответа.
    expect(usages.filter((u) => u.file === 'components/games/SpeedGame.tsx').map((u) => u.text).sort()).toEqual([
      'option.kk',
      'question.word.kk',
    ])
    // Options в Session получает speak только для казахского word.kk (вопрос «переведи на казахский» — без озвучки).
    const session = readFileSync(join(SRC, 'pages', 'Session.tsx'), 'utf8')
    const speaks = [...session.matchAll(/\bspeak=\{([^}]+)\}/g)].map((m) => (m[1] ?? '').trim())
    expect(speaks).toEqual(['toKk ? undefined : word.kk'])
  })
})
