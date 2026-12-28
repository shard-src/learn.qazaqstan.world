import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { KAZAKH_LETTERS } from '@/components/KazakhKeyboard'
import type { TypedQuestion as TypedQuestionModel } from '@/lib/leveltest'
import type { Lang } from '@/lib/types'

// Страница теста тянет загрузку данных, хранилище и маршрутизацию: вопрос с вводом слова
// проверяется в отрыве от них, как ResultView в LevelTest.result.test.ts.
vi.mock('@/app/data', () => ({
  useCourse: () => ({ categories: [], grammar: [] }),
  dataClient: {},
  useAsync: () => ({ data: null, loading: false, error: false, retry: () => {} }),
}))
vi.mock('@/app/store', () => ({ useStore: () => ({ state: {}, update: () => {} }) }))
vi.mock('@/app/router', () => ({ useRoute: () => ({ segments: [] }), navigate: () => {}, Link: 'a' }))

import { TypedQuestion } from './LevelTest'

const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
const flatSrc = flat(src)

/** Открывающий тег элемента, найденного по регулярному выражению. */
function tag(html: string, re: RegExp): string {
  const match = re.exec(html)
  expect(match, 'тег не найден: ' + re).not.toBeNull()
  return (match as RegExpExecArray)[0]
}

const question: TypedQuestionModel = {
  key: 'greetings:сәлем',
  kind: 'vocab',
  topic: 'greetings',
  q: { ru: 'Впишите пропущенное слово', en: 'Fill in the missing word' },
  why: { ru: 'Сәлем — «привет»', en: 'Сәлем — “hi”' },
  wordId: 'greetings:сәлем',
  typed: {
    before: 'Сәлем,',
    form: 'досым',
    after: 'қалың қалай?',
    ru: 'Привет, друг, как дела?',
    en: 'Hello, friend, how are you?',
  },
}

/** Разметка вопроса с вводом: typed — введённое слово (null — ответ ещё не дан). */
function render(typed: string | null, lang: Lang = 'ru'): string {
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang,
      children: h(TypedQuestion, { question, index: 4, total: 20, typed, onType: () => {}, onNext: () => {} }),
    }),
  )
}

describe('тест уровня: словарный вопрос с вводом слова до ответа', () => {
  const html = render(null)

  it('карточка вопроса: вид «Словарь», задание — подпись поля ввода', () => {
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Вопрос теста"')
    expect(html).toContain('Словарь')
    expect(html).toContain('<label for="test-answer" class="break-words text-title">Впишите пропущенное слово</label>')
  })

  it('казахское предложение с пропуском помечено lang="kk", перевод — на языке интерфейса', () => {
    expect(html).toMatch(
      /<p class="kk break-words text-title" lang="kk">Сәлем, (?:<!-- -->)?<span class="[^"]*border-dashed[^"]*border-primary[^"]*">\u00A0<\/span>(?:<!-- -->)? қалың қалай\?<\/p>/,
    )
    expect(html).toContain('<p class="mt-1 text-muted-foreground">Привет, друг, как дела?</p>')
  })

  it('поле ввода казахское: без автозаполнения и проверки орфографии, с подсказкой', () => {
    const input = tag(html, /<input[^>]*id="test-answer"[^>]*>/)
    expect(input).toMatch(/class="[^"]*\bkk h-12 text-heading"/)
    expect(input).toContain('lang="kk"')
    expect(input).toContain('placeholder="Введите слово"')
    // renderToStaticMarkup отдаёт имена атрибутов как в JSX; в браузере они приводятся к нижнему регистру
    expect(input).toContain('autoComplete="off"')
    expect(input).toContain('autoCapitalize="off"')
    expect(input).toContain('autoCorrect="off"')
    expect(input).toContain('spellCheck="false"')
    expect(input).toContain('inputMode="text"')
    expect(input).toContain('enterKeyHint="done"')
    expect(input).toContain('value=""')
    // атрибута disabled нет (в классах есть только вариант disabled:*)
    expect(input).not.toMatch(/\sdisabled(=|>|\s)/)
  })

  it('казахская клавиатура и кнопка «Проверить» на месте, разбора и «Дальше» ещё нет', () => {
    expect(html).toContain('aria-label="Казахские буквы"')
    for (const letter of KAZAKH_LETTERS) expect(html, letter).toContain('>' + letter + '</button>')
    const submit = tag(html, /<button[^>]*type="submit"[^>]*>/)
    expect(submit).toContain('disabled')
    expect(html).toContain('>Проверить ответ</button>')
    expect(html).not.toContain('Почему так')
    expect(html).not.toContain('>Дальше</button>')
  })

  it('английский интерфейс: те же элементы с английскими подписями', () => {
    const en = render(null, 'en')
    expect(en).toContain('Vocabulary')
    expect(en).toContain('>Fill in the missing word</label>')
    expect(en).toContain('<p class="mt-1 text-muted-foreground">Hello, friend, how are you?</p>')
    expect(en).toContain('placeholder="Type the word"')
    expect(en).toContain('aria-label="Kazakh letters"')
    expect(en).toContain('>Check answer</button>')
  })
})

