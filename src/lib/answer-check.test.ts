import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAnswer, explainAnswer, levenshtein } from './answer-check'
import type { ClozeTask, ListenTask, TranslateTask, TypeTask } from './tasks'
import type { Endings, Word, WordEntry } from './types'

function word(kk: string, ru: string = kk, en: string = kk, exRu: string = 'Пример ' + kk + '.', exEn: string = 'Example ' + kk + '.'): Word {
  return { id: 'a:' + kk, catId: 'a', kk, ex: 'Бұл ' + kk + '.', ru: { w: ru, ex: exRu }, en: { w: en, ex: exEn } }
}

function typeTask(kk: string): TypeTask {
  return { key: 'type-1', kind: 'type', stage: 'check', word: word(kk) }
}

function clozeTask(options: Word[], correct: number): ClozeTask {
  return { key: 'cloze-1', kind: 'cloze', stage: 'context', word: options[correct], before: 'Мен', form: options[correct].kk, after: 'оқыдым.', options, correct }
}

function translateTask(options: Word[], correct: number): TranslateTask {
  return { key: 'translate-1', kind: 'translate', stage: 'context', word: options[correct], options, correct }
}

function listenTask(options: Word[], correct: number): ListenTask {
  return { key: 'listen-1', kind: 'listen', stage: 'context', word: options[correct], options, correct }
}

describe('levenshtein', () => {
  it('считает вставки, удаления и замены', () => {
    expect(levenshtein('кітап', 'кітап')).toBe(0)
    expect(levenshtein('кітап', 'кітаб')).toBe(1)
    expect(levenshtein('кітап', 'кіт')).toBe(2)
    expect(levenshtein('кітап', '')).toBe(5)
    expect(levenshtein('', '')).toBe(0)
    expect(levenshtein('сәлем әлем', 'сәлемәлем')).toBe(1)
  })
})

