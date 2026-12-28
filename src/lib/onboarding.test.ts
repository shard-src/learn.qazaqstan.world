import '@/i18n/lesson'
import '@/i18n/practice'
import '@/i18n/grammar'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { messages } from '../i18n'
import { topicLabel, topicName } from '../components/home/topic'
import { estimateMinutes, QUICK_MAX_TASKS } from './tasks'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

/** Открывающие теги <name …> с учётом вложенных фигурных скобок (стрелки и объекты в атрибутах). */
function tagsOf(text: string, name: string): string[] {
  const tags: string[] = []
  const re = new RegExp('<' + name + '\\b', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    tags.push(text.slice(m.index, i + 1))
  }
  return tags
}

const onboarding = flat(read('../components/Onboarding.tsx'))
const demo = flat(read('../components/onboarding/DemoCard.tsx'))
const intro = flat(read('../components/LessonIntro.tsx'))
const course = flat(read('../pages/Course.tsx'))
const practice = flat(read('../pages/Practice.tsx'))
const levelSwitch = flat(read('../components/home/LevelSwitch.tsx'))
const session = read('../pages/Session.tsx')

/**
 * Кнопка с этим обработчиком — тач-цель не меньше 44 px: на сенсорных высоту поднимает
 * глобальное правило @media (pointer: coarse), если кнопка не отключает его атрибутом
 * data-touch="exempt" и не задаёт компактный размер. Крупные кнопки (lg) — 44 px на всех устройствах.
 */
function expectTouchTarget(source: string, handler: string, file: string, tag = 'Button'): void {
  const tags = tagsOf(source, tag).filter((item) => item.includes(handler))
  expect(tags.length, file + ': нет кнопки с ' + handler).toBeGreaterThan(0)
  for (const item of tags) {
    expect(item, file + ': тач-цель ' + handler).not.toContain('data-touch="exempt"')
    expect(item, file + ': компактный размер ' + handler).not.toMatch(/size="(xs|sm|icon-xs|icon-sm)"/)
  }
}

const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)

describe('i18n: все ключи, используемые в изменённых файлах, есть в словаре', () => {
  const files: [string, string][] = [
    ['Onboarding.tsx', onboarding],
    ['onboarding/DemoCard.tsx', demo],
    ['LessonIntro.tsx', intro],
    ['Course.tsx', course],
    ['Practice.tsx', practice],
    ['Session.tsx', flat(session)],
  ]
  it("литеральные ключи t('…') объявлены в словаре", () => {
    const missing: string[] = []
    for (const [name, source] of files) {
      for (const m of source.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) {
        const key = m[1]
        // Динамические ключи вида t('level.name.' + id): проверяем, что в словаре
        // есть хотя бы один ключ с таким префиксом.
        if (key.endsWith('.')) {
          if (!Object.keys(messages).some((k) => k.startsWith(key))) missing.push(name + ': ' + key + '*')
          continue
        }
        if (!messages[key]) missing.push(name + ': ' + key)
      }
    }
    expect(missing).toEqual([])
  })

  it('ключи «Тренировки дня» и пустых состояний на месте', () => {
    for (const key of [
      'practice.mode.quick',
      'practice.mode.quick.desc',
      'practice.weak.tryQuick',
      'practice.weak.empty',
      'practice.weak.emptyHint',
      'practice.quick.empty',
      'practice.quick.emptyHint',
      'practice.due.empty',
      'practice.due.emptyHint',
      'course.today.quick',
      'course.lessonTime',
      'lesson.intro.time',
      'lesson.intro.open',
      'lesson.intro.skip',
      'onboarding.pickTestLevel',
      'onboarding.skipAria',
      'onboarding.demo.label',
      'onboarding.demo.word',
      'onboarding.demo.translation',
      'onboarding.demo.flip',
      'onboarding.demo.tap',
      'onboarding.demo.meaning',
    ]) {
      expect(messages[key], 'нет ключа ' + key).toBeDefined()
    }
  })

  it('расчётное время «Тренировки дня» в текстах совпадает с формулой estimateMinutes', () => {
    expect(quickMinutes).toBe(3)
    for (const key of ['course.today.quick', 'practice.mode.quick.desc', 'practice.weak.emptyHint']) {
      for (const lang of ['ru', 'en'] as const) {
        const raw = messages[key][lang]
        expect(raw, key + '.' + lang + ' без {n}').toContain('{n}')
        const text = raw.replace('{n}', String(quickMinutes))
        expect(text, key + '.' + lang).toMatch(lang === 'ru' ? /~ 3 мин/ : /~ 3 min/)
        expect(text, key + '.' + lang + ': устаревшее «5 минут»').not.toMatch(lang === 'ru' ? /5 мин/ : /5 min/)
      }
    }
  })
})

