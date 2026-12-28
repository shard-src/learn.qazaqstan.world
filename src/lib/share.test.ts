import '@/i18n/lesson'
import '@/i18n/share'
import '@/i18n/games'
import '@/i18n/levels'
import { describe, expect, it } from 'vitest'
import { messages } from '@/i18n'
import {
  gameShare,
  isShareCancel,
  lessonShare,
  levelTestShare,
  pickCardDelivery,
  pickShareMethod,
  practiceShare,
  saveImageLabels,
  sessionCard,
  shareCardFileName,
  siteUrl,
  topicShareUrl,
  type ShareText,
} from './share'

const URL = 'https://learn.qazaqstan.world/'

function count(text: string, part: string): number {
  return text.split(part).length - 1
}

describe('siteUrl', () => {
  it('отбрасывает хеш и query', () => {
    expect(siteUrl('https://learn.qazaqstan.world/#/lesson/greetings/3')).toBe(URL)
    expect(siteUrl('https://learn.qazaqstan.world/#/games/speed/b1?rounds=5')).toBe(URL)
    expect(siteUrl('https://learn.qazaqstan.world/?utm=1#/levels')).toBe(URL)
    expect(siteUrl('https://learn.qazaqstan.world/')).toBe(URL)
  })

  it('сохраняет путь, если сайт открыт из подпапки', () => {
    expect(siteUrl('https://example.com/trainer/#/lesson/greetings/3')).toBe('https://example.com/trainer/')
  })
})

describe('topicShareUrl', () => {
  it('корень сайта: ru — /topics/<id>/, en — /en/topics/<id>/', () => {
    expect(topicShareUrl(URL, 'greetings', 'ru')).toBe('https://learn.qazaqstan.world/topics/greetings/')
    expect(topicShareUrl(URL, 'greetings', 'en')).toBe('https://learn.qazaqstan.world/en/topics/greetings/')
  })

  it('база без завершающего слэша склеивается так же', () => {
    expect(topicShareUrl('https://learn.qazaqstan.world', 'greetings', 'ru')).toBe(
      'https://learn.qazaqstan.world/topics/greetings/',
    )
    expect(topicShareUrl('https://learn.qazaqstan.world', 'greetings', 'en')).toBe(
      'https://learn.qazaqstan.world/en/topics/greetings/',
    )
  })

  it('сайт из подпапки: путь сохраняется, двойного слэша нет', () => {
    expect(topicShareUrl('https://example.com/trainer/', 'family', 'ru')).toBe(
      'https://example.com/trainer/topics/family/',
    )
    expect(topicShareUrl('https://example.com/trainer/', 'family', 'en')).toBe(
      'https://example.com/trainer/en/topics/family/',
    )
    expect(topicShareUrl('https://example.com/trainer', 'family', 'ru')).toBe(
      'https://example.com/trainer/topics/family/',
    )
    expect(topicShareUrl('https://example.com/trainer', 'family', 'en')).toBe(
      'https://example.com/trainer/en/topics/family/',
    )
  })

  it('«Все темы» и отсутствующая категория — базовый адрес в обоих языках', () => {
    for (const lang of ['ru', 'en'] as const) {
      expect(topicShareUrl(URL, 'all', lang)).toBe(URL)
      expect(topicShareUrl(URL, undefined, lang)).toBe(URL)
      expect(topicShareUrl(URL, null, lang)).toBe(URL)
      expect(topicShareUrl(URL, '', lang)).toBe(URL)
    }
  })

  it('неизвестная категория (category?.id не найден в курсе) — базовый адрес', () => {
    const categories = [{ id: 'greetings' }, { id: 'family' }]
    const category = categories.find((item) => item.id === 'missing')
    expect(topicShareUrl(URL, category?.id, 'ru')).toBe(URL)
    expect(topicShareUrl(URL, category?.id, 'en')).toBe(URL)
  })
})