describe('checkAnswer', () => {
  it('верный ответ после normalizeAnswer: регистр и пунктуация не важны', () => {
    expect(checkAnswer('Кітап', 'кітап')).toEqual({ ok: true, expected: 'кітап', actual: 'кітап', layout: false, close: false, distance: 0 })
    expect(checkAnswer('кітап', ' Кітап! ').ok).toBe(true)
    // пустой ожидаемый ответ верным не считается
    expect(checkAnswer('', '').ok).toBe(false)
  })

  it('пробелы значимы: «сәлем әлем» и «сәлемәлем» — разные ответы', () => {
    const res = checkAnswer('сәлем әлем', 'сәлемәлем')
    expect(res.ok).toBe(false)
    expect(res.expected).toBe('сәлем әлем')
    expect(res.actual).toBe('сәлемәлем')
    expect(res.distance).toBe(1)
  })

  it('close: чистое расхождение в пробелах — не опечатка', () => {
    const missing = checkAnswer('сәлем әлем', 'сәлемәлем')
    expect(missing.close).toBe(false)
    const extra = checkAnswer('сәлем', 'сә лем')
    expect(extra.ok).toBe(false)
    expect(extra.close).toBe(false)
    const misplaced = checkAnswer('сәлем әлем', 'сәл ем әлем')
    expect(misplaced.close).toBe(false)
  })

  it('дефис и пробел взаимозаменяемы; для дефисного эталона принимается и слитная форма', () => {
    expect(checkAnswer('аты-жөні', 'аты жөні').ok).toBe(true)
    expect(checkAnswer('аты-жөні', 'атыжөні').ok).toBe(true)
    expect(checkAnswer('аты-жөні', 'аты-жөні').ok).toBe(true)
    expect(checkAnswer('Ата-ана', 'ата ана').ok).toBe(true)
    expect(checkAnswer('аты жөні', 'аты-жөні').ok).toBe(true)
    expect(checkAnswer('аты-жөні', 'атыжөн').ok).toBe(false)
    expect(checkAnswer('сәлем әлем', 'сәлемәлем').ok).toBe(false)
  })

  it('layout: латиница QWERTY в русской раскладке', () => {
    const res = checkAnswer('мектеп', 'vtrntg')
    expect(res.ok).toBe(false)
    expect(res.layout).toBe(true)
    expect(res.close).toBe(false)
    expect(res.actual).toBe('')
  })

  it('layout: латиница в казахской раскладке Windows, включая цифровой ряд', () => {
    const res = checkAnswer('кітап', 'r3nfg')
    expect(res.ok).toBe(false)
    expect(res.layout).toBe(true)
    expect(res.close).toBe(false)
    expect(checkAnswer('сәлем', 'c2ktv').layout).toBe(true)
  })

  it('close: опечатка в одну букву', () => {
    const res = checkAnswer('кітап', 'кітаб')
    expect(res.ok).toBe(false)
    expect(res.layout).toBe(false)
    expect(res.close).toBe(true)
    expect(res.distance).toBe(1)
    // расстояние 2 — уже не опечатка
    const far = checkAnswer('кітап', 'кіт')
    expect(far.close).toBe(false)
    expect(far.distance).toBe(2)
  })

  it('close: у коротких слов (2–3 буквы) разница в букву — уже другое слово', () => {
    for (const [expected, answer] of [
      ['ит', 'ет'],
      ['аю', 'ақ'],
      ['ем', 'ел'],
      ['ми', 'Ши'],
      ['ұлу', 'ұлб'],
    ]) {
      const res = checkAnswer(expected, answer)
      expect(res.ok).toBe(false)
      expect(res.close).toBe(false)
    }
    // 4 буквы — граница, здесь разница в букву ещё считается опечаткой
    expect(checkAnswer('қозы', 'қозб').close).toBe(true)
    expect(checkAnswer('тамыр', 'тамыз').close).toBe(true)
  })

  it('layout и close взаимоисключающие и не срабатывают на верном ответе', () => {
    const ok = checkAnswer('кітап', 'кітап')
    expect(ok.layout).toBe(false)
    expect(ok.close).toBe(false)
    const wrong = checkAnswer('кітап', 'дәптер')
    expect(wrong.layout).toBe(false)
    expect(wrong.close).toBe(false)
  })
})

