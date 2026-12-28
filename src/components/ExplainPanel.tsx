import { ArrowRight, Check, CircleCheck, CircleX, Lightbulb, RotateCcw, X } from 'lucide-react'
import { answerReason } from '@/lib/answer-reason'
import type { AnswerExplanation } from '@/lib/answer-check'
import type { createExplainer } from '@/lib/explain.js'
import type { GrammarRef, Lang } from '@/lib/types'
import { useI18n } from '@/app/i18n'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { preloadGrammarSheet } from '@/components/ui/lazy-grammar-sheet'
import { cn } from '@/lib/utils'

type Explainer = ReturnType<typeof createExplainer>
export type Explanation = ReturnType<Explainer['explain']>
export type Issue = Explanation['issues'][number]

interface ExplainPanelProps {
  result: Explanation
  lang: Lang
  grammar: GrammarRef[]
  onOpenGrammar: (id: string) => void
  showSolution: boolean
  onToggleSolution: () => void
}

/**
 * Разбор ответа: почему ошибка, какая форма нужна, ссылка на раздел грамматики.
 * Тексты приходят из движка объяснений на языке интерфейса.
 */
export function ExplainPanel({
  result,
  lang,
  grammar,
  onOpenGrammar,
  showSolution,
  onToggleSolution,
}: ExplainPanelProps) {
  const { t } = useI18n()
  const titleOf = (id: string) => grammar.find((g) => g.id === id)?.title[lang] ?? id

  if (result.ok) {
    return (
      <section
        className="rise rounded-lg border border-success/40 bg-success-soft/60 p-4"
        aria-label={t('lesson.correct')}
      >
        <div className="flex items-start gap-3">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-heading">
              {t('lesson.correct')}{' '}
              <span className="num text-caption font-medium text-muted-foreground">{t('lesson.xp', { n: 10 })}</span>
            </h3>
            <p className="kk mt-1 text-lg" lang="kk">{result.solution}</p>
            {result.prompt ? <p className="text-muted-foreground">{result.prompt}</p> : null}
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="rise rounded-lg border border-destructive/40 bg-danger-soft/50 p-4" aria-label={result.title}>
      <div className="flex items-start gap-3">
        <CircleX className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <h3 className="text-heading">{result.title || t('lesson.why')}</h3>
      </div>

      <ol className="mt-3 flex flex-col gap-3">
        {result.issues.map((issue, i) => (
          <li key={i} className="rounded-md border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{issue.title ?? t('lesson.why')}</span>
              {issue.rule ? <Badge variant="secondary">{issue.rule}</Badge> : null}
            </div>

            {issue.wrong || issue.right ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-caption">
                {issue.wrong ? (
                  <span className="inline-flex items-center gap-1 rounded-sm border border-destructive/50 bg-danger-soft px-2 py-0.5">
                    <X className="size-3.5 text-destructive" aria-hidden="true" />
                    <span className="kk line-through" lang="kk">{issue.wrong}</span>
                  </span>
                ) : null}
                {issue.wrong && issue.right ? (
                  <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
                ) : null}
                {issue.right ? (
                  <span className="inline-flex items-center gap-1 rounded-sm border border-success/50 bg-success-soft px-2 py-0.5">
                    <Check className="size-3.5 text-success" aria-hidden="true" />
                    <span className="kk" lang="kk">{issue.right}</span>
                  </span>
                ) : null}
              </div>
            ) : null}

            <p className="mt-2">{issue.reason}</p>

            {issue.grammar.length > 0 ? (
              <div className="mt-2 flex min-w-0 flex-wrap gap-x-4 gap-y-1">
                {issue.grammar.map((id) => (
                  <Button
                    key={id}
                    variant="link"
                    size="sm"
                    className="h-auto max-w-full shrink whitespace-normal break-words p-0 text-left"
                    onClick={() => onOpenGrammar(id)}
                    onPointerEnter={preloadGrammarSheet}
                    onFocus={preloadGrammarSheet}
                    onTouchStart={preloadGrammarSheet}
                  >
                    {t('lesson.seeGrammar', { title: titleOf(id) })}
                  </Button>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      {result.hint ? (
        <p className="mt-3 flex items-start gap-2 text-caption">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden="true" />
          <span>
            <strong className="font-medium">{t('lesson.hint')}:</strong> {result.hint}
          </span>
        </p>
      ) : null}

      <div className="mt-3">
        <Button variant="outline" size="sm" onClick={onToggleSolution} aria-expanded={showSolution}>
          {t('lesson.showSolution')}
        </Button>
        {showSolution ? (
          <p className="kk mt-2 text-lg" lang="kk">
            <span className="sr-only" lang={lang}>{t('lesson.solution')}: </span>
            {result.solution}
          </p>
        ) : null}
      </div>
    </section>
  )
}

/**
 * Сводка панели разбора для live-области: заголовок панели, ссылки на разделы
 * грамматики из замечаний и кнопка «Показать ответ» — те же подписи, что видит ученик.
 */
export function explainPanelSummary(
  result: Explanation,
  grammar: readonly GrammarRef[],
  lang: Lang,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const titleOf = (id: string) => grammar.find((g) => g.id === id)?.title[lang] ?? id
  const ids = [...new Set(result.issues.flatMap((issue) => issue.grammar))]
  const actions = ids.map((id) => t('lesson.seeGrammar', { title: titleOf(id) }))
  actions.push(t('lesson.showSolution'))
  return [result.title || t('lesson.why'), ...actions].join('. ')
}

export { answerReason }

/**
 * Короткое пояснение к неверному ответу из answer-check: раскладка, пробел, опечатка,
 * окончание (с разницей окончаний и ссылкой на грамматику), другая форма или другое слово.
 */
export function AnswerHint({
  result,
  grammar = [],
  onOpenGrammar,
}: {
  result: AnswerExplanation
  grammar?: GrammarRef[]
  onOpenGrammar?: (id: string) => void
}) {
  const { lang, t } = useI18n()
  if (result.ok) return null

  const ending = result.kind === 'ending' ? result.ending : undefined
  const grammarId = result.grammar
  const grammarTitle = grammarId ? (grammar.find((g) => g.id === grammarId)?.title[lang] ?? grammarId) : ''

  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <p className="text-caption">{answerReason(result, t)}</p>
      {ending ? (
        <p className="flex flex-wrap items-center gap-2 text-caption">
          <span className="inline-flex items-center gap-1 rounded-sm border border-destructive/50 bg-danger-soft px-2 py-0.5">
            <span className="text-muted-foreground">{t('lesson.issue.endingYours')}:</span>
            <span
              className={cn('kk', ending.wrong ? 'line-through' : 'italic text-muted-foreground')}
              lang={ending.wrong ? 'kk' : undefined}
            >
              {ending.wrong || t('lesson.issue.noEnding')}
            </span>
          </span>
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="inline-flex items-center gap-1 rounded-sm border border-success/50 bg-success-soft px-2 py-0.5">
            <span className="text-muted-foreground">{t('lesson.issue.endingRight')}:</span>
            <span
              className={cn('kk', !ending.right && 'italic text-muted-foreground')}
              lang={ending.right ? 'kk' : undefined}
            >
              {ending.right || t('lesson.issue.noEnding')}
            </span>
          </span>
        </p>
      ) : null}
      {grammarId && onOpenGrammar ? (
        <div className="min-w-0">
          <Button
            variant="link"
            size="sm"
            className="h-auto max-w-full shrink whitespace-normal break-words p-0 text-left"
            onClick={() => onOpenGrammar(grammarId)}
            onPointerEnter={preloadGrammarSheet}
            onFocus={preloadGrammarSheet}
            onTouchStart={preloadGrammarSheet}
          >
            {t('lesson.seeGrammar', { title: grammarTitle })}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Панель обратной связи. Тон задаёт оформление: `ok` — ответ верный, `bad` — ошибка,
 * `neutral` — самооценка без ошибки (например, «не знал» в карточке).
 */
export function FeedbackPanel({
  tone,
  title,
  children,
}: {
  tone: 'ok' | 'bad' | 'neutral'
  title: string
  children?: React.ReactNode
}) {
  const Icon = tone === 'ok' ? CircleCheck : tone === 'bad' ? CircleX : RotateCcw
  return (
    <section
      className={cn(
        'rise rounded-lg border p-4',
        tone === 'ok' && 'border-success/40 bg-success-soft/60',
        tone === 'bad' && 'border-destructive/40 bg-danger-soft/50',
        tone === 'neutral' && 'border-border bg-sunken/60',
      )}
      aria-label={title}
    >
      <div className="flex items-start gap-3">
        <Icon
          className={cn(
            'mt-0.5 size-5 shrink-0',
            tone === 'ok' && 'text-success',
            tone === 'bad' && 'text-destructive',
            tone === 'neutral' && 'text-muted-foreground',
          )}
          aria-hidden="true"
        />
        <div className="min-w-0 break-words">
          <h3 className="text-heading">{title}</h3>
          {children}
        </div>
      </div>
    </section>
  )
}