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
const QUIZ_FILES = readdirSync(QUIZ_DIR).filter((f) => f.endsWith('.json'))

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
const hasAnyLang = (attrs: string) => /\blang=/.test(attrs)

/** Наборы вариантов квиза: казахский (ключ kk) или переведённый (ru + en). */
type TrOptions = { ru: string[]; en: string[] }
const isKkSet = (item: QuizItem): item is QuizItem & { options: { kk: string[] } } => 'kk' in item.options
const isTrSet = (item: QuizItem): item is QuizItem & { options: TrOptions } => !('kk' in item.options)

function itemOf<O extends QuizItem['options']>(options: O): QuizItem & { options: O } {
  return { options, correct: 0, ru: { q: 'Вопрос', why: 'Пояснение' }, en: { q: 'Question', why: 'Explanation' } }
}

describe('викторина: разметка вариантов зависит от формы набора', () => {
  it('казахские буквы определяются, русские и цифры — нет', () => {
    for (const text of ['кітап туралы', 'Әке', 'сөз', 'Үй', 'қала', 'ғалым', 'ұстаз', 'өзен', 'һава']) {
      expect(hasKazakhLetters(text), text).toBe(true)
    }
    for (const text of ['именительный (кто/что)', 'родительный', 'дательный', 'местный', '25', 'after the lesson', '']) {
      expect(hasKazakhLetters(text), text).toBe(false)
    }
  })

  it('набор options.kk: класс kk у всех вариантов, lang="kk" — только у вариантов с казахскими буквами', () => {
    // Смесь казахских слов, русских названий, цифр и кириллицы без казахских букв.
    const item = itemOf({ kk: ['кітап туралы', 'родительный', '25', 'книга'] })
    for (const lang of ['ru', 'en'] as const) {
      const buttons = optionButtons(render(item, lang))
      expect(buttons, lang).toHaveLength(4)
      for (const b of buttons) {
        expect(hasKkClass(b.attrs), lang + ': вес набора kk: ' + b.text).toBe(true)
        expect(hasLangKk(b.attrs), lang + ': lang="kk" по буквам: ' + b.text).toBe(hasKazakhLetters(b.text))
      }
      // Русские значения в kk-наборе не читаются казахским голосом.
      expect(buttons.filter((b) => !hasKazakhLetters(b.text)).every((b) => !hasAnyLang(b.attrs))).toBe(true)
    }
  })

  it('набор options.kk целиком казахский: все варианты получают класс kk и lang="kk"', () => {
    const item = itemOf({ kk: ['кітап туралы', 'кітапқа туралы', 'кітапта туралы', 'кітаптың туралы'] })
    for (const lang of ['ru', 'en'] as const) {
      const buttons = optionButtons(render(item, lang))
      expect(buttons, lang).toHaveLength(4)
      for (const b of buttons) {
        expect(hasKkClass(b.attrs), b.text).toBe(true)
        expect(hasLangKk(b.attrs), b.text).toBe(true)
      }
    }
  })

  it('наборы options.ru/en с казахскими буквами в цитатах не размечаются: ни lang, ни класса kk', () => {
    const item = itemOf({
      ru: ['после «м», «н», «ң»', 'до урока', '-ып/-іп/-п'],
      en: ['after «м», «н», «ң»', 'before the lesson', '-ып/-іп/-п'],
    })
    for (const lang of ['ru', 'en'] as const) {
      const buttons = optionButtons(render(item, lang))
      expect(buttons, lang).toHaveLength(3)
      expect(buttons.map((b) => b.text).sort(), lang).toEqual(item.options[lang].slice().sort())
      for (const b of buttons) {
        expect(hasAnyLang(b.attrs), lang + ': lang у переведённого набора: ' + b.text).toBe(false)
        expect(hasKkClass(b.attrs), lang + ': класс kk у переведённого набора: ' + b.text).toBe(false)
      }
    }
  })

  it('все наборы options.kk из data/quiz (RU и EN): класс kk у всех вариантов, lang="kk" — по казахским буквам', () => {
    let items = 0
    let sets = 0
    for (const name of QUIZ_FILES) {
      const file = readQuiz(name)
      file.items.forEach((item, idx) => {
        items += 1
        if (!isKkSet(item)) return
        sets += 1
        const where = name + ' idx ' + idx
        const texts = item.options.kk.slice().sort()
        for (const lang of ['ru', 'en'] as const) {
          const buttons = optionButtons(render(item, lang))
          expect(buttons, where + ' (' + lang + ')').toHaveLength(item.options.kk.length)
          expect(buttons.map((b) => b.text).sort(), where + ' (' + lang + ')').toEqual(texts)
          for (const b of buttons) {
            expect(hasKkClass(b.attrs), where + ' класс kk: ' + b.text).toBe(true)
            expect(hasLangKk(b.attrs), where + ' lang="kk": ' + b.text).toBe(hasKazakhLetters(b.text))
          }
        }
      })
    }
    expect(items).toBeGreaterThanOrEqual(112)
    // Набор «падежи после үшін» (data/quiz/postposition.json) переведён на options.ru/en:
    // русские названия падежей в английской версии показывались по-русски.
    expect(sets).toBeGreaterThanOrEqual(78)
  })

  it('все наборы options.ru/en из data/quiz (RU и EN): ни lang, ни класса kk у вариантов', () => {
    let items = 0
    let sets = 0
    for (const name of QUIZ_FILES) {
      const file = readQuiz(name)
      file.items.forEach((item, idx) => {
        items += 1
        if (!isTrSet(item)) return
        sets += 1
        const where = name + ' idx ' + idx
        for (const lang of ['ru', 'en'] as const) {
          const expected = item.options[lang].slice().sort()
          const buttons = optionButtons(render(item, lang))
          expect(buttons, where + ' (' + lang + ')').toHaveLength(expected.length)
          expect(buttons.map((b) => b.text).sort(), where + ' (' + lang + ')').toEqual(expected)
          for (const b of buttons) {
            expect(hasAnyLang(b.attrs), where + ' (' + lang + '): ' + b.text).toBe(false)
            expect(hasKkClass(b.attrs), where + ' (' + lang + '): ' + b.text).toBe(false)
          }
        }
      })
    }
    expect(items).toBeGreaterThanOrEqual(112)
    expect(sets).toBeGreaterThanOrEqual(33)
  })
})