describe('онбординг: первый результат в один клик', () => {
  it('главная кнопка ведёт к первому уроку A1: новичку — во вступление, с галочкой — сразу к заданию', () => {
    expect(onboarding).toContain("t('onboarding.startA1')")
    expect(messages['onboarding.startA1']?.ru).toBe('Начать первый урок')
    expect(onboarding).toContain("course.categories.find((c) => c.level === 'a1') ?? course.categories[0]")
    expect(onboarding).toContain('saveSkipIntro(skipIntro)')
    expect(onboarding).toMatch(
      /if \(skipIntro\) \{ const to = firstLessonPath\(\) if \(to\) navigate\(to \+ '\?start=1'\) \} else \{ openIntro\(\) \}/,
    )
  })

  it('вступления урока отдельной кнопкой нет: при новом умолчании его открывает главный CTA', () => {
    expect(onboarding).not.toContain("t('onboarding.intro')")
    expect(onboarding).not.toContain('BookOpen')
    expect(messages['onboarding.intro']).toBeUndefined()
    expect(onboarding).toMatch(/const openIntro = \(\) => \{ const to = firstLessonPath\(\) if \(to\) navigate\(to \+ '\?intro=1'\) \}/)
  })

  it('новый пользователь по умолчанию видит вступление: чекбокс снят, выбор хранится через prefs', () => {
    expect(onboarding).toContain("import { goalOptions, readSkipIntroChoice, saveSkipIntro } from '@/lib/prefs'")
    expect(onboarding).toContain('useState(() => readSkipIntroChoice() ?? false)')
    expect(onboarding).toContain('saveSkipIntro(e.target.checked)')
    expect(onboarding).toContain("t('lesson.intro.skip')")
  })

  it('цель дня: 10/20/30, сохранённая цель вне набора — дополнительный вариант', () => {
    expect(onboarding).toContain('const choices = goalOptions(state.goal)')
    expect(onboarding).toContain('{choices.map((n, i) => {')
  })

  it('«Пройти тест уровня» открывает выбор уровня и ведёт сразу на экран теста, а не на /levels', () => {
    expect(onboarding).not.toContain("navigate('/levels')")
    expect(onboarding).toContain("t('onboarding.pickTestLevel')")
    expect(onboarding).toContain("navigate('/test/' + level)")
    expect(onboarding).toContain('{LEVEL_IDS.map((id) => (')
    expect(onboarding).toContain("t('level.name.' + id)")
  })

  it('все кнопки онбординга — тач-цели не меньше 44 px', () => {
    for (const handler of ['onClick={startA1}', 'onClick={close}', 'setTestOpen((v)', 'startTest(id)']) {
      expectTouchTarget(onboarding, handler, 'Onboarding.tsx')
    }
    const closeTags = tagsOf(onboarding, 'Button').filter((item) => item.includes('onClick={close}'))
    expect(closeTags).toHaveLength(1)
    expect(closeTags[0]).toContain('variant="ghost"')
    expect(closeTags[0]).toContain('size="icon"')
    expect(closeTags[0]).toContain('className="absolute top-2 right-2 size-11 sm:top-4 sm:right-4"')
    expect(closeTags[0]).toContain("aria-label={t('onboarding.skipAria')}")
    for (const tag of tagsOf(onboarding, 'button').filter((item) => item.includes('role="radio"'))) {
      expect(tag, 'радио цели дня').toContain('min-h-11')
    }
  })
})

