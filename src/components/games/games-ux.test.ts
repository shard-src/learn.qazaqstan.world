import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const count = (text: string, re: RegExp) => (text.match(re) ?? []).length

const gameplay = read('../../pages/GamePlay.tsx')
const empty = read('./GameEmpty.tsx')
const dictionaries = read('../../i18n/games.ts')
const pairs = read('./PairsGame.tsx')
const speed = read('./SpeedGame.tsx')
const assemble = read('./AssembleGame.tsx')
const endings = read('./EndingsGame.tsx')
const sort = read('./SortGame.tsx')
const find = read('./FindGame.tsx')
const reveal = read('./RevealGame.tsx')

const GAMES: Array<[string, string]> = [
  ['Пары', pairs],
  ['Скорость', speed],
  ['Собери слово', assemble],
  ['Окончания', endings],
  ['Сортировка', sort],
  ['Найди слова', find],
  ['Открой слово', reveal],
]

describe('игры: итог и выход', () => {
  it('последний раунд партии показывает итог сразу, без модалки лимита', () => {
    expect(gameplay).not.toContain('games.limit')
    expect(gameplay).not.toContain('leaveAtLimit')
    expect(gameplay).toMatch(/if \(!endless\) \{[\s\S]{0,200}?setResult\(party\)/)
  })

  it('подтверждение выхода спрашивается только у незавершённой партии', () => {
    expect(gameplay).toMatch(/const playing =\s*!!meta && !result && !loading && !error/)
    expect(gameplay).toMatch(/const requestExit = \(\) => \{\s*if \(playing\) \{[\s\S]{0,120}?setLeave\(\{ kind: 'exit' \}\)\s*\} else navigate\('\/games'\)/)
  })

  it('бесконечный режим стартует с экрана итога и показывает свой итог при выходе', () => {
    expect(gameplay).toMatch(/if \(!result \|\| result\.endless \|\| !meta\) return/)
    expect(gameplay).toContain('result.volume')
    expect(gameplay).toContain("t(result.endless ? 'games.resultEndless' : 'games.result')")
    expect(gameplay).toContain("t('games.endlessStart')")
    expect(gameplay).toContain('setResult({ score, xp, best, endless: true, volume: score })')
  })
})

describe('игры: компактная шапка', () => {
  it('шапка фиксированной высоты h-header, заголовок не переносится', () => {
    expect(gameplay).toMatch(/<header className="sticky top-0 z-20 h-header /)
    expect(count(gameplay, /min-w-0 flex-1 truncate/g)).toBeGreaterThanOrEqual(2)
  })

  it('раунды и уровень выбираются в диалоге настроек партии', () => {
    expect(gameplay).toContain("aria-label={t('games.settings')}")
    expect(gameplay).toContain('id="game-rounds"')
    expect(gameplay).toContain('id="game-level"')
  })

  it('у main есть id="main" для visual-check', () => {
    expect(count(gameplay, /<main id="main"/g)).toBe(2)
  })
})

describe('игры: пустые состояния и загрузка', () => {
  it('пустое состояние объясняет причину и даёт действия', () => {
    expect(empty).toContain("<h2 className=\"text-heading\">{t('games.noWords')}</h2>")
    expect(empty).toContain("t('games.noWordsHint')")
    expect(empty).toContain("navigate('/games/' + gameId + '/all')")
    expect(empty).toContain("navigate('/games')")
    expect(empty).toContain("isLevelId(route.segments[2] ?? '')")
  })

  it('каждая игра с данными показывает GameEmpty, когда слов не хватает', () => {
    expect(gameplay).toContain('<GameEmpty gameId={meta.id} />')
    for (const [id, src] of [
      ['assemble', assemble],
      ['endings', endings],
      ['sort', sort],
      ['find', find],
      ['reveal', reveal],
    ] as const) {
      expect(src, id).toContain('<GameEmpty gameId="' + id + '" />')
    }
  })

  it('загрузка игры объявляется role="status"', () => {
    const loading = /<div role="status">\s*<span className="sr-only">\{t\('common\.loading'\)\}<\/span>\s*<Skeleton/
    expect(gameplay).toMatch(loading)
    expect(endings).toMatch(loading)
  })
})

describe('игры: сенсорные цели', () => {
  it('плотная сетка «Найди слова» помечена исключением с обоснованием', () => {
    expect(find).toMatch(/data-cell=\{i\}\s*data-touch="exempt"/)
  })

  it('буквы «Открой слово» не блокируются, чтобы фокус не терялся', () => {
    expect(reveal).toContain('data-letter={letter}')
    expect(reveal).toContain("aria-disabled={used || state !== 'play'}")
    expect(reveal).not.toMatch(/data-letter=\{letter\}[\s\S]{0,200}?\sdisabled=/)
  })

  it('однобуквенные блоки «Собери слово» расширены до сенсорного минимума', () => {
    expect(assemble).toContain('[&_.word-block]:min-w-11')
  })
})

describe('игры: обратная связь после ответа', () => {
  it('все игры показывают панель обратной связи', () => {
    for (const [name, src] of GAMES) expect(src, name).toContain('<FeedbackPanel')
  })

  it('«Пары» при ошибке показывают верную пару, а не выбранную', () => {
    expect(pairs).toMatch(/const kkCard = first\.kk \? first : card\s*const trCard = cards\.find\(\(c\) => c\.wordId === kkCard\.wordId && !c\.kk\)/)
    expect(pairs).toContain('setHint(trCard ? { kk: kkCard, tr: trCard } : null)')
  })

  it('«Скорость» озвучивает вопрос и варианты и держит паузу на обратной связи', () => {
    expect(speed).toContain("import { SpeakButton } from '@/components/SpeakButton'")
    expect(speed).toContain('<SpeakButton text={question.word.kk}')
    expect(speed).toContain('<SpeakButton text={option.kk}')
    expect(speed).toContain('const FEEDBACK_MS = 1200')
    expect(speed).toContain('aria-disabled={picked !== null}')
    expect(speed).toContain('<div data-options')
  })

  it('«Найди слова» сообщает, что такого слова нет в сетке', () => {
    expect(find).toContain("t('games.find.miss')")
    expect(find).toContain('<FeedbackPanel tone="bad"')
  })
})

describe('игры: клавиатура и фокус', () => {
  it('в каждой игре фокус переходит на следующий шаг и возвращается в раунд', () => {
    for (const [name, src] of GAMES) expect(src, name).toMatch(/focus\(\{ preventScroll: true \}\)/)
    for (const [name, src] of [
      ['assemble', assemble],
      ['endings', endings],
      ['sort', sort],
      ['reveal', reveal],
    ] as const) {
      expect(src, name).toContain('ref={nextRef}')
      expect(src, name).toContain('pendingFocus.current = true')
      expect(src, name).toMatch(/if \(!pendingFocus\.current\) return/)
    }
  })

  it('итог и диалог выхода возвращают фокус на главное действие', () => {
    expect(gameplay).toMatch(/if \(result\) againRef\.current\?\.focus\(\{ preventScroll: true \}\)/)
    expect(gameplay).toMatch(/if \(againRef\.current\?\.isConnected\) \{\s*againRef\.current\.focus\(\{ preventScroll: true \}\)\s*return\s*\}/)
  })

  it('сетка «Найди слова» управляется стрелками', () => {
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) expect(find).toContain(key)
    expect(find).toContain('data-cell={i}')
  })
})

describe('игры: словарь', () => {
  it('тексты новых состояний есть на двух языках, ключи лимита удалены', () => {
    expect(dictionaries).not.toContain("'games.limit.")
    for (const key of [
      'games.endlessStart',
      'games.score',
      'games.settings',
      'games.settingsHint',
      'games.noWordsHint',
      'games.find.miss',
    ]) {
      expect(dictionaries, key).toContain("'" + key + "':")
    }
  })
})