describe('тексты шаринга', () => {
  it('урок: ru и en', () => {
    const ru = lessonShare('ru', { number: 3, topic: 'Город', pct: 92, url: URL })
    expect(ru).toEqual({
      title: 'Урок 3: Город',
      text: 'Казахский язык: урок 3 темы «Город» — 92 % верных ответов.',
      fullText: 'Казахский язык: урок 3 темы «Город» — 92 % верных ответов. Тренажёр: https://learn.qazaqstan.world/',
      url: URL,
    })
    const en = lessonShare('en', { number: 3, topic: 'City', pct: 92, url: URL })
    expect(en).toEqual({
      title: 'Lesson 3: City',
      text: 'Kazakh language: lesson 3 on “City” — 92% correct.',
      fullText: 'Kazakh language: lesson 3 on “City” — 92% correct. Practice: https://learn.qazaqstan.world/',
      url: URL,
    })
  })

  it('тренировка: режим, тема и процент', () => {
    const ru = practiceShare('ru', { mode: 'Карточки', topic: 'Все темы', pct: 100, url: URL })
    expect(ru).toEqual({
      title: 'Тренажёр: Карточки · Все темы',
      text: 'Казахский язык: тренировка «Карточки» по теме «Все темы» — 100 % верных ответов.',
      fullText: 'Казахский язык: тренировка «Карточки» по теме «Все темы» — 100 % верных ответов. Тренажёр: https://learn.qazaqstan.world/',
      url: URL,
    })
    const en = practiceShare('en', { mode: 'Flashcards', topic: 'All topics', pct: 100, url: URL })
    expect(en).toEqual({
      title: 'Practice: Flashcards · All topics',
      text: 'Kazakh language: “Flashcards” practice on “All topics” — 100% correct.',
      fullText: 'Kazakh language: “Flashcards” practice on “All topics” — 100% correct. Practice: https://learn.qazaqstan.world/',
      url: URL,
    })
  })

  it('тест уровня: сданный уровень и процент ниже порога', () => {
    expect(levelTestShare('ru', { level: 'B1', pct: 78, passed: true, url: URL })).toEqual({
      title: 'Мой уровень казахского: B1',
      text: 'Мой уровень казахского по КАЗТЕСТ: B1 (78 %).',
      fullText: 'Мой уровень казахского по КАЗТЕСТ: B1 (78 %). Проверь свой: https://learn.qazaqstan.world/',
      url: URL,
    })
    expect(levelTestShare('en', { level: 'B1', pct: 78, passed: true, url: URL })).toEqual({
      title: 'My Kazakh level: B1',
      text: 'My Kazakh level on KAZTEST: B1 (78%).',
      fullText: 'My Kazakh level on KAZTEST: B1 (78%). Check yours: https://learn.qazaqstan.world/',
      url: URL,
    })
    expect(levelTestShare('ru', { level: 'B1', pct: 40, passed: false, url: URL }).text).toBe(
      'Казахский язык: тест КАЗТЕСТ B1 — 40 %.',
    )
    expect(levelTestShare('ru', { level: 'B1', pct: 40, passed: false, url: URL }).fullText).toBe(
      'Казахский язык: тест КАЗТЕСТ B1 — 40 %. Проверь свой: https://learn.qazaqstan.world/',
    )
    expect(levelTestShare('en', { level: 'B1', pct: 40, passed: false, url: URL }).text).toBe(
      'Kazakh language: KAZTEST B1 test — 40%.',
    )
    expect(levelTestShare('en', { level: 'B1', pct: 40, passed: false, url: URL }).fullText).toBe(
      'Kazakh language: KAZTEST B1 test — 40%. Check yours: https://learn.qazaqstan.world/',
    )
  })

  it('игра: счёт с числительным и рекорд', () => {
    const ru = gameShare('ru', { game: 'Скорость', score: 240, best: 300, unitKey: 'games.unit.points', url: URL })
    expect(ru).toEqual({
      title: 'Игра «Скорость»',
      text: 'Игра «Скорость»: 240 очков (рекорд 300).',
      fullText: 'Игра «Скорость»: 240 очков (рекорд 300). https://learn.qazaqstan.world/',
      url: URL,
    })
    const en = gameShare('en', { game: 'Speed', score: 240, best: 300, unitKey: 'games.unit.points', url: URL })
    expect(en).toEqual({
      title: 'Game “Speed”',
      text: 'Game “Speed”: 240 points (best 300).',
      fullText: 'Game “Speed”: 240 points (best 300). https://learn.qazaqstan.world/',
      url: URL,
    })
  })

  it('системное окно шаринга: адрес только в url, полный текст — с адресом один раз', () => {
    const cases: Array<[string, ShareText]> = [
      ['урок ru', lessonShare('ru', { number: 3, topic: 'Город', pct: 92, url: URL })],
      ['урок en', lessonShare('en', { number: 3, topic: 'City', pct: 92, url: URL })],
      ['тренировка ru', practiceShare('ru', { mode: 'Карточки', topic: 'Все темы', pct: 100, url: URL })],
      ['тренировка en', practiceShare('en', { mode: 'Flashcards', topic: 'All topics', pct: 100, url: URL })],
      ['тест уровня ru (сдан)', levelTestShare('ru', { level: 'B1', pct: 78, passed: true, url: URL })],
      ['тест уровня en (сдан)', levelTestShare('en', { level: 'B1', pct: 78, passed: true, url: URL })],
      ['тест уровня ru (не сдан)', levelTestShare('ru', { level: 'B1', pct: 40, passed: false, url: URL })],
      ['тест уровня en (не сдан)', levelTestShare('en', { level: 'B1', pct: 40, passed: false, url: URL })],
      ['игра ru', gameShare('ru', { game: 'Скорость', score: 240, best: 300, unitKey: 'games.unit.points', url: URL })],
      ['игра en', gameShare('en', { game: 'Speed', score: 240, best: 300, unitKey: 'games.unit.points', url: URL })],
    ]
    for (const [name, item] of cases) {
      expect(item.title, name).not.toBe('')
      expect(item.text, name).not.toContain(item.url)
      expect(item.text, name).not.toContain('http')
      expect(count(item.fullText, item.url), name).toBe(1)
      expect(item.fullText.startsWith(item.text), name).toBe(true)
    }
  })

  it('текст без адреса не оставляет висячих подписей, предлогов и двойных пробелов', () => {
    const texts = [
      lessonShare('ru', { number: 1, topic: 'Тема', pct: 50, url: URL }),
      lessonShare('en', { number: 1, topic: 'Topic', pct: 50, url: URL }),
      practiceShare('ru', { mode: 'Микс', topic: 'Тема', pct: 50, url: URL }),
      practiceShare('en', { mode: 'Mix', topic: 'Topic', pct: 50, url: URL }),
      levelTestShare('ru', { level: 'A1', pct: 50, passed: true, url: URL }),
      levelTestShare('en', { level: 'A1', pct: 50, passed: true, url: URL }),
      levelTestShare('ru', { level: 'A1', pct: 50, passed: false, url: URL }),
      levelTestShare('en', { level: 'A1', pct: 50, passed: false, url: URL }),
      gameShare('ru', { game: 'Скорость', score: 1, best: 1, unitKey: 'games.unit.points', url: URL }),
      gameShare('en', { game: 'Speed', score: 1, best: 1, unitKey: 'games.unit.points', url: URL }),
    ]
    for (const item of texts) {
      for (const line of [item.text, item.fullText]) {
        expect(line).toBe(line.trim())
        expect(line).not.toMatch(/ {2}/)
      }
      expect(item.text).not.toMatch(/(Тренажёр|Practice|Проверь свой|Check yours)\s*:?\s*$/i)
      expect(item.text).not.toMatch(/[\s:,;–—-]$/)
      expect(item.text).not.toMatch(
        /\s(?:в|на|по|для|с|к|о|об|от|до|из|у|за|под|над|при|без|через|in|on|at|of|to|for|with|by|from)$/i,
      )
    }
  })

  it('игра: формы числительных по числу очков', () => {
    const points = (lang: 'ru' | 'en', score: number) =>
      gameShare(lang, { game: 'Speed', score, best: 5, unitKey: 'games.unit.points', url: URL }).text
    expect(points('ru', 1)).toContain('1 очко')
    expect(points('ru', 2)).toContain('2 очка')
    expect(points('ru', 5)).toContain('5 очков')
    expect(points('en', 1)).toContain('1 point ')
    expect(points('en', 2)).toContain('2 points ')
  })

  it('игра: ходы в «Парах»', () => {
    const ru = gameShare('ru', { game: 'Пары', score: 12, best: 10, unitKey: 'games.unit.moves', url: URL })
    expect(ru.text).toBe('Игра «Пары»: 12 ходов (рекорд 10).')
    expect(ru.fullText).toBe('Игра «Пары»: 12 ходов (рекорд 10). https://learn.qazaqstan.world/')
  })

  it('не оставляет незаполненных плейсхолдеров и использует ключи словаря', () => {
    const texts = [
      lessonShare('ru', { number: 1, topic: 'Тема', pct: 50, url: URL }),
      lessonShare('en', { number: 1, topic: 'Topic', pct: 50, url: URL }),
      practiceShare('ru', { mode: 'Микс', topic: 'Тема', pct: 50, url: URL }),
      practiceShare('en', { mode: 'Mix', topic: 'Topic', pct: 50, url: URL }),
      levelTestShare('ru', { level: 'A1', pct: 50, passed: true, url: URL }),
      levelTestShare('en', { level: 'A1', pct: 50, passed: false, url: URL }),
      gameShare('ru', { game: 'Скорость', score: 1, best: 1, unitKey: 'games.unit.points', url: URL }),
      gameShare('en', { game: 'Speed', score: 1, best: 1, unitKey: 'games.unit.points', url: URL }),
    ]
    for (const item of texts) {
      expect(item.text).not.toMatch(/[{}]/)
      expect(item.fullText).not.toMatch(/[{}]/)
      expect(item.title).not.toMatch(/[{}]/)
      expect(item.text).not.toContain(item.url)
      expect(count(item.fullText, item.url)).toBe(1)
    }
    for (const key of [
      'share.button',
      'share.copied',
      'share.manualLabel',
      'share.copyFailed',
      'lesson.share.lesson',
      'lesson.share.practice',
      'lesson.share.practiceTitle',
      'lesson.share.link',
      'levels.share.text',
      'levels.share.failed',
      'levels.share.title',
      'levels.share.link',
      'games.share.text',
      'games.share.title',
    ]) {
      expect(messages[key], key).toBeDefined()
      expect(messages[key].ru.length).toBeGreaterThan(0)
      expect(messages[key].en.length).toBeGreaterThan(0)
    }
  })
})