describe('онбординг: живой пример карточки «сәлем ⇄ Привет»', () => {
  it('встроен в первый экран отдельным компонентом и не зависит от данных курса', () => {
    expect(onboarding).toContain("import { DemoCard } from '@/components/onboarding/DemoCard'")
    expect(onboarding).toContain('<DemoCard />')
    expect(demo).not.toContain('@/app/data')
    expect(demo).not.toContain('useCourse')
    expect(demo).not.toMatch(/word\.(kk|ex|id)/)
  })

  it('статичные слова и кнопка «Перевернуть»: переворот по карточке и по кнопке', () => {
    expect(messages['onboarding.demo.word']?.ru).toBe('сәлем')
    expect(messages['onboarding.demo.word']?.en).toBe('сәлем')
    expect(messages['onboarding.demo.translation']?.ru).toBe('Привет')
    expect(messages['onboarding.demo.translation']?.en).toBe('Hello')
    expect(messages['onboarding.demo.flip']?.ru).toBe('Перевернуть')
    expect(demo).toContain('const [flipped, setFlipped] = useState(false)')
    expect(demo).toContain('const toggle = () => setFlipped((f) => !f)')
    expect(demo).toContain("data-flipped={flipped ? 'true' : 'false'}")
    expect(demo).toContain('className="flip relative min-w-0 flex-1"')
    expect(demo).toContain('className="flip-inner min-h-touch w-full text-left"')
    expect(demo).toContain('className="flip-face flex min-h-touch ')
    expect(demo).toContain('className="flip-face flip-back flex min-h-touch ')
    expect(demo).toContain("t('onboarding.demo.word')")
    expect(demo).toContain("t('onboarding.demo.translation')")
    expect(demo).toContain("t('onboarding.demo.flip')")
  })

  it('переворот доступен с клавиатуры и тачем, состояние отражено в aria', () => {
    const card = tagsOf(demo, 'button').filter((tag) => tag.includes('onClick={toggle}'))
    expect(card).toHaveLength(1)
    expect(card[0]).toContain('type="button"')
    expect(card[0]).toContain('className="flip-inner min-h-touch w-full text-left"')
    expect(card[0]).toContain('aria-pressed={flipped}')
    expect(card[0]).not.toContain('data-touch="exempt"')
    const flip = tagsOf(demo, 'Button').filter((tag) => tag.includes('onClick={toggle}'))
    expect(flip).toHaveLength(1)
    expect(flip[0]).toContain('variant="outline"')
    expect(flip[0]).toContain('size="lg"')
    expect(flip[0]).toContain('aria-pressed={flipped}')
    expect(flip[0]).toContain('aria-controls="onboarding-demo-card"')
    expect(flip[0]).not.toContain('data-touch="exempt"')
    expect(demo.match(/aria-pressed=\{flipped\}/g) ?? []).toHaveLength(2)
    // Видимые стороны скрыты от скринридера: имя кнопки-карточки собирается из sr-only узла.
    expect(demo).toContain('<span className="sr-only">')
    expect(demo).toContain("<span lang=\"kk\">{t('onboarding.demo.word')}</span>. {t('onboarding.demo.tap')}")
    expect(demo.match(/aria-hidden="true"/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('карточка и кнопка держат тач-цель не меньше 44 px', () => {
    const card = tagsOf(demo, 'button').filter((tag) => tag.includes('onClick={toggle}'))
    expect(card[0]).toContain('min-h-touch')
    for (const tag of tagsOf(demo, 'span').filter((item) => item.includes('flip-face'))) {
      expect(tag, 'грань карточки').toContain('min-h-touch')
      expect(tag, 'грань карточки').not.toContain('data-touch="exempt"')
    }
    expectTouchTarget(demo, 'onClick={toggle}', 'DemoCard.tsx')
  })

  it('казахское слово размечено классом kk и lang="kk"', () => {
    const kkTags = tagsOf(demo, 'span').filter((tag) => /class(Name)?=(?:"[^"]*\bkk\b[^"]*"|\{[^}]*\bkk\b[^}]*\})/.test(tag))
    expect(kkTags.length).toBeGreaterThanOrEqual(1)
    for (const tag of kkTags) expect(tag, 'нет lang: ' + tag.slice(0, 140)).toContain('lang="kk"')
    expect(demo).toContain('className="kk min-w-0 break-words text-heading sm:text-title lg:text-display" lang="kk"')
    const onboardingKk = tagsOf(onboarding, 'span').filter((tag) =>
      /class(Name)?=(?:"[^"]*\bkk\b[^"]*"|\{[^}]*\bkk\b[^}]*\})/.test(tag),
    )
    for (const tag of onboardingKk) expect(tag, 'Onboarding.tsx: нет lang: ' + tag.slice(0, 140)).toContain('lang="kk"')
  })

  it('при prefers-reduced-motion анимация переворота отключается глобальными стилями', () => {
    const css = read('../index.css')
    const start = css.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(css.slice(start, start + 600)).toContain('transition-duration: 0.01ms !important')
    // Своих анимаций и переходов в обход токена движения у карточки нет.
    expect(demo).not.toContain('animate-')
    expect(demo).not.toContain('transition-all')
    expect(demo).not.toContain('duration-')
  })
})