describe('explainAnswer: задания на ввод (type)', () => {
  it('верный ответ', () => {
    const res = explainAnswer(typeTask('кітап'), 'Кітап!')
    expect(res).toMatchObject({
      ok: true,
      kind: null,
      expected: 'кітап',
      actual: 'кітап',
      right: 'кітап',
      given: 'Кітап!',
      layout: false,
      close: false,
      distance: 0,
    })
  })

  it('пустой ответ', () => {
    const res = explainAnswer(typeTask('кітап'), '   ')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('empty')
    expect(res.expected).toBe('кітап')
    expect(res.actual).toBe('')
    expect(res.distance).toBe(5)
  })

  it('неверная раскладка', () => {
    const res = explainAnswer(typeTask('кітап'), 'r3nfg')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('layout')
    expect(res.layout).toBe(true)
    expect(res.close).toBe(false)
  })

  it('пробел: пропущен, лишний или стоит не там', () => {
    const missing = explainAnswer(typeTask('сәлем әлем'), 'сәлемәлем')
    expect(missing.kind).toBe('space')
    expect(missing.space).toBe('missing')
    expect(missing.close).toBe(false)
    const extra = explainAnswer(typeTask('сәлем'), 'сә лем')
    expect(extra.kind).toBe('space')
    expect(extra.space).toBe('extra')
    const misplaced = explainAnswer(typeTask('сәлем әлем'), 'сәл ем әлем')
    expect(misplaced.kind).toBe('space')
    expect(misplaced.space).toBe('misplaced')
  })

  it('озвончение основы: п/к/қ остаются в основе, а не в окончании', () => {
    const cases: Array<[string, string, string, string]> = [
      ['Сұрақ', 'Сұрағы', 'ы', 'possessive'],
      ['Жауап', 'Жауабы', 'ы', 'possessive'],
      ['Жауап', 'Жауабым', 'ым', 'possessive'],
      ['Жауап', 'Жауабыңыз', 'ыңыз', 'possessive'],
      ['Кітап', 'кітабы', 'ы', 'possessive'],
      ['Кітап', 'кітабымыз', 'ымыз', 'possessive'],
      ['Кітап', 'кітабын', 'ын', 'accusative'],
      ['Мектеп', 'мектебі', 'і', 'possessive'],
      ['Балалық', 'балалығың', 'ың', 'possessive'],
    ]
    for (const [word, answer, ending, grammar] of cases) {
      const res = explainAnswer(typeTask(word), answer)
      expect(res.ok).toBe(false)
      expect(res.kind, word + ' → ' + answer).toBe('ending')
      expect(res.ending, word + ' → ' + answer).toEqual({ right: '', wrong: ending })
      expect(res.grammar, word + ' → ' + answer).toBe(grammar)
      // согласная основы не попадает в нужное окончание
      expect(res.ending?.right).toBe('')
    }
  })

  it('озвончение основы в обратную сторону: форма в эталоне, словарное слово в ответе', () => {
    const res = explainAnswer(typeTask('сұрағы'), 'сұрақ')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: 'ы', wrong: '' })
    expect(res.grammar).toBe('possessive')
    const twoForms = explainAnswer(typeTask('сұрағымыз'), 'сұрағың')
    expect(twoForms.kind).toBe('ending')
    expect(twoForms.ending).toEqual({ right: 'мыз', wrong: 'ң' })
    expect(twoForms.grammar).toBe('possessive')
  })

  it('озвончение не превращает согласную основы в окончание', () => {
    // «сұраған» — другое слово (причастие от сұрау), а не форма «сұрақ» с окончанием -ған
    const res = explainAnswer(typeTask('сұрақ'), 'сұраған')
    expect(res.kind).toBe('word')
    expect(res.ending).toBeUndefined()
  })

  it('пары разных слов с озвончением в первом расхождении — «не то слово», а не окончание', () => {
    const pairs: Array<[string, string]> = [
      ['қақпа', 'қағу'],
      ['қақпашы', 'қағу'],
      ['жаттықтыру', 'жаттығу'],
      ['тақия', 'тағу'],
      ['апта', 'абырой'],
      ['ақын', 'ағаш'],
      ['ақын', 'аға'],
      ['екі', 'егер'],
      ['сапар', 'сабақ'],
    ]
    for (const [first, second] of pairs) {
      for (const [expected, answer] of [
        [first, second],
        [second, first],
      ] as Array<[string, string]>) {
        const res = explainAnswer(typeTask(expected), answer)
        expect(res.kind, expected + ' → ' + answer).toBe('word')
        expect(res.ending, expected + ' → ' + answer).toBeUndefined()
        expect(res.grammar, expected + ' → ' + answer).toBeUndefined()
      }
    }
  })

  it('двухбуквенная основа «ақ» после озвончения не даёт окончание', () => {
    // Правило «не меньше двух совпавших букв до озвончённой согласной» отсекает основу из 2 букв.
    for (const [expected, answer] of [
      ['ақ', 'ағы'],
      ['ағы', 'ақ'],
      ['ақ', 'ағым'],
      ['ақ', 'ағын'],
    ] as Array<[string, string]>) {
      const res = explainAnswer(typeTask(expected), answer)
      expect(res.kind, expected + ' → ' + answer).toBe('word')
      expect(res.ending, expected + ' → ' + answer).toBeUndefined()
    }
  })

  it('неверное окончание с разделом грамматики (дательный падеж)', () => {
    const res = explainAnswer(typeTask('мектепке'), 'мектеп')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: 'ке', wrong: '' })
    expect(res.grammar).toBe('dative')
    expect(res.expected).toBe('мектепке')
    expect(res.given).toBe('мектеп')
  })

  it('неверное окончание с разделом грамматики (местный падеж)', () => {
    const res = explainAnswer(typeTask('мектепте'), 'мектеп')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: 'те', wrong: '' })
    expect(res.grammar).toBe('locative')
    expect(res.close).toBe(false)
  })

  it('замена последней буквы — опечатка, а не окончание', () => {
    const cases: Array<[string, string]> = [
      ['кітап', 'кітаб'],
      ['мектеп', 'мектеб'],
      ['дәрігер', 'дәрігел'],
      ['қарға', 'Қарта'],
      ['терек', 'Терең'],
      ['сиыр', 'сиыб'],
      ['қозы', 'қозб'],
    ]
    for (const [word, answer] of cases) {
      const res = explainAnswer(typeTask(word), answer)
      expect(res.ok).toBe(false)
      expect(res.kind).toBe('typo')
      expect(res.close).toBe(true)
      expect(res.ending).toBeUndefined()
      expect(res.grammar).toBeUndefined()
      expect(res.distance).toBe(1)
      expect(res.layout).toBe(false)
    }
    // 3 буквы — опечатка не выделяется, это просто другое слово
    const short = explainAnswer(typeTask('ұлу'), 'ұлб')
    expect(short.kind).toBe('word')
    expect(short.close).toBe(false)
    expect(short.ending).toBeUndefined()
  })

  it('опечатка в одну букву', () => {
    const res = explainAnswer(typeTask('мектеп'), 'нектеп')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('typo')
    expect(res.close).toBe(true)
    expect(res.distance).toBe(1)
    expect(res.layout).toBe(false)
  })

  it('разные слова — «не то слово», а не «другая форма»', () => {
    for (const [word, answer] of [
      ['қақпа', 'қақпашы'],
      ['дәрігер', 'дәріхана'],
      ['кітап', 'кітапхана'],
    ]) {
      const res = explainAnswer(typeTask(word), answer)
      expect(res.ok).toBe(false)
      expect(res.kind).toBe('word')
      expect(res.ending).toBeUndefined()
      expect(res.close).toBe(false)
    }
  })

  it('известное окончание — «неверное окончание», словообразовательный суффикс — другое слово', () => {
    const ending = explainAnswer(typeTask('мектепке'), 'мектептен')
    expect(ending.ok).toBe(false)
    expect(ending.kind).toBe('ending')
    expect(ending.ending).toEqual({ right: 'ке', wrong: 'тен' })
    expect(ending.grammar).toBe('dative')
    expect(ending.close).toBe(false)
    const derived = explainAnswer(typeTask('қақпа'), 'қақпашы')
    expect(derived.kind).toBe('word')
    expect(derived.ending).toBeUndefined()
  })

  it('другое слово', () => {
    const res = explainAnswer(typeTask('кітап'), 'дәптер')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('word')
    expect(res.expected).toBe('кітап')
    expect(res.actual).toBe('дәптер')
  })

  it('небуквенный ввод после нормализации — «не то слово», а не «пусто»', () => {
    const res = explainAnswer(typeTask('кітап'), '!!!')
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('word')
    expect(res.actual).toBe('')
  })

  it('пользовательский словарь окончаний задаёт грамматику', () => {
    const endings = { groups: [{ id: 'custom', grammar: 'style', ru: 'особый случай', en: 'special case', forms: ['-қа'] }] }
    const res = explainAnswer(typeTask('мектепқа'), 'мектептен', { endings })
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: 'қа', wrong: 'тен' })
    expect(res.grammar).toBe('style')
  })
})

