import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Course, LevelId, Word, WordEntry } from '@/lib/types'
import { CSV_HEADER, exportFileName, toAnkiTsv, toCsv, type ExportMeta } from './export'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))

interface WordsFile {
  id: string
  words: WordEntry[]
}

interface RealData {
  words: Word[]
  meta: ExportMeta
}

let real: RealData

beforeAll(async () => {
  const course = JSON.parse(await readFile(path.join(DATA_ROOT, 'course.json'), 'utf8')) as Course
  const names = (await readdir(path.join(DATA_ROOT, 'words'))).filter((name) => name.endsWith('.json'))
  const words: Word[] = []
  for (const name of names.sort()) {
    const file = JSON.parse(await readFile(path.join(DATA_ROOT, 'words', name), 'utf8')) as WordsFile
    for (const entry of file.words) {
      words.push({ ...entry, id: file.id + ':' + entry.kk.toLowerCase(), catId: file.id })
    }
  }
  real = {
    words,
    meta: {
      levels: new Map(course.categories.map((c) => [c.id, c.level] as const)),
      topics: new Map(course.categories.map((c) => [c.id, c.name.ru] as const)),
    },
  }
  expect(real.words.length).toBeGreaterThan(2000)
})

/** Разбор CSV по RFC 4180: кавычки, удвоенные кавычки, запятые и переводы строк внутри полей. */
function parseCsv(input: string): string[][] {
  const text = input.startsWith('\uFEFF') ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i += 1
        continue
      }
      field += ch
      i += 1
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      i += 1
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      i += 1
      continue
    }
    if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i += 2
      continue
    }
    if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i += 1
      continue
    }
    field += ch
    i += 1
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function dirtyWord(): Word {
  return {
    id: 'topic:слово',
    catId: 'topic, "x"',
    kk: 'Сәлем,\t"дос"\nжаңа жол 😀',
    ex: 'Бір,\tекі\r\n"үш"',
    ru: { w: 'Привет, "друг"\nс переводом', ex: 'Пример,\tс "кавычками"\nи переносом' },
    en: { w: 'Hello, "friend"\t tab', ex: 'Line1\nLine2, "quoted"' },
  }
}

describe('CSV выборки словаря', () => {
  it('начинается с BOM и заголовка на английском', () => {
    const csv = toCsv([], 'ru')
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const rows = parseCsv(csv)
    expect(rows).toEqual([[...CSV_HEADER]])
    expect(csv.slice(1).split('\r\n')[0]).toBe('word,translation,example,example_translation,level,topic')
  })

  it('пустая выборка даёт только BOM и заголовок', () => {
    expect(toCsv([], 'ru')).toBe('\uFEFFword,translation,example,example_translation,level,topic\r\n')
  })

  it('на реальных словах даёт ровно по строке на слово в обоих языках', () => {
    for (const lang of ['ru', 'en'] as const) {
      const csv = toCsv(real.words, lang, real.meta)
      expect(csv.startsWith('\uFEFF')).toBe(true)
      const rows = parseCsv(csv)
      expect(rows).toHaveLength(real.words.length + 1)
      expect(rows[0]).toEqual([...CSV_HEADER])
      for (let i = 0; i < real.words.length; i++) {
        const w = real.words[i]
        const row = rows[i + 1]
        expect(row).toHaveLength(6)
        expect(row[0]).toBe(w.kk)
        expect(row[1]).toBe(w[lang].w)
        expect(row[2]).toBe(w.ex)
        expect(row[3]).toBe(w[lang].ex)
        expect(row[4]).toBe(real.meta.levels?.get(w.catId) ?? '')
        expect(row[5]).toBe(real.meta.topics?.get(w.catId) ?? w.catId)
      }
    }
  })

  it('кавычки, запятые, табуляции, переводы строк и эмодзи переживают разбор без потерь', () => {
    const word = dirtyWord()
    const meta: ExportMeta = {
      levels: new Map<string, LevelId>([[word.catId, 'a1']]),
      topics: new Map<string, string>([[word.catId, 'Тема, "цитата";\r\nэмодзи 😀']]),
    }
    for (const lang of ['ru', 'en'] as const) {
      const csv = toCsv([word], lang, meta)
      const rows = parseCsv(csv)
      expect(rows).toHaveLength(2)
      expect(rows[1]).toEqual([
        word.kk,
        word[lang].w,
        word.ex,
        word[lang].ex,
        'a1',
        'Тема, "цитата";\r\nэмодзи 😀',
      ])
      // Кавычки внутри полей удвоены, а не оборваны.
      expect(csv).toContain('""')
    }
    // Запись с переводом строки внутри поля остаётся в кавычках и не рвёт запись.
    const single = toCsv([word], 'ru', meta)
    expect(single).toContain('"Сәлем,\t""дос""\nжаңа жол 😀"')
  })

  it('без meta уровень пустой, а темой становится id категории', () => {
    const rows = parseCsv(toCsv([dirtyWord()], 'en'))
    expect(rows[1][4]).toBe('')
    expect(rows[1][5]).toBe('topic, "x"')
  })

  it('детерминирован', () => {
    const a = toCsv(real.words, 'ru', real.meta)
    const b = toCsv(real.words, 'ru', real.meta)
    expect(a).toBe(b)
  })
})

