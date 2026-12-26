import { useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Markdown } from '@/components/Markdown'
import { SpeakButton } from '@/components/SpeakButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { planOf, type Task } from '@/lib/tasks'
import type { Category, Word } from '@/lib/types'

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
  onStart: () => void
  onExit: () => void
}

/** Вступление к уроку: план по этапам, слова с примерами и теория по теме. */
export function LessonIntro({ category, number, words, tasks, onStart, onExit }: LessonIntroProps) {
  const { lang, t, plural } = useI18n()
  const course = useCourse()
  const [all, setAll] = useState(false)
  const [theory, setTheory] = useState(false)
  const { data, loading, error } = useAsync(() => dataClient.grammar(category.grammar, lang), [category.grammar, lang])
  const section = course.grammar.find((g) => g.id === category.grammar)
  const plan = planOf(tasks)
  const shown = all ? words : words.slice(0, PREVIEW)

  return (
    <section className="clay flex flex-col gap-6 p-5 sm:p-8">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t('lesson.intro.level', { level: category.level.toUpperCase() })}</Badge>
          <span className="kk text-caption text-muted-foreground">{category.kk}</span>
        </div>
        <h1 className="text-title">{t('lesson.intro.title', { n: number, topic: category.name[lang] })}</h1>
        <p className="max-w-[70ch] text-muted-foreground">{t('lesson.intro.lead')}</p>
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
                  <span className="kk font-medium">{word.kk}</span> — {word[lang].w}
                </p>
                <p className="mt-0.5 text-caption text-muted-foreground">
                  <span className="kk">{word.ex}</span> — {word[lang].ex}
                </p>
              </div>
              <SpeakButton text={word.kk} />
            </li>
          ))}
        </ul>
        {words.length > PREVIEW ? (
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((v) => !v)}>
            {all ? t('lesson.intro.showLess') : t('lesson.intro.showAll', { n: words.length })}
          </Button>
        ) : null}
      </div>

      <div>
        <h2 className="text-heading">
          {t('lesson.intro.theory')}
          {section ? <span className="text-caption font-normal text-muted-foreground"> · {section.title[lang]}</span> : null}
        </h2>
        {error ? (
          <p className="mt-2 text-caption text-muted-foreground">{t('lesson.intro.theoryError')}</p>
        ) : loading ? (
          <Skeleton className="mt-3 h-24 w-full" />
        ) : theory ? (
          <div className="mt-3 rounded-md border bg-card p-4">
            <Markdown text={data ?? ''} />
          </div>
        ) : null}
        {error ? null : (
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            aria-expanded={theory}
            disabled={loading}
            onClick={() => setTheory((v) => !v)}
          >
            {theory ? t('lesson.intro.theoryHide') : t('lesson.intro.theoryShow')}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={onStart}>
          {t('lesson.intro.start')}
        </Button>
        <Button variant="ghost" onClick={onExit}>
          {t('lesson.summary.toCourse')}
        </Button>
      </div>
    </section>
  )
}
