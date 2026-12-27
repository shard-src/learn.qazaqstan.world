// Экспорт выборки словаря: чистые функции без DOM.
// CSV — RFC 4180 с BOM (для Excel и LibreOffice), TSV — для импорта в Anki.
import type { Lang, LevelId, Word } from '@/lib/types'

/** Служебные данные для колонок и тегов: уровни и названия тем по id категории. */
export interface ExportMeta {
  /** Уровень темы по id категории. */
  levels?: ReadonlyMap<string, LevelId>
  /** Название темы по id категории; без него в файл попадает id темы. */
  topics?: ReadonlyMap<string, string>
}

/** Заголовок CSV: всегда на английском, чтобы таблицу понимали Excel и LibreOffice. */
export const CSV_HEADER = ['word', 'translation', 'example', 'example_translation', 'level', 'topic'] as const

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

/** Поле CSV: в кавычках, если внутри запятая, кавычка или перевод строки; кавычки удваиваются. */
function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return '"' + value.replace(/"/g, '""') + '"'
  return value
}

/**
 * CSV выборки слов: UTF-8 с BOM, запятая как разделитель, записи через CRLF (RFC 4180).
 * Первая строка — заголовок на английском; переводы и примеры берутся на языке интерфейса.
 */
export function toCsv(words: readonly Word[], lang: Lang, meta: ExportMeta = {}): string {
  const lines: string[] = [CSV_HEADER.map(csvField).join(',')]
  for (const word of words) {
    const tr = word[lang] as Word['ru'] | undefined
    const level = text(meta.levels?.get(word.catId))
    const topic = text(meta.topics?.get(word.catId) ?? word.catId)
    lines.push(
      [text(word.kk), text(tr?.w), text(word.ex), text(tr?.ex), level, topic].map(csvField).join(','),
    )
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

/** Поле TSV: табуляции и переводы строк заменяются пробелами, иначе Anki разрежет запись. */
function tsvField(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ').trim()
}

/** Тег Anki не содержит пробелов и управляющих символов. */
function tsvTag(value: string): string {
  return value.replace(/[\s\u0000-\u001f]+/g, '')
}

/** Вторая колонка Anki: перевод, пример и перевод примера через длинное тире. */
function ankiBack(word: Word, lang: Lang): string {
  const tr = word[lang] as Word['ru'] | undefined
  return [text(tr?.w), text(word.ex), text(tr?.ex)]
    .map(tsvField)
    .filter((part) => part !== '')
    .join(' — ')
}

/**
 * TSV для импорта в Anki: без заголовка, три колонки через табуляцию —
 * слово, перевод с примером и переводом примера, теги (уровень и id темы).
 * Пустая выборка даёт пустую строку.
 */
export function toAnkiTsv(words: readonly Word[], lang: Lang, meta: ExportMeta = {}): string {
  if (words.length === 0) return ''
  const lines = words.map((word) => {
    const front = tsvField(text(word.kk))
    const back = ankiBack(word, lang)
    const tags = [text(meta.levels?.get(word.catId)), text(word.catId)]
      .map((tag) => tsvTag(tag))
      .filter((tag) => tag !== '')
      .join(' ')
    return [front, back, tags].join('\t')
  })
  return lines.join('\n') + '\n'
}

export type ExportKind = 'csv' | 'anki'

/** Части фильтра словаря, которые попадают в имя файла. */
export interface ExportNameParts {
  level?: string
  catId?: string
  status?: string
  query?: string
}

/** Слаг для имени файла: строчные буквы и цифры (включая казахские), остальное — дефис. */
function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

/**
 * Имя файла экспорта по фильтру и дате: kazakh-trainer-<уровень>-<тема>-<статус>-<поиск>-<дата>.<ext>.
 * Значения по умолчанию ('all' и пустой поиск) опускаются; дата — в виде YYYY-MM-DD.
 */
export function exportFileName(kind: ExportKind, parts: ExportNameParts, date: string): string {
  const chunks: string[] = ['kazakh-trainer']
  const level = parts.level && parts.level !== 'all' ? slug(parts.level) : ''
  const topic = parts.catId && parts.catId !== 'all' ? slug(parts.catId) : ''
  const status = parts.status && parts.status !== 'all' ? slug(parts.status) : ''
  const query = parts.query ? slug(parts.query) : ''
  for (const chunk of [level, topic, status, query]) {
    if (chunk) chunks.push(chunk)
  }
  const day = slug(date)
  if (day) chunks.push(day)
  return chunks.join('-') + (kind === 'csv' ? '.csv' : '.tsv')
}
