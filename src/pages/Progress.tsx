import { ArrowRight, Check, CircleCheck, CircleX, Download, Trash, Upload } from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { Bars, DayChart } from '@/components/Bars'
import { NamedIcon } from '@/components/Icon'
import {
  activityDays,
  exportFileName,
  goalChoices,
  summarizeLessons,
  summarizeWords,
} from '@/components/progress/model'
import { Ring } from '@/components/Ring'
import { StatTile } from '@/components/StatTile'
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
import { accuracy, currentStreak, exportState, todayCount } from '@/lib/store'
import type { Lang, ThemeMode } from '@/lib/types'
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

/** Страница «Прогресс»: сводка, активность, слова, уроки, настройки и сохранение. */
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
  const days = activityDays(state, lang, now)
  const bars = course.categories.map((cat, index) => ({
    key: cat.id,
    label: `${index + 1}. ${cat.name[lang]}`,
    value: words.knownByCat[cat.id] ?? 0,
    max: words.perCategory,
  }))
  const streak = currentStreak(state, now)
  const today = todayCount(state, now)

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
    try {
      const text = await file.text()
      importState(text)
      setNotice({ kind: 'ok', text: t('progress.data.imported') })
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
    reset()
    setConfirmOpen(false)
    setNotice({ kind: 'ok', text: t('progress.data.resetDone') })
  }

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
          <StatTile value={streak} label={t('stats.streak')} />
          <StatTile value={state.xp} label={t('stats.xp')} />
          <StatTile value={`${today} / ${state.goal}`} label={t('stats.goal')} />
        </div>
      </section>

      {/* 2. Активность по дням за две недели. */}
      <section aria-labelledby="progress-activity-title">
        <h2 id="progress-activity-title" className="text-title">
          {t('progress.activity.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.activity.lead')}</p>
        <div className="clay mt-4 p-4 sm:p-6">
          <DayChart days={days} label={t('progress.activity.chart')} />
        </div>
      </section>

      {/* 3. Слова: статусы и выученное по темам. */}
      <section aria-labelledby="progress-words-title">
        <h2 id="progress-words-title" className="text-title">
          {t('progress.words.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.words.lead')}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile value={words.fresh} label={t('progress.words.new')} />
          <StatTile value={words.learning} label={t('progress.words.learning')} />
          <StatTile value={words.learned} label={t('progress.words.learned')} />
          <StatTile value={words.due} label={t('progress.words.due')} />
        </div>
        <div className="clay mt-4 p-4 sm:p-6">
          <h3 className="text-heading">{t('progress.words.byTopic')}</h3>
          <Bars items={bars} label={t('progress.words.barsLabel')} className="mt-4" />
        </div>
      </section>

      {/* 4. Уроки по темам: пройдено, лучший результат и следующий урок. */}
      <section aria-labelledby="progress-lessons-title">
        <h2 id="progress-lessons-title" className="text-title">
          {t('progress.lessons.title')}
        </h2>
        <p className="mt-1 text-muted-foreground">{t('progress.lessons.lead')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {lessons.map((item, index) => {
            const cat = course.categories[index]
            return (
              <article key={item.catId} className="clay flex flex-col gap-3 p-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground" aria-hidden="true">
                    <NamedIcon name={cat.icon} className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-heading">
                      {index + 1}. {cat.name[lang]}
                    </h3>
                    <p className="kk text-caption text-muted-foreground">{cat.kk}</p>
                  </div>
                </div>

                <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <i
                    className="block h-full origin-left rounded-full bg-primary"
                    style={{ transform: `scaleX(${item.total > 0 ? item.done / item.total : 0})` }}
                  />
                </div>

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="num text-caption font-medium">
                      {plural(item.done, 'progress.lessons.done', { total: item.total })}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {item.best === null
                        ? t('progress.lessons.noBest')
                        : t('progress.lessons.best', { pct: item.best })}
                    </span>
                  </div>
                  {item.next !== null ? (
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to={`/lesson/${item.catId}/${item.next + 1}`}
                        aria-label={t('progress.lessons.openAria', { cat: cat.name[lang], n: item.next + 1 })}
                      >
                        {t('progress.lessons.open', { n: item.next + 1 })}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  ) : (
                    <span className="flex items-center gap-2 text-caption text-muted-foreground">
                      <Check className="size-4 text-success" aria-hidden="true" />
                      {t('progress.lessons.allDone')}
                    </span>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>

      {/* 5. Настройки: тема, язык, цель дня и скрытие знаков препинания. */}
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

      {/* 6. Сохранение прогресса: скачать, загрузить, сбросить через подтверждение. */}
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