describe('explainAnswer: озвончение на реальном словаре', () => {
  const dataDir = fileURLToPath(new URL('../../data/', import.meta.url))
  const endings = JSON.parse(fs.readFileSync(path.join(dataDir, 'endings.json'), 'utf8')) as Endings
  const wordsDir = path.join(dataDir, 'words')
  const categories = new Map<string, string[]>()
  for (const file of fs.readdirSync(wordsDir)) {
    if (!file.endsWith('.json')) continue
    const data = JSON.parse(fs.readFileSync(path.join(wordsDir, file), 'utf8')) as { id: string; words: WordEntry[] }
    const lemmas = new Set<string>()
    for (const w of data.words) {
      // Сравнение без учёта регистра: слова в данных могут быть в любом регистре.
      const kk = w.kk.trim().toLowerCase()
      if (/^[а-яәғқңөұүһі]+$/.test(kk)) lemmas.add(kk)
    }
    categories.set(data.id, [...lemmas])
  }
  const VOICING: Record<string, string> = { п: 'б', к: 'г', қ: 'ғ' }
  const isVoicingPair = (a: string | undefined, b: string | undefined): boolean =>
    !!a && !!b && (VOICING[a] === b || VOICING[b] === a)

  it('пары разных лемм одной темы с озвончением в первом расхождении — не ending и не form', () => {
    const bad: string[] = []
    for (const [cat, lemmas] of categories) {
      for (const a of lemmas) {
        for (const b of lemmas) {
          if (a === b) continue
          let p = 0
          while (p < a.length && p < b.length && a[p] === b[p]) p++
          if (!isVoicingPair(a[p], b[p])) continue
          const res = explainAnswer(typeTask(a), b, { endings })
          if (res.kind === 'ending' || res.kind === 'form') {
            bad.push(cat + ': ' + a + ' → ' + b + ' :: ' + res.kind + ' ' + JSON.stringify(res.ending))
          }
        }
      }
    }
    expect(bad).toEqual([])
  })
})

