import '@/i18n/cheats'
import '@/i18n/lesson'
import { ArrowLeft, ArrowRight, Printer, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { dataClient, useAsync } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { NamedIcon } from '@/components/Icon'
import { KazakhText } from '@/components/grammar/kazakh'
import { KazakhKeyboard } from '@/components/KazakhKeyboard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { checkAnswerAny, type AnyAnswerCheckResult } from '@/lib/answer-check'
import { LEVEL_IDS } from '@/lib/levels'
import { gradeNoWord } from '@/lib/store'
import type { CheatBlock, CheatDrill, CheatTableCell, Lang, LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'

const FILTERS: readonly ('all' | LevelId)[] = ['all', ...LEVEL_IDS]

/** Адрес сайта в шапке печатной шпаргалки: печатается один раз в начале. */
const SITE_HOST = 'learn.qazaqstan.world'

/** Раздел «Шпаргалки»: список памяток с фильтром по уровню. */
export function CheatsheetsPage() {
  const { data, loading, error, retry } = useAsync((signal) => dataClient.cheatsheetIndex(signal), [])
  const { lang, t, plural } = useI18n()
  const [level, setLevel] = useState<'all' | LevelId>('all')
  const items = (data?.items ?? []).filter((item) => level === 'all' || item.level === level)

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('cheats.title')}</h1>
        <p className="mt-1 max-w-[70ch] text-muted-foreground">{t('cheats.lead')}</p>
      </header>

      <div role="group" aria-label={t('cheats.filter')} className="flex flex-wrap gap-2">
        {FILTERS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={level === id}
            onClick={() => setLevel(id)}
            className={cn(
              'inline-flex min-h-9 min-w-touch items-center justify-center rounded-full border px-3 py-1.5 text-caption font-medium',
              level === id ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {id === 'all' ? t('cheats.all') : id.toUpperCase()}
          </button>
        ))}
      </div>

      {loading ? (
        <div role="status">
          <span className="sr-only">{t('common.loading')}</span>
          <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />
        </div>
      ) : error || !data ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h2 className="text-title">{t('common.error')}</h2>
          <p className="text-muted-foreground">{t('common.errorHint')}</p>
          <Button onClick={retry}>{t('common.retry')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <div>
            <h2 className="text-heading">{t('cheats.empty')}</h2>
            <p className="mt-1 text-muted-foreground">{t('cheats.emptyHint')}</p>
          </div>
          <Button onClick={() => setLevel('all')}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('cheats.resetFilter')}
          </Button>
        </div>
      ) : (
        <>
          <p aria-live="polite" className="num text-caption text-muted-foreground">
            {plural(items.length, 'cheats.count')}
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <li key={item.id}>
                <Link to={'/cheats/' + item.id} className="clay flex h-full flex-col gap-3 p-4 hover:border-primary">
                  <span className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground" aria-hidden="true">
                      <NamedIcon name={item.icon ?? 'file-text'} className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        <KazakhText text={item.title[lang]} />
                      </span>
                      <span className="kk block text-caption text-muted-foreground" lang="kk">
                        {item.kk}
                      </span>
                    </span>
                    <Badge variant="secondary">{item.level.toUpperCase()}</Badge>
                  </span>
                  <span className="text-caption text-muted-foreground">
                    <KazakhText text={item.summary[lang]} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/** Одна шпаргалка: блоки, режим самопроверки и тренажёр с пропусками. */
export function CheatsheetPage({ id }: { id: string }) {
  const { data, loading, error, retry } = useAsync(async (signal) => {
    const index = await dataClient.cheatsheetIndex(signal)
    // Неизвестный id не запрашиваем: по такому адресу может лежать другой файл (например, index).
    if (!index.items.some((item) => item.id === id)) return { sheet: null, index }
    const sheet = await dataClient.cheatsheet(id, signal)
    return { sheet, index }
  }, [id])
  const { lang, t } = useI18n()
  const [hide, setHide] = useState(false)
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    setShown(new Set())
  }, [id, hide])

  const reveal = (key: string) => setShown((prev) => new Set(prev).add(key))

  if (loading) {
    return (
      <div role="status">
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="h-96 w-full rounded-xl" aria-hidden="true" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="clay flex flex-col items-start gap-4 p-6">
        <h1 className="text-title">{t('common.error')}</h1>
        <p className="text-muted-foreground">{t('common.errorHint')}</p>
        <Button onClick={retry}>{t('common.retry')}</Button>
      </div>
    )
  }

  const sheet = data?.sheet
  if (!data || !sheet || !Array.isArray(sheet.blocks) || !Array.isArray(sheet.drill)) {
    return (
      <div className="clay flex flex-col items-start gap-4 p-6">
        <h1 className="text-title">{t('cheats.notFound')}</h1>
        <Button asChild>
          <Link to="/cheats">{t('cheats.back')}</Link>
        </Button>
      </div>
    )
  }

  const { index } = data
  const pos = index.items.findIndex((item) => item.id === id)
  const prev = pos > 0 ? index.items[pos - 1] : null
  const next = pos >= 0 && pos + 1 < index.items.length ? index.items[pos + 1] : null

  return (
    <div className="flex flex-col gap-6">
      <div className="print-hide">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/cheats">
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t('cheats.back')}
          </Link>
        </Button>
      </div>

      <header className="flex flex-col gap-3">
        <p className="print-only text-caption">{SITE_HOST}</p>
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground" aria-hidden="true">
            <NamedIcon name={sheet.icon ?? 'file-text'} className="size-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-title">
              <KazakhText text={sheet.title[lang]} />
            </h1>
            <p className="kk text-muted-foreground" lang="kk">
              {sheet.kk}
            </p>
          </div>
          <Badge variant="secondary" className="ml-auto">
            {sheet.level.toUpperCase()}
          </Badge>
        </div>
        <p className="max-w-[70ch] text-muted-foreground">
          <KazakhText text={sheet.summary[lang]} />
        </p>
      </header>

      <div className="clay flex flex-wrap items-center gap-3 p-4 print-hide">
        <label htmlFor="cheat-self" className="grid min-h-touch min-w-touch shrink-0 cursor-pointer place-items-center">
          <Switch id="cheat-self" checked={hide} onCheckedChange={setHide} />
        </label>
        <Label htmlFor="cheat-self" className="min-w-0 text-label font-medium">
          {t('cheats.selfCheck')}
        </Label>
        {hide ? <span className="text-caption text-muted-foreground">{t('cheats.selfCheckHint')}</span> : null}
        <Button type="button" variant="outline" className="ml-auto" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          {t('cheats.print')}
        </Button>
      </div>

      {sheet.blocks.map((block, i) => (
        <BlockView
          key={i}
          block={block}
          prefix={String(i)}
          lang={lang}
          hide={hide}
          shown={shown}
          onReveal={reveal}
          fallbackLabel={sheet.title[lang]}
        />
      ))}

      {sheet.drill.length > 0 ? <Drill key={id} items={sheet.drill} /> : null}

      <nav className="flex flex-wrap items-center justify-between gap-3 print-hide">
        {prev ? (
          <Button variant="outline" asChild>
            <Link to={'/cheats/' + prev.id}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t('cheats.prev')}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {next ? (
          <Button variant="outline" asChild>
            <Link to={'/cheats/' + next.id}>
              {t('cheats.next')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </nav>
    </div>
  )
}

interface CellProps {
  cell: CheatTableCell
  id: string
  lang: Lang
  hide: boolean
  shown: ReadonlySet<string>
  onReveal: (id: string) => void
}

/**
 * Ячейка: казахское слово и перевод; в режиме самопроверки перевод открывается нажатием.
 * Кнопка раскрытия не размонтируется после нажатия: фокус остаётся на ней, а aria-expanded
 * сообщает состояние; при печати перевод виден и без раскрытия.
 */
function Cell({ cell, id, lang, hide, shown, onReveal }: CellProps) {
  const { t } = useI18n()
  if (typeof cell === 'string') {
    return (
      <span className="kk" lang="kk">
        {cell}
      </span>
    )
  }
  if (!hide) {
    return (
      <span>
        <span className="kk block" lang="kk">
          {cell.kk}
        </span>
        <span className="block text-caption text-muted-foreground">
          <KazakhText text={cell[lang]} />
        </span>
      </span>
    )
  }
  const revealed = shown.has(id)
  return (
    <button
      type="button"
      onClick={() => onReveal(id)}
      aria-expanded={revealed}
      className="flex w-full flex-col items-start gap-0.5 rounded-sm text-left"
    >
      {revealed ? (
        <>
          <span className="sr-only">{t('cheats.revealed')}: </span>
          <span className="kk" lang="kk">{cell.kk}</span>
          <span className="block text-caption text-muted-foreground">
            <KazakhText text={cell[lang]} />
          </span>
        </>
      ) : (
        <>
          <span className="sr-only">{t('cheats.reveal')}: </span>
          <span className="kk" lang="kk">{cell.kk}</span>
          <span className="text-caption text-muted-foreground print-hide" aria-hidden="true">
            •••
          </span>
          {/* Перевод всегда в разметке: на экране его заменяет многоточие, при печати он виден. */}
          <span className="print-reveal text-caption text-muted-foreground" aria-hidden="true">{cell[lang]}</span>
        </>
      )}
    </button>
  )
}

function BlockView({
  block,
  prefix,
  lang,
  hide,
  shown,
  onReveal,
  fallbackLabel,
}: {
  block: CheatBlock
  prefix: string
  lang: Lang
  hide: boolean
  shown: ReadonlySet<string>
  onReveal: (id: string) => void
  /** Название шпаргалки: запасное имя таблицы, если у блока нет подписи. */
  fallbackLabel: string
}) {
  if (block.type === 'note') {
    return (
      <p className="rounded-lg border-l-4 border-primary bg-accent px-4 py-3 text-accent-foreground">
        <KazakhText text={block.text[lang]} />
      </p>
    )
  }

  if (block.type === 'list') {
    return (
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {block.items.map((item, i) => (
          <li key={i} className="clay p-3">
            <Cell cell={item} id={prefix + ':' + i} lang={lang} hide={hide} shown={shown} onReveal={onReveal} />
          </li>
        ))}
      </ul>
    )
  }

  // Таблица шире экрана прокручивается по горизонтали: обёртка доступна с клавиатуры
  // (tabindex=0) и названа подписью блока на языке страницы (или названием шпаргалки).
  const tableLabel = block.caption?.[lang]?.trim() || fallbackLabel.trim()

  return (
    <section className="flex flex-col gap-2">
      {block.caption ? (
        <h2 className="text-heading">
          <KazakhText text={block.caption[lang]} />
        </h2>
      ) : null}
      <div
        role="region"
        tabIndex={0}
        aria-label={tableLabel}
        className="overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b bg-muted">
              {block.head[lang].map((title, i) => (
                <th key={i} scope="col" className="px-3 py-2 text-left font-semibold">
                  <KazakhText text={title} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri} className="border-b last:border-b-0 even:bg-sunken/60">
                {row.map((cell, ci) => (
                  <td key={ci} className="px-3 py-2 align-top">
                    <Cell
                      cell={cell}
                      id={prefix + ':' + ri + ':' + ci}
                      lang={lang}
                      hide={hide}
                      shown={shown}
                      onReveal={onReveal}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** Тренажёр шпаргалки: вставить недостающие буквы. */
function Drill({ items }: { items: CheatDrill[] }) {
  const { lang, t } = useI18n()
  const { update } = useStore()
  const [index, setIndex] = useState(0)
  const [value, setValue] = useState('')
  const [checked, setChecked] = useState<boolean | null>(null)
  const [result, setResult] = useState<AnyAnswerCheckResult | null>(null)
  const [ok, setOk] = useState(0)
  const [done, setDone] = useState(false)

  const item = items[index] as CheatDrill
  const gap = item.q.indexOf('___')
  const stem = gap >= 0 ? item.q.slice(0, gap) : item.q
  const tail = gap >= 0 ? item.q.slice(gap + 3) : ''
  const last = index + 1 >= items.length
  // Проверить можно один раз: второй клик до перерисовки не должен дать второй ответ.
  const answered = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const check = () => {
    if (checked !== null || answered.current || !value.trim()) return
    answered.current = true
    const res = checkAnswerAny([item.a, ...(item.alt ?? [])], value)
    setResult(res)
    setChecked(res.ok)
    if (res.ok) setOk((n) => n + 1)
    update((s) => gradeNoWord(s, res.ok))
  }

  const next = () => {
    if (last) {
      setDone(true)
      return
    }
    setIndex(index + 1)
    setValue('')
    setChecked(null)
    setResult(null)
    answered.current = false
  }

  const restart = () => {
    setIndex(0)
    setValue('')
    setChecked(null)
    setResult(null)
    answered.current = false
    setOk(0)
    setDone(false)
  }

  return (
    <section className="clay flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 id="cheat-drill-title" className="min-w-0 text-heading">
          {t('cheats.drill')}
        </h2>
        <span className="num shrink-0 text-caption text-muted-foreground print-hide">
          {done ? ok + ' / ' + items.length : t('cheats.drillCount', { i: index + 1, n: items.length })}
        </span>
      </div>

      {done ? (
        <div className="flex flex-col items-start gap-3 print-hide">
          <p className="text-title">
            {t('cheats.drillDone')}: {ok} / {items.length}
          </p>
          <Button variant="outline" onClick={restart}>
            {t('cheats.drillRestart')}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (checked === null) check()
            else next()
          }}
          className="flex flex-col gap-4 print-hide"
        >
          <div>
            <p className="kk text-display" lang="kk">
              {stem}
              <span
                className={cn(
                  'inline-block min-w-12 border-b-2 border-dashed border-input',
                  checked !== null && 'border-solid border-primary text-primary',
                )}
              >
                {checked === null ? '\u00A0' : (result?.matched ?? item.a)}
              </span>
              {tail}
            </p>
            <p className="mt-1 text-muted-foreground">
              <KazakhText text={item[lang]} />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Input
              id="cheat-drill"
              ref={inputRef}
              aria-labelledby="cheat-drill-title"
              className="kk h-12 w-40 text-lg"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={checked !== null}
              lang="kk"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={Math.max(item.a.length, ...(item.alt ?? []).map((alt) => alt.length)) + 3}
            />
            <Button type="submit" disabled={checked === null && !value.trim()}>
              {checked === null ? t('cheats.drillCheck') : last ? t('cheats.drillFinish') : t('cheats.drillNext')}
            </Button>
          </div>

          {checked === null ? (
            <KazakhKeyboard inputRef={inputRef} onInsert={setValue} label={t('cheats.keyboard.label')} />
          ) : null}

          <p className="text-caption text-muted-foreground">{t('cheats.drillHint')}</p>

          {checked !== null ? (
            <FeedbackPanel tone={checked ? 'ok' : 'bad'} title={checked ? t('cheats.drillCorrect') : t('cheats.drillWrong')}>
              {result?.layout ? <p className="mt-1 text-caption">{t('cheats.drillLayout')}</p> : null}
              {result?.close ? <p className="mt-1 text-caption">{t('cheats.drillClose')}</p> : null}
              <p className="mt-1">
                <span className="kk" lang="kk">
                  {item.q.replace('___', result?.matched ?? item.a)}
                </span>{' '}
                — <KazakhText text={item[lang]} />
              </p>
            </FeedbackPanel>
          ) : null}
        </form>
      )}

      {/* На печати вместо интерактивного тренажёра — готовые ответы без пустых мест. */}
      <div className="print-only">
        <h3 className="text-heading">{t('cheats.drillPrint')}</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {items.map((it, i) => (
            <li key={i}>
              <span className="kk" lang="kk">
                {it.q.replace('___', it.a)}
              </span>{' '}
              — <KazakhText text={it[lang]} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
