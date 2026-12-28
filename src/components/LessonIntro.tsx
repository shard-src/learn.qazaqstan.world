import { Clock, Flame } from 'lucide-react'
import { useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { grammarRefsOf } from '@/components/grammar/list'
import { Markdown } from '@/components/Markdown'
import { Ring } from '@/components/Ring'
import { SpeakButton } from '@/components/SpeakButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { preloadDialog } from '@/components/ui/lazy-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { draftPosition } from '@/lib/draft'
import { readSkipIntro, saveSkipIntro } from '@/lib/prefs'
import { currentStreak, todayCount } from '@/lib/store'
import { estimateMinutes, planOf, type Task } from '@/lib/tasks'
import type { Category, GrammarRef, Word } from '@/lib/types'

/** Сколько слов показываем до раскрытия полного списка. */
const PREVIEW = 6

interface LessonIntroProps {
  category: Category
  /** Номер урока в теме. */
  number: number
  /** Слова урока. */
  words: readonly Word[]
  /** Задания урока: по ним строится план. */
  tasks: readonly Task[]
  /** Сохранённый черновик этого урока: номер задания и всего заданий. */
  draft?: { index: number; total: number } | null
  /** Начать урок или начать заново без черновика. */
  onStart: () => void
  /** Продолжить с сохранённого черновика. */
  onResume?: () => void
  onExit: () => void
  /** onStart попросит подтверждение (есть ответы): намерение на кнопке греет чанк диалога. */
  startConfirms?: boolean
  /** onExit попросит подтверждение: намерение на кнопке греет чанк диалога. */
  exitConfirms?: boolean
}

/** Вступление к уроку: план по этапам, слова с примерами и теория по теме. */
export function LessonIntro({
  category,
  number,
  words,
  tasks,
  draft = null,
  onStart,
  onResume,
  onExit,
  startConfirms = false,
  exitConfirms = false,
}: LessonIntroProps) {
  const { lang, t, plural } = useI18n()
  const course = useCourse()
  const { state } = useStore()
  const today = todayCount(state)
  const goal = state.goal
  const streak = currentStreak(state)
  const over = today > goal
  const [all, setAll] = useState(false)
  const [skip, setSkip] = useState(() => readSkipIntro())
  const sections = grammarRefsOf(course.grammar, category)
  const plan = planOf(tasks)
  const shown = all ? words : words.slice(0, PREVIEW)
  // Оценка по числу заданий урока: ожидание по времени совпадает с реальностью.
  const minutes = estimateMinutes(tasks.length)

  return (
    <section className="clay flex flex-col gap-6 p-5 sm:p-8">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t('lesson.intro.level', { level: category.level.toUpperCase() })}</Badge>
          <span className="kk text-caption text-muted-foreground" lang="kk">
            {category.kk}
          </span>
          {minutes > 0 ? (
            <span className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-caption text-muted-foreground">
              <Clock className="size-4" aria-hidden="true" />
              <span className="num">{t('lesson.intro.time', { n: minutes })}</span>
            </span>
          ) : null}
        </div>
        <h1 className="text-title">{t('lesson.intro.title', { n: number, topic: category.name[lang] })}</h1>
        <p className="max-w-[70ch] text-muted-foreground">{t('lesson.intro.lead')}</p>
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <span
            className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1"
            title={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goal', { today, goal })}
          >
            <Ring
              value={Math.min(today, goal)}
              max={goal}
              size={20}
              stroke={4}
              label={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goalLabel')}
              showValue={false}
            />
            <span className="num">
              {over ? t('lesson.daily.progressOver', { today }) : t('lesson.daily.progress', { today, goal })}
            </span>
          </span>
          <span
            className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1"
            title={t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}
          >
            <Flame className="size-4 text-gold" aria-hidden="true" />
            <span className="num">{t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}</span>
          </span>
        </div>
      </header>

      <div>
        <h2 className="text-heading">{t('lesson.intro.plan')}</h2>
        <ol className="mt-3 flex flex-col gap-2">
          {plan.map((item, i) => (
            <li key={item.stage} className="flex items-start gap-3 rounded-md border bg-card p-3">
              <span
                className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption"
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="font-medium">
                  {t('lesson.stageName.' + item.stage)}{' '}
                  <span className="num text-caption font-normal text-muted-foreground">
                    · {t('lesson.intro.tasks', { n: item.count })}
                  </span>
                </p>
                <p className="text-caption text-muted-foreground">{t('lesson.stageDesc.' + item.stage)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div>
        <h2 className="text-heading">
          {t('lesson.intro.words')}{' '}
          <span className="num text-caption font-normal text-muted-foreground">
            · {words.length} {plural(words.length, 'lesson.word')}
          </span>
        </h2>
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((word) => (
            <li key={word.id} className="flex items-start gap-2 rounded-md border bg-card p-3">
              <div className="min-w-0 flex-1">
                <p className="break-words">
                  <span className="kk font-medium" lang="kk">
                    {word.kk}
                  </span>{' '}
                  — {word[lang].w}
                </p>
                <p className="mt-0.5 text-caption text-muted-foreground">
                  <span className="kk" lang="kk">
                    {word.ex}
                  </span>{' '}
                  — {word[lang].ex}
                </p>
              </div>
              <SpeakButton text={word.kk} wordId={word.id} kind="w" className="min-h-11 min-w-11" />
            </li>
          ))}
        </ul>
        {words.length > PREVIEW ? (
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((v) => !v)}>
            {all ? t('lesson.intro.showLess') : t('lesson.intro.showAll', { n: words.length })}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-5">
        {sections.length > 0 ? (
          sections.map((section) => <LessonTheory key={section.id} section={section} />)
        ) : (
          <div>
            <h2 className="text-heading">{t('lesson.intro.theory')}</h2>
            {/* Пустое состояние теории: объясняем причину и даём действие — открыть грамматику. */}
            <p className="mt-2 text-muted-foreground">{t('lesson.intro.theoryEmpty')}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/grammar')}>
              {t('lesson.grammar')}
            </Button>
          </div>
        )}
      </div>

      {draft && onResume ? (
        <div className="flex flex-col gap-1 rounded-md border bg-card p-4">
          <p className="font-medium">{t('lesson.draft.title')}</p>
          <p className="text-caption text-muted-foreground">
            {t('lesson.draft.text')} ·{' '}
            {t('lesson.draft.progress', { i: draftPosition(draft.index, draft.total), n: draft.total })}
          </p>
        </div>
      ) : null}

      {/* Выбор запоминается: следующие уроки откроются сразу с задания. */}
      <label className="flex min-h-11 cursor-pointer items-center gap-2 self-start text-caption text-muted-foreground">
        <input
          type="checkbox"
          className="size-4 shrink-0 accent-primary"
          checked={skip}
          onChange={(e) => {
            setSkip(e.target.checked)
            saveSkipIntro(e.target.checked)
          }}
        />
        <span>{t('lesson.intro.skip')}</span>
      </label>

      {/* Основное действие закреплено внизу экрана: до него не нужно прокручивать план, слова и теорию. */}
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-wrap items-center gap-3 rounded-b-xl border-t bg-background/95 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-8 sm:-mb-8 sm:px-8">
        {draft && onResume ? (
          <>
            <Button size="lg" onClick={onResume}>
              {t('lesson.draft.continue')}
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={onStart}
              onPointerEnter={startConfirms ? preloadDialog : undefined}
              onFocus={startConfirms ? preloadDialog : undefined}
              onTouchStart={startConfirms ? preloadDialog : undefined}
            >
              {t('lesson.draft.restart')}
            </Button>
            <Button
              variant="ghost"
              onClick={onExit}
              onPointerEnter={exitConfirms ? preloadDialog : undefined}
              onFocus={exitConfirms ? preloadDialog : undefined}
              onTouchStart={exitConfirms ? preloadDialog : undefined}
            >
              {t('lesson.summary.toCourse')}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="lg"
              onClick={onStart}
              onPointerEnter={startConfirms ? preloadDialog : undefined}
              onFocus={startConfirms ? preloadDialog : undefined}
              onTouchStart={startConfirms ? preloadDialog : undefined}
            >
              {t('lesson.intro.start')}
            </Button>
            <Button
              variant="ghost"
              onClick={onExit}
              onPointerEnter={exitConfirms ? preloadDialog : undefined}
              onFocus={exitConfirms ? preloadDialog : undefined}
              onTouchStart={exitConfirms ? preloadDialog : undefined}
            >
              {t('lesson.summary.toCourse')}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}

/** Теория одного раздела грамматики темы: заголовок и текст по кнопке. */
function LessonTheory({ section }: { section: GrammarRef }) {
  const { lang, t } = useI18n()
  const [open, setOpen] = useState(false)
  // Текст грузим при первом раскрытии: закрытая теория не тратит запрос.
  const [asked, setAsked] = useState(false)
  const { data, loading, error, retry } = useAsync(
    (signal) => (asked ? dataClient.grammar(section.id, lang, signal) : Promise.resolve(null)),
    [section.id, lang, asked],
  )
  const label = section.title[lang]
  const toggle = open ? t('lesson.intro.theoryHide') : t('lesson.intro.theoryShow')
  const busy = asked && loading

  return (
    <div>
      <h2 className="text-heading">
        {t('lesson.intro.theory')}{' '}
        <span className="text-caption font-normal text-muted-foreground">· {label}</span>
      </h2>
      {error ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-caption text-muted-foreground">{t('lesson.intro.theoryError')}</p>
          <Button variant="outline" size="sm" onClick={retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : open ? (
        busy || data === null ? (
          <div role="status" className="mt-3">
            <span className="sr-only">{t('common.loading')}</span>
            <Skeleton className="h-24 w-full" aria-hidden="true" />
          </div>
        ) : (
          <div className="mt-3 rounded-md border bg-card p-4">
            <Markdown text={data} />
          </div>
        )
      ) : null}
      {error ? null : (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          aria-expanded={open}
          aria-label={`${toggle} · ${label}`}
          disabled={busy}
          onClick={() => {
            if (!open) setAsked(true)
            setOpen((v) => !v)
          }}
        >
          {toggle}
        </Button>
      )}
    </div>
  )
}