describe('explainAnswer: cloze', () => {
  const options = [word('кітап', 'книга', 'book'), word('дәптер', 'тетрадь', 'notebook'), word('қалам', 'ручка', 'pen')]

  it('верный вариант', () => {
    const res = explainAnswer(clozeTask(options, 0), 0)
    expect(res).toMatchObject({
      ok: true,
      kind: null,
      expected: 'кітап',
      actual: 'кітап',
      right: 'кітап',
      given: 'кітап',
      correct: 0,
      picked: 0,
      layout: false,
      close: false,
      distance: 0,
    })
  })

  it('неверный вариант: другое слово', () => {
    const res = explainAnswer(clozeTask(options, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('word')
    expect(res.right).toBe('кітап')
    expect(res.given).toBe('дәптер')
    expect(res.correct).toBe(0)
    expect(res.picked).toBe(1)
    expect(res.distance).toBeGreaterThan(1)
  })

  it('неверный вариант: форма того же слова с известным окончанием', () => {
    const forms = [word('кітап'), word('кітапты'), word('дәптер')]
    const res = explainAnswer(clozeTask(forms, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: '', wrong: 'ты' })
    expect(res.grammar).toBe('accusative')
    expect(res.picked).toBe(1)
    expect(res.correct).toBe(0)
  })

  it('неверный вариант: перестановка букв на расстоянии 2 — другое слово', () => {
    const forms = [word('кітап'), word('кітпа'), word('дәптер')]
    const res = explainAnswer(clozeTask(forms, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('word')
    expect(res.ending).toBeUndefined()
    expect(res.close).toBe(false)
  })

  it('неверный вариант: форма того же слова с озвончением основы', () => {
    const forms = [word('кітап'), word('кітабы'), word('дәптер')]
    const res = explainAnswer(clozeTask(forms, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('ending')
    expect(res.ending).toEqual({ right: '', wrong: 'ы' })
    expect(res.grammar).toBe('possessive')
    expect(res.ending?.right).toBe('')
  })

  it('неверный вариант: опечатка в одну букву сохраняет kind typo и close', () => {
    const forms = [word('кітап'), word('кітаб'), word('дәптер')]
    const res = explainAnswer(clozeTask(forms, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('typo')
    expect(res.close).toBe(true)
    expect(res.ending).toBeUndefined()
    expect(res.distance).toBe(1)
    expect(res.picked).toBe(1)
  })

  it('строковый ответ сравнивается с текстом варианта', () => {
    const res = explainAnswer(clozeTask(options, 0), 'Кітап')
    expect(res.ok).toBe(true)
    expect(res.picked).toBe(0)
  })

  it('несуществующий индекс или текст — выбор не распознан', () => {
    for (const answer of [-1, 99, 1.5, 'нет такого']) {
      const res = explainAnswer(clozeTask(options, 0), answer)
      expect(res.ok).toBe(false)
      expect(res.kind).toBe('choice')
      expect(res.correct).toBe(0)
      expect(res.picked).toBeUndefined()
    }
  })
})

describe('explainAnswer: translate', () => {
  const options = [
    word('кітап', 'книга', 'book', 'Я читаю книгу.', 'I am reading a book.'),
    word('дәптер', 'тетрадь', 'notebook', 'Я читаю тетрадь.', 'I am reading a notebook.'),
    word('хат', 'письмо', 'letter', 'Я читаю письмо.', 'I am reading a letter.'),
  ]

  it('верный перевод на русском и английском', () => {
    const ru = explainAnswer(translateTask(options, 0), 0)
    expect(ru.ok).toBe(true)
    expect(ru.kind).toBeNull()
    expect(ru.right).toBe('Я читаю книгу.')
    expect(ru.given).toBe('Я читаю книгу.')
    expect(ru.correct).toBe(0)
    expect(ru.picked).toBe(0)
    const en = explainAnswer(translateTask(options, 0), 0, { lang: 'en' })
    expect(en.ok).toBe(true)
    expect(en.right).toBe('I am reading a book.')
  })

  it('неверный вариант: причина «не тот перевод»', () => {
    const res = explainAnswer(translateTask(options, 0), 2)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('translation')
    expect(res.right).toBe('Я читаю книгу.')
    expect(res.given).toBe('Я читаю письмо.')
    expect(res.expected).toBe('я читаю книгу.')
    expect(res.actual).toBe('я читаю письмо.')
    expect(res.layout).toBe(false)
    expect(res.close).toBe(false)
    expect(res.distance).toBeGreaterThan(1)
    expect(res.correct).toBe(0)
    expect(res.picked).toBe(2)
  })

  it('язык интерфейса влияет на варианты и ответ', () => {
    const res = explainAnswer(translateTask(options, 0), 1, { lang: 'en' })
    expect(res.kind).toBe('translation')
    expect(res.right).toBe('I am reading a book.')
    expect(res.given).toBe('I am reading a notebook.')
  })
})

describe('explainAnswer: listen', () => {
  const options = [
    word('кітап', 'книга', 'book'),
    word('дәптер', 'тетрадь', 'notebook'),
    word('хат', 'письмо', 'letter'),
  ]

  it('верный вариант', () => {
    const res = explainAnswer(listenTask(options, 0), 0)
    expect(res.ok).toBe(true)
    expect(res.kind).toBeNull()
    expect(res.right).toBe('книга')
    expect(res.given).toBe('книга')
    expect(res.correct).toBe(0)
    expect(res.picked).toBe(0)
  })

  it('неверный вариант: другое слово', () => {
    const res = explainAnswer(listenTask(options, 0), 1)
    expect(res.ok).toBe(false)
    expect(res.kind).toBe('word')
    expect(res.right).toBe('книга')
    expect(res.given).toBe('тетрадь')
    expect(res.expected).toBe('книга')
    expect(res.actual).toBe('тетрадь')
    expect(res.correct).toBe(0)
    expect(res.picked).toBe(1)
  })

  it('английский интерфейс показывает английские переводы', () => {
    const res = explainAnswer(listenTask(options, 0), 2, { lang: 'en' })
    expect(res.ok).toBe(false)
    expect(res.right).toBe('book')
    expect(res.given).toBe('letter')
  })
})
