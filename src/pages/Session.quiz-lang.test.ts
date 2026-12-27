import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { QuizTask } from '@/lib/tasks'
import type { Lang, QuizItem } from '@/lib/types'
import { QuizView, hasKazakhLetters } from './Session'

interface QuizFile {
  id: string
  items: QuizItem[]
}

const readQuiz = (name: string): QuizFile =>
  JSON.parse(readFileSync(fileURLToPath(new URL('../../data/quiz/' + name, import.meta.url)), 'utf8')) as QuizFile

const QUIZ_DIR = fileURLToPath(new URL('../../data/quiz/', import.meta.url))

function taskOf(item: QuizItem): QuizTask {
  return { key: 'quiz-test', kind: 'quiz', stage: 'grammar', item }
}

const noop = () => {}

function render(item: QuizItem, lang: Lang): string {
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang,
      children: h(QuizView, {
        task: taskOf(item),
        checked: false,
        ok: false,
        grade: noop,
        onNext: noop,
        nextLabel: 'next',
        primaryRef: { current: null },
      }),
    }),
  )
}

interface OptionButton {
  attrs: string
  text: string
}

/** Кнопки вариантов ответа: атрибуты и текст варианта (без номера). */
function optionButtons(html: string): OptionButton[] {
  const out: OptionButton[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const attrs = m[1] ?? ''
    const inner = m[2] ?? ''
    const text = /<span class="min-w-0 flex-1">([\s\S]*?)<\/span>/.exec(inner)?.[1] ?? ''
    out.push({ attrs, text: text.replace(/<[^>]*>/g, '') })
  }
  return out
}

const hasKkClass = (attrs: string) => /class="[^"]*\bkk\b[^"]*"/.test(attrs)
const hasLangKk = (attrs: string) => /\blang="kk"/.test(attrs)

describe('викторина: lang="kk" и класс kk ставятся по каждому варианту', () => {
  it('казахские буквы определяются, русские и цифры — нет', () => {
    for (const text of ['кітап туралы', 'Әке', 'сөз', 'Үй', 'қала', 'ғалым', 'ұстаз', 'өзен', 'һава']) {
      expect(hasKazakhLetters(text), text).toBe(true)
    }
    for (const text of ['именительный (кто/что)', 'родительный', 'дательный', 'местный', '25', 'after the lesson', '']) {
      expect(hasKazakhLetters(text), text).toBe(false)
    }
  })

  it('postposition.json idx 1: русские варианты из options.kk не получают lang="kk" и класс kk', () => {
    const item = readQuiz('postposition.json').items[1]
    expect(item?.options).toHaveProperty('kk')
    const buttons = optionButtons(render(item as QuizItem, 'ru'))
    expect(buttons).toHaveLength(4)
    expect(buttons.map((b) => b.text).sort()).toEqual([...((item as QuizItem).options as { kk: string[] }).kk].sort())
    for (const b of buttons) {
      expect(b.attrs, b.text).not.toMatch(/\blang=/)
      expect(hasKkClass(b.attrs), b.text).toBe(false)
    }
  })

  it('EN-режим: русские значения options.kk тоже без lang="kk"', () => {
    const item = readQuiz('postposition.json').items[1] as QuizItem
    for (const b of optionButtons(render(item, 'en'))) {
      expect(b.attrs, b.text).not.toMatch(/\blang=/)
      expect(hasKkClass(b.attrs), b.text).toBe(false)
    }
  })

  it('казахский набор (postposition.json idx 2) весь получает lang="kk" и класс kk', () => {
    const item = readQuiz('postposition.json').items[2] as QuizItem
    const buttons = optionButtons(render(item, 'ru'))
    expect(buttons).toHaveLength(4)
    for (const b of buttons) {
      expect(hasLangKk(b.attrs), b.text).toBe(true)
      expect(hasKkClass(b.attrs), b.text).toBe(true)
    }
  })

  it('смешанный набор размечается по варианту, а не по ключу options.kk', () => {
    const item: QuizItem = {
      options: { kk: ['кітап туралы', 'родительный', '25', 'книга'] },
      correct: 0,
      ru: { q: 'Вопрос', why: 'Пояснение' },
      en: { q: 'Question', why: 'Explanation' },
    }
    const buttons = optionButtons(render(item, 'ru'))
    expect(buttons).toHaveLength(4)
    for (const b of buttons) {
      const kk = hasKazakhLetters(b.text)
      expect(hasLangKk(b.attrs), b.text).toBe(kk)
      expect(hasKkClass(b.attrs), b.text).toBe(kk)
    }
  })

  it('все наборы options.kk из data/quiz: разметка совпадает с наличием казахских букв в варианте', () => {
    let sets = 0
    for (const name of readdirSync(QUIZ_DIR).filter((f) => f.endsWith('.json'))) {
      const file = readQuiz(name)
      file.items.forEach((item, idx) => {
        if (!('kk' in item.options)) return
        sets += 1
        const buttons = optionButtons(render(item, 'ru'))
        expect(buttons, name + ' idx ' + idx).toHaveLength(item.options.kk.length)
        for (const b of buttons) {
          const kk = hasKazakhLetters(b.text)
          expect(hasLangKk(b.attrs), name + ' idx ' + idx + ': ' + b.text).toBe(kk)
          expect(hasKkClass(b.attrs), name + ' idx ' + idx + ': ' + b.text).toBe(kk)
        }
      })
    }
    expect(sets).toBeGreaterThanOrEqual(79)
  })
})