describe('TSV для Anki', () => {
  it('пустая выборка даёт пустую строку', () => {
    expect(toAnkiTsv([], 'ru')).toBe('')
  })

  it('на реальных словах: без заголовка и BOM, по строке на слово, три колонки', () => {
    const tsv = toAnkiTsv(real.words, 'ru', real.meta)
    expect(tsv.charCodeAt(0)).not.toBe(0xfeff)
    expect(tsv.endsWith('\n')).toBe(true)
    const lines = tsv.slice(0, -1).split('\n')
    expect(lines).toHaveLength(real.words.length)
    for (let i = 0; i < real.words.length; i++) {
      const w = real.words[i]
      const line = lines[i]
      expect(line).not.toMatch(/[\r\n]/)
      const fields = line.split('\t')
      expect(fields).toHaveLength(3)
      expect(fields[0]).toBe(w.kk)
      expect(fields[1]).toContain(w.ru.w)
      expect(fields[1]).toContain(w.ex)
      expect(fields[1]).toContain(w.ru.ex)
      const level = real.meta.levels?.get(w.catId)
      expect(fields[2]).toBe(level + ' ' + w.catId)
      expect(fields[2].split(' ').every((tag) => tag.length > 0 && !/\s/.test(tag))).toBe(true)
    }
  })

  it('заменяет табуляции и переводы строк пробелами, сохраняя кавычки, запятые, эмодзи и казахские буквы', () => {
    const word = dirtyWord()
    const meta: ExportMeta = {
      levels: new Map<string, LevelId>([[word.catId, 'a1']]),
      topics: new Map<string, string>([[word.catId, 'Тема']]),
    }
    const tsv = toAnkiTsv([word], 'ru', meta)
    expect(tsv.endsWith('\n')).toBe(true)
    const lines = tsv.slice(0, -1).split('\n')
    expect(lines).toHaveLength(1)
    const line = lines[0]
    const fields = line.split('\t')
    expect(fields).toHaveLength(3)
    expect(fields[0]).toBe('Сәлем, "дос" жаңа жол 😀')
    expect(fields[1]).toBe('Привет, "друг" с переводом — Бір, екі "үш" — Пример, с "кавычками" и переносом')
    expect(fields[2]).toBe('a1 topic,"x"')
    // В самих полях нет табуляций и переводов строк: только два разделителя-табуляции.
    expect(line.match(/\t/g)).toHaveLength(2)
    expect(line).not.toMatch(/[\r\n]/)
  })

  it('перевод на английском и казахские буквы не теряются', () => {
    const word = dirtyWord()
    const fields = toAnkiTsv([word], 'en').slice(0, -1).split('\t')
    expect(fields[0]).toBe('Сәлем, "дос" жаңа жол 😀')
    expect(fields[1]).toBe('Hello, "friend"  tab — Бір, екі "үш" — Line1 Line2, "quoted"')
  })

  it('без meta теги содержат только id темы, без пробелов внутри', () => {
    const word = { ...dirtyWord(), catId: 'my topic' }
    const fields = toAnkiTsv([word], 'ru').slice(0, -1).split('\t')
    expect(fields[2]).toBe('mytopic')
  })

  it('детерминирован', () => {
    expect(toAnkiTsv(real.words, 'en', real.meta)).toBe(toAnkiTsv(real.words, 'en', real.meta))
  })
})

describe('имя файла экспорта', () => {
  it('складывает фильтр и дату как в примере', () => {
    expect(
      exportFileName('csv', { level: 'a1', catId: 'greetings', status: 'all', query: '' }, '2026-12-27'),
    ).toBe('kazakh-trainer-a1-greetings-2026-12-27.csv')
    expect(exportFileName('anki', { level: 'a1', catId: 'greetings', status: 'all', query: '' }, '2026-12-27')).toBe(
      'kazakh-trainer-a1-greetings-2026-12-27.tsv',
    )
  })

  it('опускает значения по умолчанию', () => {
    expect(exportFileName('csv', { level: 'all', catId: 'all', status: 'all', query: '' }, '2026-12-27')).toBe(
      'kazakh-trainer-2026-12-27.csv',
    )
    expect(exportFileName('csv', { level: 'all', catId: 'all', status: 'all' }, '2026-12-27')).toBe(
      'kazakh-trainer-2026-12-27.csv',
    )
  })

  it('добавляет статус и поиск и убирает опасные символы', () => {
    const name = exportFileName(
      'anki',
      { level: 'b1', catId: 'family', status: 'due', query: '  Сәлем, дос/ "x"  ' },
      '2026-12-27',
    )
    expect(name).toBe('kazakh-trainer-b1-family-due-сәлем-дос-x-2026-12-27.tsv')
    expect(name).not.toMatch(/[\\/:*?"<>|]/)
  })

  it('детерминировано', () => {
    const parts = { level: 'a2', catId: 'food', status: 'learning', query: 'нан' }
    expect(exportFileName('csv', parts, '2026-12-27')).toBe(exportFileName('csv', parts, '2026-12-27'))
  })
})
