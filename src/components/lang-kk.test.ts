import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

/** Файлы моей зоны (вне PR #38), которые выводят казахский текст. */
const ZONE = [
  './Blocks.tsx',
  './ErrorBoundary.tsx',
  './ExplainPanel.tsx',
  './GrammarSheet.tsx',
  './KazakhKeyboard.tsx',
  './grammar/GrammarHead.tsx',
  './dict/WordItem.tsx',
  './games/AssembleGame.tsx',
  './games/EndingsGame.tsx',
  './games/FindGame.tsx',
  './games/PairsGame.tsx',
  './games/RevealGame.tsx',
  './games/SortGame.tsx',
  './games/SpeedGame.tsx',
  '../pages/Cheatsheets.tsx',
  '../pages/Course.tsx',
  '../pages/LevelTest.tsx',
  '../pages/Levels.tsx',
  '../pages/Progress.tsx',
  '../pages/Session.tsx',
]

/** Файлы моей зоны, в которых только русский интерфейс: казахских текстовых узлов нет. */
const INTERFACE_ONLY = [
  './AchievementsToast.tsx',
  './Ring.tsx',
  './SaveStatusBanner.tsx',
  './StatTile.tsx',
  '../pages/GamePlay.tsx',
  '../pages/Games.tsx',
  '../pages/Grammar.tsx',
  '../pages/NotFound.tsx',
]

/** Открывающий тег, внутри которого стоит className: учитывает вложенные фигурные скобки. */
function tagAt(text: string, classNameIndex: number): string {
  const start = text.lastIndexOf('<', classNameIndex)
  let depth = 0
  let i = start + 1
  for (; i < text.length; i++) {
    const ch = text[i]
    if (ch === '{') depth += 1
    else if (ch === '}' && depth > 0) depth -= 1
    else if (ch === '>' && depth === 0) break
  }
  return text.slice(start, i + 1)
}