describe('pickShareMethod', () => {
  const writeText = async () => {}
  const share = async () => {}

  it('выбирает системное окно шаринга, если share есть', () => {
    expect(pickShareMethod({ share })).toBe('share')
    expect(pickShareMethod({ share, canShare: () => true, clipboard: { writeText } })).toBe('share')
  })

  it('уважает отказ canShare и переходит к буферу обмена', () => {
    expect(pickShareMethod({ share, canShare: () => false, clipboard: { writeText } })).toBe('clipboard')
  })

  it('ошибка canShare не роняет выбор', () => {
    const canShare = () => {
      throw new Error('boom')
    }
    expect(pickShareMethod({ share, canShare, clipboard: { writeText } })).toBe('clipboard')
    expect(pickShareMethod({ share, canShare })).toBe('manual')
  })

  it('без share копирует через буфер обмена', () => {
    expect(pickShareMethod({ clipboard: { writeText } })).toBe('clipboard')
  })

  it('без share и буфера обмена — ручное копирование', () => {
    expect(pickShareMethod({})).toBe('manual')
    expect(pickShareMethod({ clipboard: {} })).toBe('manual')
  })
})

describe('isShareCancel', () => {
  it('отмена пользователем — AbortError', () => {
    expect(isShareCancel({ name: 'AbortError' })).toBe(true)
    expect(isShareCancel(new DOMException('The user dismissed the dialog', 'AbortError'))).toBe(true)
  })

  it('прочие ошибки не считаются отменой', () => {
    expect(isShareCancel(new Error('NotAllowedError'))).toBe(false)
    expect(isShareCancel({ name: 'NotAllowedError' })).toBe(false)
    expect(isShareCancel(null)).toBe(false)
    expect(isShareCancel(undefined)).toBe(false)
  })
})