describe('вступление урока: время, язык и настройка', () => {
  it('показывает оценку времени по числу заданий', () => {
    expect(intro).toContain("import { estimateMinutes, planOf, type Task } from '@/lib/tasks'")
    expect(intro).toContain('const minutes = estimateMinutes(tasks.length)')
    expect(intro).toContain("t('lesson.intro.time', { n: minutes })")
  })

  it('каждый элемент с классом kk помечен lang="kk"', () => {
    const kkTags = tagsOf(intro, 'span').filter((tag) => /class(Name)?=(?:"[^"]*\bkk\b[^"]*"|\{[^}]*\bkk\b[^}]*\})/.test(tag))
    expect(kkTags.length).toBeGreaterThanOrEqual(3)
    for (const tag of kkTags) expect(tag, 'нет lang: ' + tag.slice(0, 120)).toContain('lang="kk"')
  })

  it('выбор «не показывать вступление» доступен и из вступления', () => {
    expect(intro).toContain("import { readSkipIntro, saveSkipIntro } from '@/lib/prefs'")
    expect(intro).toContain('saveSkipIntro(e.target.checked)')
    expect(intro).toContain("t('lesson.intro.skip')")
  })

  it('кнопки вступления и панели черновика — тач-цели не меньше 44 px', () => {
    for (const handler of ['onClick={onStart}', 'onClick={onResume}', 'onClick={onExit}']) {
      expectTouchTarget(intro, handler, 'LessonIntro.tsx')
    }
  })
})

describe('главная: тренировка дня и время урока', () => {
  it('в блоке «Сегодня» есть кнопка «Тренировка дня» в один клик и с расчётным временем', () => {
    const todayStart = course.indexOf('aria-labelledby="course-today-title"')
    const todayEnd = course.indexOf('<section', todayStart + 20)
    expect(todayStart).toBeGreaterThanOrEqual(0)
    expect(todayEnd).toBeGreaterThan(todayStart)
    const today = course.slice(todayStart, todayEnd)
    expect(today).toContain("onClick={() => navigate('/practice/quick/all')}")
    expect(today).toContain("t('course.today.quick', { n: quickMinutes })")
    expect(course).toContain(
      "t('course.today.draftProgress', { i: draftPosition(quickDraft.index, quickDraft.tasks.length), n: quickDraft.tasks.length })",
    )
    expect(today).toContain('{quickMeta}')
    expect(course).toContain('const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)')
    expectTouchTarget(course, "navigate('/practice/quick/all')", 'Course.tsx')
  })

  it('оценка времени видна до старта урока: у кнопки и в подсказках уроков', () => {
    // «≈» есть только в math-подмножестве Onest: в интерфейсе используем «~» из базового
    // латинского подмножества, поэтому строки i18n сразу хранят «~» (лишний шрифт не грузится).
    for (const [key, val] of Object.entries(messages)) {
      for (const lang of ['ru', 'en'] as const) {
        expect(val[lang], key + '.' + lang + ': «≈» вне базового шрифта').not.toContain('≈')
      }
    }
    expect(course).toContain("{t('course.lessonTime')}")
    expect(course).not.toContain('approx(')
    expect(course).toContain(
      "aria-label={`${t('course.lessonAria', { n: li + 1, cat: cat.name[lang] })}${status}, ${t('course.lessonTime')}`}",
    )
    expect(course).toContain(
      "title={`${t('course.lesson', { n: li + 1 })} · ${t('course.lessonWords', { n: course.lessonSize })} · ${t('course.lessonTime')}${status}`}",
    )
  })

  it('до готовности черновиков кнопка героя не показывает ложный номер урока', () => {
    expect(course).toContain('{!draftsReady ? (')
    expect(course).toContain('void preloadDraftModules()')
    expect(course).toContain('.catch(() => null)')
    expect(course).toContain("t('common.loading')")
  })
})