describe('разметка lang="kk" в моей зоне', () => {
  it('каждый элемент с литеральным классом kk помечен lang', () => {
    let checked = 0
    for (const rel of ZONE) {
      const src = read(rel)
      const re = /className="([^"]*)"/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src))) {
        const classes = (m[1] ?? '').split(/\s+/).filter(Boolean)
        if (!classes.includes('kk')) continue
        checked += 1
        const tag = tagAt(src, m.index)
        // Значение атрибута важно: lang="en" или lang="ru" на казахском тексте — та же ошибка.
        expect(tag, rel + ': ' + tag.slice(0, 140)).toMatch(/\blang="kk"|\blang=\{[^}]*['"]kk['"]/)
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12)
  })

  it('условные казахские строки получают lang="kk" только для казахского текста', () => {
    const pairs = read('./games/PairsGame.tsx')
    expect(pairs).toContain("lang={card.kk ? 'kk' : undefined}")

    const speed = read('./games/SpeedGame.tsx')
    expect(speed).toContain("lang={question.toKk ? undefined : 'kk'}")
    expect(speed).toContain("lang={question.toKk ? 'kk' : undefined}")

    const levelTest = read('../pages/LevelTest.tsx')
    expect(levelTest).toContain("lang={kk ? 'kk' : undefined}")

    const explain = read('./ExplainPanel.tsx')
    expect(explain).toContain("lang={ending.wrong ? 'kk' : undefined}")
    expect(explain).toContain("lang={ending.right ? 'kk' : undefined}")
    expect(explain).toContain('<span className="sr-only" lang={lang}>')
  })

  it('страницы и плашки без казахского текста не помечают интерфейс lang="kk"', () => {
    for (const rel of INTERFACE_ONLY) {
      const src = read(rel)
      expect(src, rel).not.toMatch(/lang=["']kk["']/)
    }
  })
})

/** Исходник без привязки к переносам строк: проверки структуры не зависят от форматирования. */
function flat(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

describe('разметка lang="kk" в шпаргалках, на главной и в занятии', () => {
  it('заголовок главной «Қазақ тілі» помечен lang="kk", хотя у него нет класса kk', () => {
    const course = read('../pages/Course.tsx')
    expect(flat(course)).toContain('<h1 className="text-display" lang="kk">{t(\'app.name\')}</h1>')
  })

  it('шпаргалка: кнопка самопроверки отдаёт казахское слово узлом lang="kk", а подсказку — отдельно', () => {
    const cheats = read('../pages/Cheatsheets.tsx')
    const source = flat(cheats)
    // Строка aria-label не умеет lang внутри: подсказка и слово разведены по узлам.
    expect(source).not.toContain("aria-label={t('cheats.reveal')")
    expect(source).toContain("<span className=\"sr-only\">{t('cheats.reveal')}: </span>")
    expect(source).toContain('<span className="kk" lang="kk">{cell.kk}</span>')
    expect(source).toContain('className="print-reveal text-caption text-muted-foreground" aria-hidden="true">')
  })

  it('занятие: ChoiceView передаёт optionKk для казахских вариантов, QuizView различает казахский набор и переведённый', () => {
    const source = flat(read('../pages/Session.tsx'))
    expect(source).toContain('promptKk={!toKk} options={options} optionKk={toKk}')
    expect(source).toContain("const kkSet = 'kk' in task.item.options")
    expect(source).toContain('optionKk={kkSet ? hasKazakhLetters : false}')
    expect(source).toContain('optionKkSet={kkSet}')
    // Форму набора определяет только эта строка: у ru/en-набора ключа kk нет, разметки быть не должно.
    expect(source.match(/'kk' in task\.item\.options/g) ?? []).toHaveLength(1)
    // Остальные вызовы Options: казахские варианты уже с optionKk, переведённые — без него.
    expect(source).toContain('options={task.options.map((w) => w.kk)} optionKk')
    expect(source).toContain('<Options options={task.options.map((w) => w[lang].w)} correct=')
    expect(source).toContain('<Options options={task.options.map((w) => w[lang].ex)} correct=')
  })

  it('занятие: имя карточки — казахское слово в узле lang="kk" и подсказка на языке интерфейса', () => {
    const session = read('../pages/Session.tsx')
    const source = flat(session)
    expect(session).not.toMatch(/aria-label=\{flipped \?/)
    expect(source).toContain("<span className=\"sr-only\"> {flipped ? ( word[lang].w ) : ( <> <span lang=\"kk\">{word.kk}</span>. {t('lesson.card.tapToFlip')} </> )} </span>")
    // Видимые стороны карточки скрыты от скринридера: имя кнопки собирается из sr-only узла.
    expect(source).toContain(
      'className="flip-face card-fit clay clay-raised flex min-h-52 flex-col items-center justify-center gap-3 p-6 text-center" aria-hidden="true"',
    )
    expect(source).toContain(
      'className="flip-face flip-back card-fit clay clay-raised flex min-h-52 flex-col items-center justify-center gap-3 p-6 text-center" aria-hidden="true"',
    )
  })
})

describe('остатки разметки lang="kk": бренд, уровни, достижения, слабые слова', () => {
  it('ссылка на главную в шапке помечена lang="kk", знак «Қ» остаётся декоративным', () => {
    const shell = read('./AppShell.tsx')
    const source = flat(shell)
    expect(source).toContain("aria-label={t('app.name')}")
    expect(source).toMatch(/<Link to="\/" [^>]*lang="kk"/)
    expect(source).toMatch(/<span className="grid size-9 [^"]*" aria-hidden="true"\s*> Қ <\/span>/)
  })

  it('уровни: справочная ссылка размечена через KazakhText', () => {
    const levels = read('../pages/Levels.tsx')
    expect(levels).toContain("import { KazakhText } from '@/components/grammar/kazakh'")
    expect(flat(levels)).toContain('<KazakhText text={source.title[lang]} />')
  })

  it('достижения: первое слово названия уровня — lang="kk", остальное — на языке интерфейса', () => {
    const xp = read('./XpLevelName.tsx')
    expect(xp).toContain('<span lang="kk">{first}</span>')
    expect(xp).toContain('{rest}')

    const ach = read('../pages/Achievements.tsx')
    const source = flat(ach)
    expect(ach).toContain("import { XpLevelName } from '@/components/XpLevelName'")
    // Текущий уровень и строка «До уровня …» выводят название компонентом.
    expect(source).toContain('<p className="text-heading"> <XpLevelName name={levelName} /> </p>')
    expect(source).toContain('<XpLevelName name={nextName} />')
    // Доступные подписи остаются строками.
    expect(source).toContain(
      "aria-label={t('achievements.xp.progressLabel', { n: xp.level.number, name: levelName, pct })}",
    )
    expect(source).toContain('aria-valuetext={xpValueText}')
  })

  it('прогресс: слабое слово помечено lang="kk"', () => {
    const progress = read('../pages/Progress.tsx')
    expect(progress).toContain('<span className="kk block break-words" lang="kk">{item.kk}</span>')
  })
})