describe('sessionCard', () => {
  const base = { pct: 92, ok: 23, total: 25, xp: 280, time: '12:34' }

  it('урок: бренд, занятие, точность, плитки и адрес', () => {
    const ru = sessionCard('ru', {
      kind: 'lesson',
      number: 3,
      topic: 'Город',
      ...base,
      url: 'https://learn.qazaqstan.world/?utm=1#/lesson/city/3',
    })
    expect(ru).toEqual({
      brand: 'Қазақ тілі',
      tagline: 'Тренажёр казахского языка',
      title: 'Урок 3 · Город',
      accuracyLabel: 'Точность',
      accuracy: '92 %',
      stats: [
        { value: '23 / 25', label: 'Верных ответов' },
        { value: '+280', label: 'Получено опыта' },
        { value: '12:34', label: 'Время' },
      ],
      url: URL,
      fileName: 'qazaq-tili-lesson-3-92.png',
    })
    const en = sessionCard('en', {
      kind: 'lesson',
      number: 3,
      topic: 'City',
      ...base,
      url: URL,
    })
    expect(en).toEqual({
      brand: 'Қазақ тілі',
      tagline: 'Kazakh language trainer',
      title: 'Lesson 3 · City',
      accuracyLabel: 'Accuracy',
      accuracy: '92%',
      stats: [
        { value: '23 / 25', label: 'Correct answers' },
        { value: '+280', label: 'XP earned' },
        { value: '12:34', label: 'Time' },
      ],
      url: URL,
      fileName: 'qazaq-tili-lesson-3-92.png',
    })
  })

  it('тренировка: режим и тема в заголовке, имя файла по коду режима', () => {
    const ru = sessionCard('ru', {
      kind: 'practice',
      mode: 'Карточки',
      modeId: 'cards',
      topic: 'Все темы',
      pct: 100,
      ok: 20,
      total: 20,
      xp: 200,
      time: '7:05',
      url: URL,
    })
    expect(ru.title).toBe('Карточки · Все темы')
    expect(ru.accuracy).toBe('100 %')
    expect(ru.stats[0]).toEqual({ value: '20 / 20', label: 'Верных ответов' })
    expect(ru.fileName).toBe('qazaq-tili-practice-cards-100.png')

    const en = sessionCard('en', {
      kind: 'practice',
      mode: 'Flashcards',
      modeId: 'cards',
      topic: 'All topics',
      pct: 100,
      ok: 20,
      total: 20,
      xp: 200,
      time: '7:05',
      url: URL,
    })
    expect(en.title).toBe('Flashcards · All topics')
    expect(en.accuracy).toBe('100%')
    expect(en.stats[1].label).toBe('XP earned')
  })

  it('длинная тема сохраняется целиком — перенос делает отрисовка', () => {
    const topic = 'Чувства, характер и качества, оттенки эмоций и оценки'
    const card = sessionCard('ru', { kind: 'lesson', number: 4, topic, ...base, url: URL })
    expect(card.title).toBe('Урок 4 · ' + topic)
  })

  it('адрес без хеша и query, пустой режим не ломает имя файла', () => {
    const card = sessionCard('ru', {
      kind: 'practice',
      mode: '',
      topic: 'Все темы',
      ...base,
      url: 'https://learn.qazaqstan.world/#/practice/quick/all?x=1',
    })
    expect(card.url).toBe(URL)
    expect(card.fileName).toBe('qazaq-tili-practice-practice-92.png')
    expect(shareCardFileName({ kind: 'practice', modeId: 'weak', pct: 70.4 })).toBe('qazaq-tili-practice-weak-70.png')
    expect(shareCardFileName({ kind: 'practice', mode: 'Слабые слова', pct: 70 })).toBe('qazaq-tili-practice-practice-70.png')
    expect(shareCardFileName({ kind: 'lesson', number: 12, pct: 100 })).toBe('qazaq-tili-lesson-12-100.png')
  })
})

