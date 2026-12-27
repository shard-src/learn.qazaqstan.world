import { ChevronDown, FileDown, FileSpreadsheet, RotateCcw, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { DictLiveStatus } from '@/components/dict/DictLiveStatus'
import { WordItem } from '@/components/dict/WordItem'
import {
  autoMore,
  canAutoLoad,
  initialPager,
  manualMore,
  pagerFor,
  shownCount,
} from '@/components/dict/paging'
import {
  buildDictPath,
  filterWords,
  isStatusFilter,
  parseDictRoute,
  STATUS_FILTERS,
  type DictFilters,
} from '@/components/dict/filter'
import { downloadText } from '@/components/download'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { exportFileName, toAnkiTsv, toCsv, type ExportKind } from '@/lib/export'
import { LEVEL_IDS } from '@/lib/levels'
import { todayKey, wordStatus } from '@/lib/store'

/** Запас до конца списка, после которого автоподгрузка добавляет следующую порцию. */
const AUTO_ROOT_MARGIN = '600px 0px'

/** Страница «Словарь»: поиск, фильтры по теме и статусу, порционная выдача и экспорт выборки. */
export function DictionaryPage() {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t, plural } = useI18n()
  const route = useRoute()

  const categoryIds = useMemo(() => course.categories.map((c) => c.id), [course])
  // Словарь берёт только слова тем: без морфем и викторин — вместо трёх файлов на тему один.
  const { data, loading, error, retry } = useAsync(
    (signal) => dataClient.words(categoryIds, signal),
    [categoryIds],
  )

  const words = useMemo(() => data ?? [], [data])
  const levels = useMemo(() => new Map(course.categories.map((c) => [c.id, c.level] as const)), [course])
  const filters = useMemo(() => parseDictRoute(route.segments, categoryIds), [route.segments, categoryIds])

  // Поле поиска держим локально, чтобы ввод не зависел от перерисовки роутера;
  // при переходе по сохранённой ссылке значение подтягивается из адреса.
  const [queryInput, setQueryInput] = useState(filters.query)
  useEffect(() => {
    setQueryInput(filters.query)
  }, [filters.query])

  // Один момент времени на расчёт: список и статусы слов считаются по одному и тому же «сейчас».
  const now = useMemo(() => Date.now(), [data, filters, state])

  const filtered = useMemo(
    () => filterWords(words, filters, state, lang, now, levels),
    [words, filters, state, lang, now, levels],
  )

  // Счётчик показанных сбрасывается при смене фильтров без лишнего кадра.
  const filterKey = filters.level + '|' + filters.catId + '|' + filters.status + '|' + filters.query
  const [pagerState, setPagerState] = useState(() => initialPager(filterKey))
  // Смена ключа заменяет сохранённое состояние начальным для нового фильтра:
  // возврат к прежнему ключу (сброс, очистка поиска) тоже начинает с первой порции,
  // иначе старый счётчик и потолок автоподгрузки «всплывают» при возврате.
  if (pagerState.key !== filterKey) {
    setPagerState(initialPager(filterKey))
  }
  const pager = pagerFor(pagerState, filterKey)
  const total = filtered.length
  const shown = shownCount(pager, total)
  const visible = filtered.slice(0, shown)
  const canMore = canAutoLoad(pager, total)

  // Сторож внизу списка: сам подгружает порцию с запасом 600 px, пока не достигнут потолок.
  // Кнопка «Показать ещё» остаётся запасным путём и для клавиатуры.
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  // Кнопка «Показать ещё»: к ней ведёт ссылка-переход над списком.
  const moreRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!canMore) return
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setPagerState((prev) => autoMore(pagerFor(prev, filterKey), total))
      },
      { rootMargin: AUTO_ROOT_MARGIN },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [filterKey, canMore, total, shown])

  // После смены фильтра прежнее подтверждение экспорта уже не относится к выборке.
  const [exportedCount, setExportedCount] = useState<number | null>(null)
  useEffect(() => {
    setExportedCount(null)
  }, [filterKey])

  const totalWords = course.categories.length * course.lessonSize * course.lessonsPerCategory
  const hasActiveFilters =
    filters.level !== 'all' || filters.catId !== 'all' || filters.status !== 'all' || filters.query !== ''
  const topics = course.categories.filter((c) => filters.level === 'all' || c.level === filters.level)
  const exportDisabled = loading || error || total === 0

  const apply = (patch: Partial<DictFilters>) => navigate(buildDictPath({ ...filters, ...patch }), true)

  const changeQuery = (value: string) => {
    setQueryInput(value)
    apply({ query: value })
  }

  const resetFilters = () => {
    setQueryInput('')
    navigate('/dict', true)
  }

  // Экспортируется вся выборка фильтра, а не только показанные карточки; всё собирается в браузере.
  const handleExport = (kind: ExportKind) => {
    if (total === 0) return
    const topicsByName = new Map(course.categories.map((c) => [c.id, c.name[lang]] as const))
    const meta = { levels, topics: topicsByName }
    const content = kind === 'csv' ? toCsv(filtered, lang, meta) : toAnkiTsv(filtered, lang, meta)
    const name = exportFileName(kind, filters, todayKey())
    const mime = kind === 'csv' ? 'text/csv;charset=utf-8' : 'text/tab-separated-values;charset=utf-8'
    downloadText(content, name, mime)
    setExportedCount(filtered.length)
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('dict.title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('dict.lead', { n: totalWords })}</p>
      </header>

      {/* Одно объявление счётчика на серию изменений: видимые счётчики ниже обновляются мгновенно и не объявляются. */}
      {!loading && !error ? <DictLiveStatus shown={shown} total={total} /> : null}

      <section aria-label={t('dict.filters')} className="clay flex flex-col gap-4 p-4 sm:p-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_15rem_13rem]">
          <div className="flex flex-col gap-2 md:col-span-2 lg:col-span-1">
            <Label htmlFor="dict-search">{t('dict.searchLabel')}</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="dict-search"
                type="search"
                className="h-10 pl-9"
                value={queryInput}
                onChange={(e) => changeQuery(e.target.value)}
                placeholder={t('dict.searchPlaceholder')}
                autoComplete="off"
              />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="dict-level">{t('dict.level')}</Label>
            <Select
              value={filters.level}
              onValueChange={(value) => apply({ level: value as DictFilters['level'], catId: 'all' })}
            >
              <SelectTrigger id="dict-level" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('dict.allLevels')}</SelectItem>
                {LEVEL_IDS.map((id) => (
                  <SelectItem key={id} value={id}>
                    {id.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="dict-topic">{t('dict.topic')}</Label>
            <Select value={filters.catId} onValueChange={(value) => apply({ catId: value })}>
              <SelectTrigger id="dict-topic" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('dict.allTopics')}</SelectItem>
                {topics.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    {course.categories.indexOf(cat) + 1}. {cat.name[lang]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="dict-status">{t('dict.status')}</Label>
            <Select
              value={filters.status}
              onValueChange={(value) => {
                if (isStatusFilter(value)) apply({ status: value })
              }}
            >
              <SelectTrigger id="dict-status" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {t('dict.status.' + status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="num text-caption text-muted-foreground">
            {!loading && !error ? plural(total, 'dict.found') : null}
          </p>
          <Button variant="ghost" size="sm" onClick={resetFilters} disabled={!hasActiveFilters}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('dict.reset')}
          </Button>
        </div>
      </section>

      <section aria-labelledby="dict-export-title" className="clay flex flex-col gap-3 p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="dict-export-title" className="text-heading">
            {t('dict.export')}
          </h2>
          <p className="text-caption text-muted-foreground">{t('dict.exportHint')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={exportDisabled}
            onClick={() => handleExport('csv')}
          >
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            {t('dict.exportCsv')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={exportDisabled}
            onClick={() => handleExport('anki')}
          >
            <FileDown className="size-4" aria-hidden="true" />
            {t('dict.exportAnki')}
          </Button>
        </div>
        <p aria-live="polite" aria-atomic="true" className="min-h-4 text-caption text-muted-foreground">
          {exportedCount !== null ? plural(exportedCount, 'dict.exportDone') : null}
        </p>
      </section>

      {loading ? (
        <div role="status" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <span className="sr-only">{t('common.loading')}</span>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h2 className="text-title">{t('common.error')}</h2>
          <p className="text-muted-foreground">{t('common.errorHint')}</p>
          <Button onClick={retry}>{t('common.retry')}</Button>
        </div>
      ) : total === 0 ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <div>
            <h2 className="text-heading">{t('dict.empty')}</h2>
            <p className="mt-1 text-muted-foreground">{t('dict.emptyHint')}</p>
          </div>
          <Button onClick={resetFilters}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('dict.reset')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Переход к «Показать ещё»: виден при фокусе, в обычном потоке не занимает места и не дублирует кнопку. */}
          {shown < total ? (
            <button
              type="button"
              className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-input focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium"
              onClick={() => moreRef.current?.focus()}
            >
              {t('dict.skipToMore')}
            </button>
          ) : null}
          <ul aria-label={t('dict.listLabel')} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((word) => (
              <WordItem
                key={word.id}
                word={word}
                status={wordStatus(state, word.id, now)}
                wordState={state.words[word.id]}
                lang={lang}
              />
            ))}
          </ul>

          {/* Сторож автоподгрузки: пустой, не мешает вёрстке и не читается скринридером. */}
          <div ref={sentinelRef} aria-hidden="true" className="h-px w-full" />

          <div className="flex flex-wrap items-center gap-4">
            <p className="num text-caption text-muted-foreground">
              {t('dict.shown', { shown, total })}
            </p>
            {shown < total ? (
              <Button
                ref={moreRef}
                variant="outline"
                onClick={() => setPagerState((prev) => manualMore(pagerFor(prev, filterKey), total))}
              >
                {t('dict.more')}
                <ChevronDown className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