describe('тренажёр: режим quick и пустые слабые слова', () => {
  it('карточка «Тренировка дня» — первый режим в списке', () => {
    expect(practice).toContain("= [ { id: 'quick', icon: Zap }, { id: 'cards', icon: Layers },")
    expect(messages['practice.mode.quick']).toBeDefined()
    expect(messages['practice.mode.quick.desc']).toBeDefined()
  })

  it('описание режима показывает то же расчётное время', () => {
    expect(practice).toContain('const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)')
    expect(practice).toContain("t(\`practice.mode.${item.id}.desc\`, item.id === 'quick' ? { n: quickMinutes } : undefined)")
  })

  it('при выбранных «Слабых словах» без ошибок объясняет пустоту и предлагает тренировку дня', () => {
    expect(practice).toContain('const noMistakes = !Object.values(state.words).some((w) => w.w > 0)')
    expect(practice).toContain("mode === 'weak' && noMistakes")
    expect(practice).toContain("t('practice.weak.emptyHint', { n: quickMinutes })")
    expect(practice).toContain("t('practice.weak.tryQuick')")
    const at = practice.indexOf("navigate('/practice/quick/all')")
    expect(at).toBeGreaterThanOrEqual(0)
    const close = practice.indexOf('</Button>', at)
    expect(practice.slice(at, close)).toContain("t('practice.weak.tryQuick')")
    expectTouchTarget(practice, "navigate('/practice/quick/all')", 'Practice.tsx')
  })
})

describe('занятие: кнопка «Вступление» — тач-цель', () => {
  it('кнопка «Вступление» в шапке задания не меньше 44 px на сенсорных экранах', () => {
    // Кнопка компактная (size="sm" — 36 px на десктопе); на сенсорных её высоту поднимает
    // глобальное правило @media (pointer: coarse) в src/index.css, если она не отключает его.
    const tags = tagsOf(flat(session), 'Button').filter((item) => item.includes('onClick={onIntro}'))
    expect(tags.length).toBeGreaterThan(0)
    for (const item of tags) {
      expect(item).toContain('size="sm"')
      expect(item, 'тач-цель onClick={onIntro}').not.toContain('data-touch="exempt"')
    }
  })
})
describe('онбординг: заголовок h1 → h2 и один главный CTA', () => {
  it('заголовок онбординга — h1, цель дня — h2', () => {
    const h1 = onboarding.indexOf('<h1 id="onboarding-title"')
    const h2 = onboarding.indexOf('<h2 id="onboarding-goal"')
    expect(h1).toBeGreaterThanOrEqual(0)
    expect(h2).toBeGreaterThan(h1)
    expect(onboarding).not.toContain('<h2 id="onboarding-title"')
    expect(onboarding).not.toContain('<h3 id="onboarding-goal"')
  })

  it('на экране онбординга ровно одна главная кнопка', () => {
    const primary = tagsOf(onboarding, 'Button').filter((tag) => !tag.includes('variant='))
    expect(primary).toHaveLength(1)
    expect(primary[0]).toContain('onClick={startA1}')
  })

  it('ряд действий: главный CTA и вторичный тест уровня, без «Вступления» и «Пропустить»', () => {
    const rowStart = onboarding.indexOf('<div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">')
    expect(rowStart).toBeGreaterThanOrEqual(0)
    const testBtnAt = onboarding.indexOf('onClick={() => setTestOpen((v) => !v)}')
    expect(testBtnAt).toBeGreaterThan(rowStart)
    const rowEnd = onboarding.indexOf('</div>', testBtnAt)
    expect(rowEnd).toBeGreaterThan(testBtnAt)
    const row = onboarding.slice(rowStart, rowEnd)
    expect(row).toContain('onClick={startA1}')
    expect(row).toContain('setTestOpen((v)')
    expect(row).not.toContain('onClick={close}')
    expect(row).not.toContain('openIntro')
    expect(row).not.toContain("t('onboarding.intro')")
    // «Пропустить» — тихая иконка в правом верхнем углу, до заголовка.
    const closeAt = onboarding.indexOf('onClick={close}')
    const h1At = onboarding.indexOf('<h1 id="onboarding-title"')
    expect(closeAt).toBeGreaterThanOrEqual(0)
    expect(closeAt).toBeLessThan(h1At)
    expect(onboarding).not.toContain("t('onboarding.skip')")
    expect(messages['onboarding.skip']).toBeUndefined()
  })

  it('пока онбординг открыт, hero с главной кнопкой не показывается', () => {
    expect(course).toContain('needsOnboarding(state)')
    expect(course).toContain('{onboardingOpen ? (')
    expect(course).toContain('<Onboarding onDone={() => setOnboardingOpen(false)} />')
  })
})

