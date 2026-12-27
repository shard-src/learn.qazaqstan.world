import { ChevronDown, RotateCcw, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { WordItem } from '@/components/dict/WordItem'
import {
  buildDictPath,
  filterWords,
  isStatusFilter,
  parseDictRoute,
  STATUS_FILTERS,
  type DictFilters,
} from '@/components/dict/filter'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { LEVEL_IDS } from '@/lib/levels'
import { wordStatus } from '@/lib/store'

/** Сколько слов показываем за раз: все 2000 слов рисовать сразу нельзя. */
const PAGE = 60

/** Страница «Словарь»: поиск, фильтры по теме и статусу, порционная выдача слов. */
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
  const [pager, setPager] = useState({ key: filterKey, shown: PAGE })
  const shownCount = pager.key === filterKey ? pager.shown : PAGE
  const total = filtered.length
  const shown = Math.min(total, shownCount)
  const visible = filtered.slice(0, shown)

  const totalWords = course.categories.length * course.lessonSize * course.lessonsPerCategory
  const hasActiveFilters =
    filters.level !== 'all' || filters.catId !== 'all' || filters.status !== 'all' || filters.query !== ''
  const topics = course.categories.filter((c) => filters.level === 'all' || c.level === filters.level)

  const apply = (patch: Partial<DictFilters>) => navigate(buildDictPath({ ...filters, ...patch }), true)

  const changeQuery = (value: string) => {
    setQueryInput(value)
    apply({ query: value })
  }

  const resetFilters = () => {
    setQueryInput('')
    navigate('/dict', true)
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('dict.title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('dict.lead', { n: totalWords })}</p>
      </header>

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
          <p aria-live="polite" className="num text-caption text-muted-foreground">
            {!loading && !error ? plural(total, 'dict.found') : null}
          </p>
          <Button variant="ghost" size="sm" onClick={resetFilters} disabled={!hasActiveFilters}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('dict.reset')}
          </Button>
        </div>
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

          <div className="flex flex-wrap items-center gap-4">
            <p className="num text-caption text-muted-foreground">{t('dict.shown', { shown, total })}</p>
            {shown < total ? (
              <Button
                variant="outline"
                onClick={() => setPager({ key: filterKey, shown: shownCount + PAGE })}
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
