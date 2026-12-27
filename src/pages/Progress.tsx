import {
  ArrowRight,
  BookOpen,
  CircleCheck,
  CircleX,
  Download,
  GraduationCap,
  Layers,
  Snowflake,
  Trash,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { DayChart } from '@/components/DayChart'
import { buildDictPath } from '@/components/dict/filter'
import { GAME_ICONS } from '@/components/Icon'
import { AccuracyList, Bullet, Columns, Donut, type AccuracyItem, type ColumnItem, type DonutSlice } from '@/components/progress/Charts'
import { Heatmap } from '@/components/progress/Heatmap'
import { LessonMatrix, type LessonRow } from '@/components/progress/LessonMatrix'
import {
  activityCalendar,
  activityDays,
  exportFileName,
  goalChoices,
  intervalLabel,
  lessonMatrix,
  lessonsTotal,
  memoryLevels,
  reviewForecast,
  summarizeActivity,
  summarizeCalendar,
  summarizeLessons,
  summarizeWords,
  topicStats,
  weakWords,
  weakestTopics,
  wordsByLevel,
} from '@/components/progress/model'
import { TopicTiles, type TopicTile } from '@/components/progress/TopicTiles'
import { Ring } from '@/components/Ring'
import { StatTile } from '@/components/StatTile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { GAMES, gameRecord } from '@/lib/games'
import { LEVEL_IDS } from '@/lib/levels'
import { IMPORT_LIMIT, TEST_PASS, accuracy, currentStreak, exportState, freezeDaysLeft, nextLesson, todayCount } from '@/lib/store'
import type { Course, Lang, ThemeMode } from '@/lib/types'
import { cn } from '@/lib/utils'

const THEMES: readonly ThemeMode[] = ['auto', 'light', 'dark']
const LANGS: readonly Lang[] = ['ru', 'en']

interface Notice {
  kind: 'ok' | 'error'
  text: string
}

/** Общий вид варианта в группах выбора (радио). */
function optionClass(active: boolean): string {
  return cn(
    'flex cursor-pointer items-center gap-3 rounded-md border px-4 py-3',
    active ? 'border-primary bg-accent text-accent-foreground' : 'bg-card hover:bg-accent/60',
  )
}

/** Дата на языке интерфейса; год показывается только по запросу. */
function formatDate(lang: Lang, date: Date, withYear = true): string {
  const options: Intl.DateTimeFormatOptions = withYear
    ? { day: 'numeric', month: 'short', year: 'numeric' }
    : { day: 'numeric', month: 'short' }
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', options).format(date)
}

/** Дата из ключа дня YYYY-MM-DD в местном часовом поясе. */
function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

interface NextStepProps {
  icon: LucideIcon
  title: string
  text: string
  action?: { to: string; label: string }
}

/** Карточка «Следующий шаг»: короткий совет и одна кнопка. */
function NextStep({ icon: Icon, title, text, action }: NextStepProps) {
  return (
    <article className="clay flex flex-col gap-2 p-4">
      <div className="flex items-center gap-2.5">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
          aria-hidden="true"
        >
          <Icon className="size-4" />
        </span>
        <h3 className="text-heading">{title}</h3>
      </div>
      <p className="text-caption text-muted-foreground">{text}</p>
      {action ? (
        <Button asChild size="sm" className="mt-auto self-start">
          <Link to={action.to}>
            {action.label}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      ) : null}
    </article>
  )
}

/** Страница «Прогресс»: сводка, следующий шаг, активность, слова, уроки, результаты, настройки. */
export function ProgressPage() {
  const course = useCourse()
  const { state, update, setLang, setTheme, reset, importState } = useStore()
  const { lang, t, plural } = useI18n()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const now = Date.now()
  const words = summarizeWords(state, course, now)
  const lessons = summarizeLessons(state, course)
  const lessonsDone = lessonsTotal(lessons)
  const days = activityDays(state, lang, now)
  const activity = summarizeActivity(days, state.goal)
  const forecast = reviewForecast(state, course, lang, now)
  const weakBase = weakWords(state, course)
  const streak = currentStreak(state, now)
  const today = todayCount(state, now)
  const freezeLeft = freezeDaysLeft(state, now)
  const freezeOk = freezeLeft === 0
  const freezeText = freezeOk ? t('stats.freeze.available') : plural(freezeLeft, 'stats.freeze.used')
  const next = nextLesson(state, course)
  const nextCat = next ? course.categories.find((cat) => cat.id === next.catId) : undefined

  const bestLabel = activity.bestKey
    ? t('progress.activity.bestOn', { date: formatDate(lang, dateFromKey(activity.bestKey), false) })
    : t('progress.activity.best')

  // Календарь активности, прочность памяти, темы и уроки: чистые расчёты из модели.
  const calendar = activityCalendar(state, lang, now)
  const calendarSummary = summarizeCalendar(calendar)
  const levels = wordsByLevel(state, course)
  const memory = memoryLevels(state, course)
  const topics = topicStats(state, course, now)
  const forecastTotal = forecast.reduce((sum, day) => sum + day.value, 0)
  const seen = words.learning + words.learned + words.due

  const statusSlices: DonutSlice[] = [
    {
      key: 'new',
      label: t('progress.words.new'),
      value: words.fresh,
      tone: 'stroke-muted-foreground/30 bg-muted-foreground/30',
    },
    { key: 'learning', label: t('progress.words.learning'), value: words.learning, tone: 'stroke-primary/45 bg-primary/45' },
    { key: 'due', label: t('progress.words.due'), value: words.due, tone: 'stroke-warning bg-warning' },
    { key: 'learned', label: t('progress.words.learned'), value: words.learned, tone: 'stroke-success bg-success' },
  ]
  const memoryColumns: ColumnItem[] = memory.map((bucket) => {
    const label = intervalLabel(lang, bucket.interval)
    return {
      key: String(bucket.level),
      n: label.n,
      unit: label.unit,
      value: bucket.count,
      tone: bucket.learned ? 'bg-primary' : 'bg-primary/40',
      title: t('progress.words.memoryTitle', { interval: label.text, words: plural(bucket.count, 'common.words') }),
    }
  })
  const accuracyItems: AccuracyItem[] = weakestTopics(topics).map((item) => {
    const index = course.categories.findIndex((cat) => cat.id === item.catId)
    const name = course.categories[index]?.name[lang] ?? item.catId
    const pct = item.accuracy ?? 0
    return {
      key: item.catId,
      label: `${index + 1}. ${name}`,
      value: pct,
      hint: plural(item.answers, 'common.answers'),
      title: `${name}: ${plural(item.answers, 'common.answers')}`,
      tone: pct >= 80 ? 'bg-success' : pct >= 60 ? 'bg-warning' : 'bg-destructive',
    }
  })
  const tiles: TopicTile[] = topics.map((item, index) => {
    const cat = course.categories[index]
    return {
      catId: item.catId,
      index,
      icon: cat.icon,
      level: cat.level,
      name: cat.name[lang],
      known: item.known,
      total: item.total,
      to: buildDictPath({ level: 'all', catId: item.catId, status: 'all', query: '' }),
      title: t('progress.words.tileTitle', { cat: cat.name[lang], known: item.known, total: item.total }),
    }
  })
  const lessonRows: LessonRow[] = lessonMatrix(state, course).map((row, index) => {
    const cat = course.categories[index]
    return {
      catId: row.catId,
      index,
      name: cat.name[lang],
      level: cat.level,
      cells: row.cells.map((cell) => ({
        key: `${row.catId}-${cell.index + 1}`,
        index: cell.index,
        band: cell.band,
        best: cell.best,
        to: `/lesson/${row.catId}/${cell.index + 1}`,
        title:
          cell.best === null
            ? t('progress.lessons.cellNew', { cat: cat.name[lang], n: cell.index + 1 })
            : cell.done
              ? t('progress.lessons.cellTitle', { cat: cat.name[lang], n: cell.index + 1, pct: cell.best })
              : t('progress.lessons.cellTried', { cat: cat.name[lang], n: cell.index + 1, pct: cell.best }),
      })),
    }
  })

  // Переводы слов с ошибками: подгружаем только темы, в которых такие слова есть.
  const weakCats = Array.from(new Set(weakBase.map((item) => item.catId))).sort()
  const weakKey = weakCats.join(',')
  const { data: weakData } = useAsync((signal) => dataClient.words(weakCats, signal), [weakKey])
  const weakById = new Map((weakData ?? []).map((item) => [item.id, item]))
  // Слабые слова с исходным написанием kk: отдаём weakWords те же категории курса,
  // но со словарём уже загруженных тем. Пока словарь не пришёл, категории без слов — фолбэк по id.
  const weakCourse = useMemo<Course>(() => {
    if (!weakData) return course
    const categories = course.categories.map((cat) => ({
      ...cat,
      words: weakData.filter((word) => word.catId === cat.id),
    }))
    return { ...course, categories }
  }, [course, weakData])
  const weak = weakWords(state, weakCourse)

  /** Скачивает состояние в JSON-файл с датой в имени. */
  function handleExport() {
    const url = URL.createObjectURL(new Blob([exportState(state)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = exportFileName()
    document.body.append(link)
    link.click()
    link.remove()
    // Ссылку освобождаем после того, как браузер начал скачивание.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice({ kind: 'ok', text: t('progress.data.exported') })
  }

  /** Читает выбранный файл и заменяет им прогресс; ошибку показывает текстом. */
  async function importFile(file: File) {
    // Размер проверяем до чтения файла в память.
    if (file.size > IMPORT_LIMIT) {
      setNotice({ kind: 'error', text: t('progress.data.importTooLarge') })
      return
    }
    try {
      const text = await file.text()
      const status = importState(text)
      if (status === 'ok') setNotice({ kind: 'ok', text: t('progress.data.imported') })
      else if (status === 'backup-failed') setNotice({ kind: 'error', text: t('progress.data.backupError') })
      else setNotice({ kind: 'error', text: t('progress.save.failedHint') })
    } catch {
      setNotice({ kind: 'error', text: t('progress.data.importError') })
    }
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Сбрасываем значение, чтобы тот же файл можно было выбрать повторно.
    event.target.value = ''
    if (file) void importFile(file)
  }

  function handleReset() {
    const status = reset()
    setConfirmOpen(false)
    if (status === 'ok') setNotice({ kind: 'ok', text: t('progress.data.resetDone') })
    else if (status === 'backup-failed') setNotice({ kind: 'error', text: t('progress.data.backupError') })
    else setNotice({ kind: 'error', text: t('progress.save.failedHint') })
  }

  const reviewText =
    words.due > 0
      ? t('progress.next.review.due', { words: plural(words.due, 'common.words') })
      : words.fresh > 0
        ? t('progress.next.review.fresh', { words: plural(words.fresh, 'common.words') })
        : t('progress.next.review.all')

  const levelText = state.level
    ? t('progress.next.level.set', {
        id: state.level.toUpperCase(),
        name: t('level.name.' + state.level),
        how: state.tests[state.level]?.passed ? t('progress.next.level.passed') : t('progress.next.level.manual'),
      })
    : t('progress.next.level.none')

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-title">{t('nav.progress')}</h1>
        <p className="mt-1 text-muted-foreground">{t('progress.lead')}</p>
      </header>

      {/* 1. Сводка: кольцо изученных слов и плитки. */}
      <section aria-labelledby="progress-summary-title" className="clay clay-raised grid gap-6 p-6 md:grid-cols-[auto_1fr] md:items-center md:p-8">
        <h2 id="progress-summary-title" className="sr-only">
          {t('progress.summary.title')}
        </h2>
        <div className="flex flex-col items-center gap-2">
          <Ring
            value={words.known}
            max={words.total}
            label={t('progress.summary.learned')}
            valueClassName="text-title"
          />
          <p className="text-caption text-muted-foreground">
            {t('progress.summary.of', { words: plural(words.total, 'common.words') })}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile value={`${accuracy(state)}%`} label={t('progress.accuracy')} />
          {/* Плитка серии: рядом статус заморозки (доступна или когда снова будет). */}
          <div className="clay flex flex-col gap-1 px-2.5 py-3 sm:px-4">
            <span className="num flex items-center gap-2 whitespace-nowrap text-lg sm:text-title">{streak}</span>
            <span className="text-caption text-muted-foreground">{t('stats.streak')}</span>
            <span
              className={cn('flex items-start gap-1.5 text-caption', freezeOk ? 'text-foreground' : 'text-muted-foreground')}
              title={freezeText}
            >
              <Snowflake
                className={cn('mt-0.5 size-3.5 shrink-0', freezeOk ? 'text-primary' : 'text-muted-foreground')}
                aria-hidden="true"
              />
              <span>{freezeText}</span>
            </span>
          </div>
          <StatTile value={state.xp} label={t('stats.xp')} />
          <StatTile value={`${today} / ${state.goal}`} label={t('stats.goal')} />
        </div>
      </section>

      {/* 2. Следующий шаг: повторение слов, следующий урок и уровень. */}
      <section aria-labelledby="progress-next-title">
        <h2 id="progress-next-title" className="text-title">
          {t('progress.next.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.next.lead')}</p>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <NextStep
            icon={Layers}
            title={t('progress.next.review.title')}
            text={reviewText}
            action={{
              to: '/practice/cards/all',
              label: words.due > 0 ? t('progress.next.review.go') : t('progress.next.review.learn'),
            }}
          />
          <NextStep
            icon={BookOpen}
            title={t('progress.next.lesson.title')}
            text={
              next && nextCat
                ? t('progress.next.lesson.text', { cat: nextCat.name[lang], n: next.lessonIndex + 1 })
                : t('progress.next.lesson.done')
            }
            action={
              next ? { to: `/lesson/${next.catId}/${next.lessonIndex + 1}`, label: t('progress.next.lesson.go') } : undefined
            }
          />
          <NextStep
            icon={GraduationCap}
            title={t('progress.next.level.title')}
            text={levelText}
            action={{ to: '/levels', label: t('progress.next.level.go') }}
          />
        </div>
      </section>

      {/* 3. Активность: календарь за 12 недель и подробные столбцы за последние 14 дней. */}
      <section aria-labelledby="progress-activity-title">
        <h2 id="progress-activity-title" className="text-title">
          {t('progress.activity.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.activity.lead')}</p>
        <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
          <div className="clay flex flex-col p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.activity.calendar')}</h3>
            <p className="mt-1 text-caption text-muted-foreground">{t('progress.activity.calendarLead')}</p>
            <Heatmap weeks={calendar} label={t('progress.activity.calendarLabel')} className="mt-4 mb-4" />
            <dl className="mt-auto grid grid-cols-3 gap-3 border-t pt-4">
              <div className="flex flex-col justify-between gap-1">
                <dt className="text-caption text-muted-foreground">{t('progress.activity.activeDays')}</dt>
                <dd className="num text-heading">
                  {calendarSummary.activeDays} / {calendarSummary.days}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1">
                <dt className="text-caption text-muted-foreground">{t('progress.activity.goalDays')}</dt>
                <dd className="num text-heading">{calendarSummary.goalDays}</dd>
              </div>
              <div className="flex flex-col justify-between gap-1">
                <dt className="text-caption text-muted-foreground">{t('progress.activity.bestStreak')}</dt>
                <dd className="num text-heading">{plural(calendarSummary.bestStreak, 'stats.days')}</dd>
              </div>
            </dl>
          </div>
          <div className="clay flex flex-col p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.activity.recent')}</h3>
            <p className="mt-1 flex items-center gap-2 text-caption text-muted-foreground">
              <span className="w-6 border-t border-dashed border-primary/70" aria-hidden="true" />
              {t('progress.activity.goalLine', { answers: plural(state.goal, 'common.answers') })}
            </p>
            <DayChart days={days} label={t('progress.activity.chart')} goal={state.goal} tall className="mt-4 mb-4" />
            <div className="mt-auto grid grid-cols-2 gap-3 border-t pt-4">
              <StatTile value={activity.total} label={t('progress.activity.total')} />
              <StatTile value={`${activity.goalDays} / ${days.length}`} label={t('progress.activity.goalDays')} />
              <StatTile value={activity.best} label={bestLabel} />
              <StatTile value={activity.average} label={t('progress.activity.average')} />
            </div>
          </div>
        </div>
      </section>

      {/* 4. Слова: статусы, прочность памяти, прогноз повторений, точность, темы и слова с ошибками. */}
      <section aria-labelledby="progress-words-title">
        <h2 id="progress-words-title" className="text-title">
          {t('progress.words.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.words.lead')}</p>

        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className="clay p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.words.statuses')}</h3>
            <p className="mt-1 text-caption text-muted-foreground">{t('progress.words.statusesLead')}</p>
            <Donut
              slices={statusSlices}
              centerValue={String(seen)}
              centerLabel={t('progress.words.seen')}
              className="mt-5"
            />
          </div>
          <div className="clay p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.words.memory')}</h3>
            <p className="mt-1 text-caption text-muted-foreground">{t('progress.words.memoryLead')}</p>
            <Columns items={memoryColumns} label={t('progress.words.memoryLabel')} className="mt-4" />
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <i className="size-3 rounded-sm bg-primary/40" />
                {t('progress.words.memoryLearning')}
              </span>
              <span className="flex items-center gap-1.5">
                <i className="size-3 rounded-sm bg-primary" />
                {t('progress.words.memoryLearned')}
              </span>
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className="clay flex flex-col p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.words.forecast')}</h3>
            <p className="mt-1 text-caption text-muted-foreground">{t('progress.words.forecastLead')}</p>
            <DayChart days={forecast} label={t('progress.words.forecastLabel')} tall className="mt-4 mb-4" />
            <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-caption text-muted-foreground">
              <span>{t('progress.words.forecastToday', { words: plural(forecast[0]?.value ?? 0, 'common.words') })}</span>
              <span>{t('progress.words.forecastWeek', { words: plural(forecastTotal, 'common.words') })}</span>
            </p>
          </div>
          <div className="clay p-4 sm:p-6">
            <h3 className="text-heading">{t('progress.words.accuracyByTopic')}</h3>
            <p className="mt-1 text-caption text-muted-foreground">{t('progress.words.accuracyLead')}</p>
            {accuracyItems.length === 0 ? (
              <p className="mt-4 text-caption text-muted-foreground">{t('progress.words.accuracyEmpty')}</p>
            ) : (
              <AccuracyList items={accuracyItems} label={t('progress.words.accuracyLabel')} className="mt-4" />
            )}
          </div>
        </div>

        <div className="clay mt-4 p-4 sm:p-6">
          <h3 className="text-heading">{t('progress.words.byTopic')}</h3>
          <p className="mt-1 max-w-prose text-caption text-muted-foreground">{t('progress.words.byTopicLead')}</p>
          <h4 className="mt-4 text-caption font-semibold text-muted-foreground">{t('progress.words.byLevel')}</h4>
          <ul
            className="mt-2 grid gap-2"
            style={{ gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` }}
            aria-label={t('progress.words.byLevelLabel')}
          >
            {levels.map((item) => (
              <li key={item.level} className="flex flex-col items-center gap-1">
                <Ring
                  value={item.known}
                  max={item.total}
                  size={56}
                  stroke={6}
                  label={t('progress.words.tileTitle', {
                    cat: `${item.level.toUpperCase()} · ${t('level.name.' + item.level)}`,
                    known: item.known,
                    total: item.total,
                  })}
                  valueClassName="text-caption font-semibold"
                />
                <span className="num text-caption font-medium">{item.level.toUpperCase()}</span>
                <span className="num whitespace-nowrap text-[0.6875rem] text-muted-foreground">
                  {t('progress.words.levelOf', { total: item.total })}
                </span>
              </li>
            ))}
          </ul>
          <TopicTiles items={tiles} label={t('progress.words.byTopic')} className="mt-4" />
        </div>

        <div className="clay mt-4 p-4 sm:p-6">
          <h3 className="text-heading">{t('progress.words.weak')}</h3>
          <p className="mt-1 max-w-prose text-caption text-muted-foreground">{t('progress.words.weakLead')}</p>
          {weak.length === 0 ? (
            <p className="mt-4 text-caption text-muted-foreground">{t('progress.words.weakEmpty')}</p>
          ) : (
            <>
              <Button asChild size="sm" className="mt-4 self-start">
                <Link to="/practice/weak/all">
                  {t('practice.weak.start')}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              <ul className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
              {weak.map((item) => {
                const entry = weakById.get(item.id)
                const cat = course.categories.find((c) => c.id === item.catId)
                return (
                  <li key={item.id}>
                    <Link
                      to={buildDictPath({ level: 'all', catId: item.catId, status: 'all', query: item.kk })}
                      className="flex items-center gap-3 rounded-md border px-3 py-2.5 hover:bg-accent/60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="kk block truncate">{item.kk}</span>
                        <span className="block truncate text-caption text-muted-foreground">
                          {entry ? entry[lang].w : ''}
                          {cat ? ` · ${cat.name[lang]}` : ''}
                        </span>
                      </span>
                      <span className="num shrink-0 text-right text-caption">
                        <span className="block font-medium text-foreground">{item.pct}%</span>
                        <span className="block text-muted-foreground">
                          {t('progress.words.weakWrong', { n: item.wrong })}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            </>
          )}
        </div>
      </section>

      {/* 5. Уроки: общий счётчик и карта результатов по темам. */}
      <section aria-labelledby="progress-lessons-title">
        <h2 id="progress-lessons-title" className="text-title">
          {t('progress.lessons.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.lessons.lead')}</p>
        <div className="clay mt-4 p-4 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <p className="num shrink-0 font-medium">
              {t('progress.lessons.overall', { done: lessonsDone.done, total: lessonsDone.total })}
            </p>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted sm:flex-1" aria-hidden="true">
              <i
                className="block h-full origin-left rounded-full bg-primary"
                style={{
                  transform: `scaleX(${lessonsDone.total > 0 ? lessonsDone.done / lessonsDone.total : 0})`,
                }}
              />
            </div>
          </div>
          <h3 className="mt-6 text-heading">{t('progress.lessons.matrix')}</h3>
          <p className="mt-1 max-w-prose text-caption text-muted-foreground">{t('progress.lessons.matrixLead')}</p>
          <LessonMatrix rows={lessonRows} label={t('progress.lessons.matrixLabel')} className="mt-4" />
        </div>
      </section>

      {/* 6. Результаты: тесты уровня и рекорды игр. */}
      <section aria-labelledby="progress-results-title">
        <h2 id="progress-results-title" className="text-title">
          {t('progress.results.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.results.lead')}</p>

        <h3 className="mt-4 text-heading">{t('progress.results.tests')}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-0 border-l-2 border-dashed border-foreground/70" aria-hidden="true" />
            {t('progress.results.threshold', { pct: TEST_PASS })}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-0.5 rounded-full bg-foreground" aria-hidden="true" />
            {t('progress.results.lastMark')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-6 rounded-full bg-success" aria-hidden="true" />
            {t('progress.results.bestMark')}
          </span>
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          {LEVEL_IDS.map((id) => {
            const test = state.tests[id]
            return (
              <li
                key={id}
                className="clay grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
              >
                <span
                  className="num grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground"
                  aria-hidden="true"
                >
                  {id.toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">{t('level.name.' + id)}</span>
                    {test ? (
                      <Badge variant={test.passed ? 'default' : 'secondary'}>
                        {test.passed ? t('levels.testPassed') : t('levels.testNotPassed')}
                      </Badge>
                    ) : null}
                  </div>
                  {test ? (
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                      <span className="num">
                        {t('levels.testBest')}: {test.best}%
                      </span>
                      <span className="num">{t('progress.results.testLast', { pct: test.last })}</span>
                      <span className="num">{t('levels.testAttempts', { n: test.attempts })}</span>
                      <span className="num">
                        {t('progress.results.testDate', { date: formatDate(lang, new Date(test.at)) })}
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 text-caption text-muted-foreground">{t('levels.testNever')}</p>
                  )}
                </div>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="col-start-2 justify-self-start sm:col-start-3 sm:row-span-2 sm:justify-self-end"
                >
                  <Link to={`/test/${id}`}>{test ? t('progress.results.retake') : t('levels.startTest')}</Link>
                </Button>
                {test ? (
                  <Bullet
                    best={test.best}
                    last={test.last}
                    threshold={TEST_PASS}
                    passed={test.passed}
                    label={t('progress.results.bulletLabel', { id: id.toUpperCase(), best: test.best, last: test.last })}
                    className="col-span-2 sm:col-span-1 sm:col-start-2"
                  />
                ) : null}
              </li>
            )
          })}
        </ul>

        <h3 className="mt-6 text-heading">{t('progress.results.games')}</h3>
        <ul className="mt-3 flex flex-col gap-2">
          {GAMES.map((game) => {
            const Icon = GAME_ICONS[game.id]
            const record = state.games[game.id]
            const best = gameRecord(game, record)
            return (
              <li key={game.id} className="clay flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground" aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                <span className="font-medium">{t('games.name.' + game.id)}</span>
                {record && record.plays > 0 ? (
                  <dl className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
                    <div>
                      <dt className="num">{t('games.plays', { n: record.plays })}</dt>
                    </div>
                    <div className="flex gap-x-2">
                      <dt>{t('games.best')}</dt>
                      <dd className="num text-foreground">
                        {best === null ? '—' : best + ' ' + plural(best, game.endlessUnit)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <span className="text-caption text-muted-foreground">{t('progress.results.gameNone')}</span>
                )}
                <Button asChild variant="outline" size="sm" className="sm:ml-auto">
                  <Link to={`/games/${game.id}`}>{t('games.play')}</Link>
                </Button>
              </li>
            )
          })}
        </ul>
      </section>

      {/* 7. Настройки: тема, язык, цель дня и скрытие знаков препинания. */}
      <section aria-labelledby="progress-settings-title">
        <h2 id="progress-settings-title" className="text-title">
          {t('progress.settings.title')}
        </h2>
        <div className="clay mt-4 flex flex-col gap-6 p-4 sm:p-6">
          <div className="flex flex-col gap-3">
            <h3 id="progress-theme-label" className="text-heading">
              {t('progress.settings.theme')}
            </h3>
            <RadioGroup
              aria-labelledby="progress-theme-label"
              value={state.theme}
              onValueChange={(value) => setTheme(value as ThemeMode)}
              className="grid gap-2 sm:grid-cols-3"
            >
              {THEMES.map((mode) => (
                <Label key={mode} htmlFor={`progress-theme-${mode}`} className={optionClass(state.theme === mode)}>
                  <RadioGroupItem id={`progress-theme-${mode}`} value={mode} />
                  <span className="font-medium">{t(`theme.${mode}`)}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex flex-col gap-3">
            <h3 id="progress-lang-label" className="text-heading">
              {t('lang.label')}
            </h3>
            <RadioGroup
              aria-labelledby="progress-lang-label"
              value={lang}
              onValueChange={(value) => setLang(value as Lang)}
              className="grid gap-2 sm:grid-cols-2"
            >
              {LANGS.map((code) => (
                <Label key={code} htmlFor={`progress-lang-${code}`} className={optionClass(lang === code)}>
                  <RadioGroupItem id={`progress-lang-${code}`} value={code} />
                  <span className="font-medium">{t(`progress.lang.${code}`)}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <h3 id="progress-goal-label" className="text-heading">
                {t('progress.settings.goal')}
              </h3>
              <p className="mt-1 text-caption text-muted-foreground">{t('progress.settings.goalHint')}</p>
            </div>
            <RadioGroup
              aria-labelledby="progress-goal-label"
              value={String(state.goal)}
              onValueChange={(value) => update((s) => ({ ...s, goal: Number(value) || s.goal }))}
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {goalChoices(state.goal).map((n) => (
                <Label key={n} htmlFor={`progress-goal-${n}`} className={optionClass(state.goal === n)}>
                  <RadioGroupItem id={`progress-goal-${n}`} value={String(n)} />
                  <span className="num font-medium">{plural(n, 'common.answers')}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex items-start justify-between gap-4 border-t pt-6">
            <div className="min-w-0">
              <Label htmlFor="progress-punct" className="text-body leading-snug">
                {t('progress.settings.punct')}
              </Label>
              <p id="progress-punct-hint" className="mt-1 text-caption text-muted-foreground">
                {t('progress.settings.punctHint')}
              </p>
            </div>
            <Switch
              id="progress-punct"
              checked={state.hidePunct}
              aria-describedby="progress-punct-hint"
              onCheckedChange={(checked) => update((s) => ({ ...s, hidePunct: checked }))}
            />
          </div>
        </div>
      </section>

      {/* 8. Сохранение прогресса: скачать, загрузить, сбросить через подтверждение. */}
      <section aria-labelledby="progress-data-title">
        <h2 id="progress-data-title" className="text-title">
          {t('progress.data.title')}
        </h2>
        <p className="mt-1 max-w-prose text-muted-foreground">{t('progress.data.lead')}</p>
        <div className="clay mt-4 flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={handleExport}>
              <Download className="size-4" aria-hidden="true" />
              {t('progress.data.export')}
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" aria-hidden="true" />
              {t('progress.data.import')}
            </Button>
            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <DialogTrigger asChild>
                <Button variant="destructive">
                  <Trash className="size-4" aria-hidden="true" />
                  {t('progress.data.reset')}
                </Button>
              </DialogTrigger>
              <DialogContent closeLabel={t('common.close')}>
                <DialogHeader>
                  <DialogTitle>{t('progress.reset.title')}</DialogTitle>
                  <DialogDescription>{t('progress.reset.description')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">{t('progress.reset.cancel')}</Button>
                  </DialogClose>
                  <Button variant="destructive" onClick={handleReset}>
                    {t('progress.data.reset')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              onChange={handleFile}
            />
          </div>
          <div aria-live="polite" role="status">
            {notice ? (
              <p
                className={cn(
                  'rise flex items-start gap-2 rounded-md border px-4 py-3 text-caption',
                  notice.kind === 'error'
                    ? 'border-destructive/40 bg-danger-soft'
                    : 'border-success/40 bg-success-soft',
                )}
              >
                {notice.kind === 'error' ? (
                  <CircleX className="mt-1 size-4 shrink-0 text-destructive" aria-hidden="true" />
                ) : (
                  <CircleCheck className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" />
                )}
                <span>{notice.text}</span>
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  )
}