describe('главная: один главный CTA, переключатель уровней и названия тем', () => {
  it('дубль кнопки «Начать/Продолжить» убран из «Сегодня»: кнопка остаётся только в hero', () => {
    expect(course.match(/\{continueLabel\}/g) ?? []).toHaveLength(1)
    const todayStart = course.indexOf('aria-labelledby="course-today-title"')
    const todayEnd = course.indexOf('<section', todayStart + 20)
    expect(course.slice(todayStart, todayEnd)).not.toContain('{continueLabel}')
  })

  it('переключатель уровней на главной: радиогруппа, выбранный уровень профиля или A1', () => {
    expect(course).toContain('<LevelSwitch value={levelTab} onChange={setLevelTab} />')
    expect(course).toContain('defaultLevelTab(state.level)')
    expect(course).toContain("levelTab === 'all' ? LEVEL_IDS : [levelTab]")
    expect(levelSwitch).toContain('role="radiogroup"')
    expect(levelSwitch).toContain('role="radio"')
    expect(levelSwitch).toContain('aria-checked={active}')
    expect(levelSwitch).toContain('min-h-11')
    expect(levelSwitch).toContain('min-w-11')
    expect(levelSwitch).toContain("...LEVEL_IDS, 'all'")
    expect(levelSwitch).toContain('return level ?? DEFAULT_LEVEL')
    for (const key of ["'ArrowRight'", "'ArrowLeft'", "'ArrowUp'", "'ArrowDown'", "'Home'", "'End'"]) {
      expect(levelSwitch).toContain(key)
    }
    expect(levelSwitch).toContain('e.preventDefault()')
    expect(levelSwitch).toContain("t('course.levels.title')")
    expect(levelSwitch).toContain("t('course.levels.all')")
    expect(messages['course.levels.title']).toBeDefined()
    expect(messages['course.levels.all']).toBeDefined()
  })

  it('названия тем показываются с заглавной буквы по единому правилу', () => {
    expect(topicName('  знакомство и общение')).toBe('Знакомство и общение')
    expect(topicName('Знакомство')).toBe('Знакомство')
    expect(topicLabel(0, 'знакомство и общение')).toBe('1. Знакомство и общение')
    expect(course).toContain('topicLabel(index, cat.name[lang])')
    expect(course).not.toContain('{index + 1}. {cat.name[lang]}')
    expect(practice).toContain('topicLabel(i, cat.name[lang])')
    expect(practice).not.toContain('{i + 1}. {cat.name[lang]}')
    expect(practice).toContain('topicLabel(catIndex, course.categories[catIndex].name[lang])')
  })
})

describe('тренажёр: старт в первом экране и пустые «Слабые слова»', () => {
  it('панель запуска закреплена внизу на узких экранах', () => {
    expect(practice).toContain('sticky bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))]')
    expect(practice).toContain('md:static')
  })

  it('пустые «Слабые слова»: старт скрыт, вместо него — заголовок, подсказка и главная кнопка', () => {
    expect(practice).toContain("const weakEmpty = mode === 'weak' && noMistakes")
    expect(practice).toContain('{!weakEmpty ? (')
    expect(practice).toContain("t('practice.weak.empty')")
    expect(practice).toContain("t('practice.weak.emptyHint', { n: quickMinutes })")
    const tags = tagsOf(practice, 'Button').filter((tag) => tag.includes("navigate('/practice/quick/all')"))
    expect(tags).toHaveLength(1)
    expect(tags[0]).not.toContain('variant=')
    expect(tags[0]).toContain('size="lg"')
  })

  it('при «Все темы» подсказка показывает уровень и ведёт к выбору уровня', () => {
    expect(messages['practice.levelNote']).toBeDefined()
    expect(practice).toContain("t('practice.levelNote', { level })")
    expect(practice).toContain('const level = (state.level ?? DEFAULT_LEVEL).toUpperCase()')
    expect(practice).toContain('<Link to="/levels"')
  })
})