describe('тест уровня: словарный вопрос с вводом слова после ответа', () => {
  it('верный ответ: в пропуске слово из предложения, разбор и «Дальше», поле заблокировано', () => {
    const html = render('досым')
    expect(html).toMatch(/<span class="[^"]*border-success[^"]*">досым<\/span>/)
    const input = tag(html, /<input[^>]*id="test-answer"[^>]*>/)
    expect(input).toContain('disabled')
    expect(input).toContain('value="досым"')
    // клавиатура и «Проверить» больше не нужны
    expect(html).not.toContain('Казахские буквы')
    expect(html).not.toContain('Проверить ответ')
    // разбор: верно и почему
    expect(html).toContain('aria-label="Верно"')
    expect(html).toContain('Почему так:</strong> Сәлем — «привет»')
    expect(html).toContain('>Дальше</button>')
    expect(html).toContain('scroll-mt-32')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('>Верно. Сәлем — «привет»</div>')
  })

  it('неверный ответ: причина ошибки, верное слово в пропуске и «Неверно»', () => {
    const html = render('кітап')
    expect(html).toMatch(/<span class="[^"]*border-destructive[^"]*">досым<\/span>/)
    expect(html).toContain('aria-label="Неверно"')
    expect(html).toContain('Это не то слово.')
    expect(html).toContain('Почему так:</strong> Сәлем — «привет»')
    expect(html).toContain('>Неверно. Это не то слово. Сәлем — «привет»</div>')
    expect(html).toContain('>Дальше</button>')
  })

  it('неверный ответ на английском: причина и верное слово те же', () => {
    const html = render('кітап', 'en')
    expect(html).toContain('aria-label="Wrong"')
    expect(html).toContain('That is not the right word.')
    expect(html).toMatch(/<span class="[^"]*border-destructive[^"]*">досым<\/span>/)
    expect(html).toContain('>Next</button>')
  })
})

describe('тест уровня: страница и вопрос с вводом слова', () => {
  it('вопрос с вводом рисуется отдельно от вопроса с выбором', () => {
    expect(flatSrc).toContain('isTypedQuestion(question) ? ( <TypedQuestion')
    expect(flatSrc).toContain(': ( <ChoiceQuestion')
  })

  it('ответ с вводом принимается только у вопроса с вводом и только один раз', () => {
    expect(flatSrc).toContain('if (!q || isTypedQuestion(q) || picked !== null) return')
    expect(flatSrc).toContain('if (!q || !isTypedQuestion(q) || typed !== null) return')
    // верность ответа считается по форме слова в предложении, карточка слова обновляется
    expect(flatSrc).toContain('const ok = explainAnswer(typedTask(q), value).ok')
    expect(flatSrc).toContain('update((s) => gradeWord(s, q.wordId, ok))')
  })

  it('«Дальше», прогресс и клавиша Enter считают ответом и вариант, и введённое слово', () => {
    expect(flatSrc).toContain('const answered = picked !== null || typed !== null')
    expect(flatSrc).toContain('if (!answered || !level) return')
    expect(flatSrc).toContain('index + (answered ? 1 : 0)')
    expect(flatSrc).toContain("if (e.key === 'Enter' && tag !== 'BUTTON' && keys.answered) {")
  })

  it('черновик хранит введённое слово и сбрасывает его при переходе к следующему вопросу', () => {
    expect(flatSrc).toContain('setTyped(saved.typed)')
    expect(flatSrc).toContain('setIndex(index + 1) setPicked(null) setTyped(null) return')
    expect(flatSrc).toContain('answers, picked, typed, })')
    expect(flatSrc).toContain('}, [phase, level, questions, index, answers, picked, typed])')
  })
})