describe('pickCardDelivery', () => {
  const file = new File([new Uint8Array([137, 80, 78, 71])], 'card.png', { type: 'image/png' })
  const share = async () => {}

  it('системное окно с файлом, если canShare принимает файлы', () => {
    let passed: File[] = []
    const canShare = (data?: { files?: File[] }) => {
      passed = data?.files ?? []
      return true
    }
    expect(pickCardDelivery({ share, canShare }, file)).toBe('share')
    expect(passed).toEqual([file])
  })

  it('canShare возражает или недоступен — скачивание', () => {
    expect(pickCardDelivery({ share, canShare: () => false }, file)).toBe('download')
    expect(pickCardDelivery({ share }, file)).toBe('download')
    expect(pickCardDelivery({ canShare: () => true }, file)).toBe('download')
    expect(pickCardDelivery({}, file)).toBe('download')
    expect(pickCardDelivery(undefined, file)).toBe('download')
    expect(pickCardDelivery(null, file)).toBe('download')
  })

  it('ошибка canShare не роняет выбор — скачивание', () => {
    const canShare = () => {
      throw new Error('boom')
    }
    expect(pickCardDelivery({ share, canShare }, file)).toBe('download')
  })
})

describe('saveImageLabels', () => {
  const langs = ['ru', 'en'] as const
  const states = ['idle', 'saved', 'failed'] as const

  it('доступное имя всегда содержит видимую подпись — узкий экран и sm+ (WCAG 2.5.3)', () => {
    for (const lang of langs) {
      for (const state of states) {
        const labels = saveImageLabels(lang, state)
        const variants = [
          { where: 'узкий экран', visible: labels.short, name: labels.narrowName },
          { where: 'sm+', visible: labels.long, name: labels.wideName },
        ]
        for (const variant of variants) {
          const key = lang + '/' + state + '/' + variant.where
          expect(variant.visible, key).not.toBe('')
          expect(variant.name, key).not.toBe('')
          expect(variant.name.toLowerCase(), key).toContain(variant.visible.toLowerCase())
        }
      }
    }
  })

  it('обычное состояние: «Картинка» с sr-only подсказкой на узком экране, полная подпись на sm+', () => {
    expect(saveImageLabels('ru', 'idle')).toEqual({
      short: 'Картинка',
      long: 'Сохранить картинку',
      hint: ' — сохранить картинку результата',
      narrowName: 'Картинка — сохранить картинку результата',
      wideName: 'Сохранить картинку',
    })
    expect(saveImageLabels('en', 'idle')).toEqual({
      short: 'Save image',
      long: 'Save image',
      hint: '',
      narrowName: 'Save image',
      wideName: 'Save image',
    })
  })

  it('сохранено: имя равно видимому «Сохранено» / «Saved», полный текст — в живом статусе', () => {
    expect(saveImageLabels('ru', 'saved')).toEqual({
      short: 'Сохранено',
      long: 'Сохранено',
      hint: '',
      narrowName: 'Сохранено',
      wideName: 'Сохранено',
    })
    expect(saveImageLabels('en', 'saved')).toEqual({
      short: 'Saved',
      long: 'Saved',
      hint: '',
      narrowName: 'Saved',
      wideName: 'Saved',
    })
    expect(messages['share.card.saved'].ru).toBe('Картинка сохранена')
    expect(messages['share.card.saved'].en).toBe('Image saved')
    expect(saveImageLabels('ru', 'saved').wideName).not.toContain(messages['share.card.saved'].ru)
    expect(saveImageLabels('en', 'saved').wideName).not.toContain(messages['share.card.saved'].en)
  })

  it('ошибка: подписи и имя как в обычном состоянии', () => {
    for (const lang of langs) {
      expect(saveImageLabels(lang, 'failed')).toEqual(saveImageLabels(lang, 'idle'))
    }
  })

  it('ключи подписей и подсказки есть в обоих языках', () => {
    for (const key of [
      'share.card.button',
      'share.card.buttonShort',
      'share.card.buttonHint',
      'share.card.savedShort',
      'share.card.saved',
      'share.card.failed',
      'share.card.tagline',
      'share.card.lesson',
      'share.card.practice',
      'share.card.pct',
    ]) {
      expect(messages[key], key).toBeDefined()
      expect(messages[key].ru.trim().length, key).toBeGreaterThan(0)
      expect(messages[key].en.trim().length, key).toBeGreaterThan(0)
    }
  })
})
