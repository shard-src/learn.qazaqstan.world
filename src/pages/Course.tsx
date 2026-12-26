import { ArrowRight, Check } from 'lucide-react'
import { useMemo } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link, navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { NamedIcon } from '@/components/Icon'
import { Ring } from '@/components/Ring'
import { StatTile } from '@/components/StatTile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LEVEL_IDS } from '@/lib/levels'
import { accuracy, currentStreak, isLearned, lessonId, nextLesson, todayCount } from '@/lib/store'
import type { Category } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Страница «Курс»: общий прогресс, следующий урок, темы с уроками. */
export function CoursePage() {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t, plural } = useI18n()

  const perCategory = course.lessonSize * course.lessonsPerCategory
  const totalWords = course.categories.length * perCategory

  // Изученные слова считаем по префиксу id «тема:слово» — файлы слов для этого не нужны.
  const learnedByCat = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const id in state.words) {
      if (!isLearned(state, id)) continue
      const catId = id.slice(0, id.indexOf(':'))
      counts[catId] = (counts[catId] ?? 0) + 1
    }
    return counts
  }, [state])

  const learned = Object.values(learnedByCat).reduce((sum, n) => sum + n, 0)
  const next = nextLesson(state, course)
  const nextCat = next ? course.categories.find((c) => c.id === next.catId) : undefined
  const started = state.xp > 0 || Object.keys(state.words).length > 0
  const streak = currentStreak(state)

  return (
    <div className="flex flex-col gap-8">
      <section className="clay clay-raised grid gap-6 p-6 md:grid-cols-[auto_1fr] md:items-center md:p-8">
        <div className="flex flex-col items-center gap-2">
          <Ring value={learned} max={totalWords} label={t('course.learned')} valueClassName="text-title" />
          <p className="text-caption text-muted-foreground">{t('course.learnedOf', { n: totalWords })}</p>
        </div>

        <div className="flex flex-col gap-4">
          <div>
            <h1 className="text-display">{t('app.name')}</h1>
            <p className="mt-1 text-muted-foreground">
              {t('course.lead', {
                cats: course.categories.length,
                lessons: course.categories.length * course.lessonsPerCategory,
                words: totalWords,
              })}
            </p>
          </div>

          <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <span>{t('levels.current')}:</span>
            {state.level ? (
              <Badge variant="secondary">
                {state.level.toUpperCase()} · {t('level.name.' + state.level)}
              </Badge>
            ) : (
              <Link to="/levels" className="text-primary underline underline-offset-4">
                {t('course.pickLevel')}
              </Link>
            )}
          </p>

          <div className="grid grid-cols-3 gap-3">
            <StatTile value={`${accuracy(state)}%`} label={t('course.accuracy')} />
            <StatTile value={streak} label={plural(streak, 'course.streakDays')} />
            <StatTile value={`${todayCount(state)} / ${state.goal}`} label={t('course.goal')} />
          </div>

          {next && nextCat ? (
            <Button
              size="lg"
              className="h-auto max-w-full self-start whitespace-normal py-2 text-left"
              onClick={() => navigate(`/lesson/${next.catId}/${next.lessonIndex + 1}`)}
            >
              {t(started ? 'course.continue' : 'course.start', { n: next.lessonIndex + 1, cat: nextCat.name[lang] })}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button size="lg" className="h-auto max-w-full self-start whitespace-normal py-2 text-left" onClick={() => navigate('/practice')}>
              {t('course.allDone')}
            </Button>
          )}
        </div>
      </section>

      {LEVEL_IDS.map((levelId) => (
        <section key={levelId}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-title">
              <span className="num">{levelId.toUpperCase()}</span> · {t('level.name.' + levelId)}
            </h2>
            <Link to="/levels" className="text-caption text-primary underline underline-offset-4">
              {t('course.levelMore')}
            </Link>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {course.categories
              .map((cat, index) => ({ cat, index }))
              .filter((item) => item.cat.level === levelId)
              .map(({ cat, index }) => (
                <TopicCard
                  key={cat.id}
                  cat={cat}
                  index={index}
                  learned={learnedByCat[cat.id] ?? 0}
                  total={perCategory}
                  nextIndex={next && next.catId === cat.id ? next.lessonIndex : -1}
                />
              ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function TopicCard({
  cat,
  index,
  learned,
  total,
  nextIndex,
}: {
  cat: Category
  index: number
  learned: number
  total: number
  nextIndex: number
}) {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t } = useI18n()

  return (
    <article className="clay flex flex-col gap-4 p-4">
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

      <div className="mt-auto flex flex-col gap-2">
        <span className="text-caption text-muted-foreground">{t('course.learnedCount', { n: learned, total })}</span>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <i
            className="block h-full origin-left rounded-full bg-primary"
            style={{ transform: `scaleX(${total > 0 ? learned / total : 0})` }}
          />
        </div>

        <div className="mt-1 grid grid-cols-4 gap-2">
          {Array.from({ length: course.lessonsPerCategory }, (_, li) => {
            const done = state.lessons[lessonId(cat.id, li)]
            const isNext = li === nextIndex
            const status = done?.done
              ? `, ${t('course.lessonDone', { pct: done.best })}`
              : isNext
                ? `, ${t('course.lessonNext')}`
                : ''
            return (
              <button
                key={li}
                type="button"
                onClick={() => navigate(`/lesson/${cat.id}/${li + 1}`)}
                aria-label={`${t('course.lessonAria', { n: li + 1, cat: cat.name[lang] })}${status}`}
                title={`${t('course.lesson', { n: li + 1 })} · ${t('course.lessonWords', { n: course.lessonSize })}${status}`}
                className={cn(
                  'num flex min-h-11 items-center justify-center gap-1 rounded-md border text-sm font-medium',
                  done?.done
                    ? 'border-primary/40 bg-accent text-accent-foreground'
                    : isNext
                      ? 'border-primary text-primary'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                {li + 1}
                {done?.done ? <Check className="size-3.5" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      </div>
    </article>
  )
}