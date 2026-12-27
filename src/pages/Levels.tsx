import { ArrowRight, Check, ExternalLink, Lightbulb } from 'lucide-react'
import { useEffect, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link, navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { NamedIcon } from '@/components/Icon'
import { KazakhText } from '@/components/grammar/kazakh'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { isLevelId } from '@/lib/levels'
import { setLevel } from '@/lib/store'
import type { LevelInfo, LevelKey } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Страница «Уровни»: описания уровней КАЗТЕСТ и CEFR, материал курса и вход в тест уровня. */
export function LevelsPage() {
  const { data, loading, error, retry } = useAsync((signal) => dataClient.levels(signal), [])
  const { state } = useStore()
  const { lang, t } = useI18n()
  const [selected, setSelected] = useState<LevelKey>(() => state.level ?? 'a1')

  // Уровень, выбранный на странице, сразу показывается в списке.
  useEffect(() => {
    if (state.level) setSelected(state.level)
  }, [state.level])

  const active = data?.levels.find((l) => l.id === selected) ?? data?.levels[0]
  const current = state.level ? data?.levels.find((l) => l.id === state.level) : null

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('levels.title')}</h1>
        <p className="mt-1 max-w-[70ch] text-muted-foreground">{t('levels.lead')}</p>
      </header>

      {loading ? (
        <div role="status">
          <span className="sr-only">{t('common.loading')}</span>
          <Skeleton className="h-96 w-full rounded-xl" aria-hidden="true" />
        </div>
      ) : error || !data || !active ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h2 className="text-title">{t('common.error')}</h2>
          <p className="text-muted-foreground">{t('common.errorHint')}</p>
          <Button onClick={retry}>{t('common.retry')}</Button>
        </div>
      ) : (
        <>
          <section className="clay flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-caption text-muted-foreground">{t('levels.current')}</span>
              {current ? (
                <>
                  <Badge>{current.id.toUpperCase()}</Badge>
                  <span className="font-medium">{current.name[lang]}</span>
                  <span className="kk text-muted-foreground" lang="kk">{current.kk}</span>
                </>
              ) : (
                <span className="text-muted-foreground">{t('levels.currentNone')}</span>
              )}
            </div>
            {!current ? (
              <Button asChild variant="outline" size="sm" className="self-start border-input sm:ml-auto">
                <Link to={'/test/' + (isLevelId(active.id) ? active.id : 'a1')}>{t('levels.startTest')}</Link>
              </Button>
            ) : null}
          </section>

          <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
            <nav
              aria-label={t('levels.list')}
              className="flex gap-2 overflow-x-auto pb-1 lg:sticky lg:top-20 lg:flex-col lg:overflow-visible lg:pb-0"
            >
              {data.levels.map((level) => (
                <LevelTab
                  key={level.id}
                  level={level}
                  active={level.id === active.id}
                  onSelect={() => setSelected(level.id)}
                />
              ))}
            </nav>
            <LevelDetail key={active.id} level={active} />
          </div>

          <section className="clay flex flex-col gap-5 p-6">
            <div>
              <h2 className="text-heading">{t('levels.kaztest')}</h2>
              <p className="mt-1 max-w-[70ch] text-muted-foreground">{data.kaztest[lang]}</p>
            </div>
            <div>
              <h2 className="text-heading">{t('levels.note')}</h2>
              <p className="mt-1 max-w-[70ch] text-muted-foreground">{data.note[lang]}</p>
            </div>
            <div>
              <h2 className="text-heading">{t('levels.sources')}</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {data.sources.map((source) => (
                  <li key={source.id}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-6 items-center gap-1.5 py-0.5 text-label text-primary underline underline-offset-4"
                    >
                      <span>
                        <KazakhText text={source.title[lang]} />
                      </span>
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function LevelTab({ level, active, onSelect }: { level: LevelInfo; active: boolean; onSelect: () => void }) {
  const { lang } = useI18n()
  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={onSelect}
      className={cn('clay flex shrink-0 items-center gap-3 border-input px-3 py-2.5 text-left', active && 'border-primary ring-2 ring-ring/30')}
    >
      <span
        className={cn(
          'num grid size-9 shrink-0 place-items-center rounded-lg text-label font-semibold',
          active ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground',
        )}
      >
        {level.id.toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block text-label font-medium">{level.name[lang]}</span>
        <span className="kk block text-caption text-muted-foreground" lang="kk">{level.kk}</span>
      </span>
    </button>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-sunken/60 p-3">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  )
}

function Bullets({ title, items, icon: Icon = Check }: { title: string; items: string[]; icon?: typeof Check }) {
  return (
    <section className="clay flex flex-col gap-3 p-5">
      <h3 className="text-heading">{title}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2">
            <Icon className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function LevelDetail({ level }: { level: LevelInfo }) {
  const course = useCourse()
  const { state, update } = useStore()
  const { lang, t, plural } = useI18n()

  const testable = level.kaztest && isLevelId(level.id)
  const test = testable ? state.tests[level.id] : undefined
  const isCurrent = state.level === level.id
  const topics = course.categories.filter((c) => c.level === level.id)
  const rules = course.grammar.filter((g) => g.level === level.id)
  const vocab = level.vocab
    ? t('levels.vocabRange', { min: level.vocab.min, max: level.vocab.max })
    : t('levels.vocabUnknown')

  return (
    <article className="flex min-w-0 flex-col gap-4">
      <section className="clay clay-raised flex flex-col gap-4 p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span
            className="num grid size-14 shrink-0 place-items-center rounded-xl bg-primary text-title font-semibold text-primary-foreground"
            aria-hidden="true"
          >
            {level.id.toUpperCase()}
          </span>
          <div className="min-w-0">
            <h2 className="text-title">{level.name[lang]}</h2>
            <p className="kk text-muted-foreground" lang="kk">{level.kk}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {testable ? (
              <Button onClick={() => navigate('/test/' + level.id)}>
                {t('levels.startTest')}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            {isCurrent ? (
              <Button variant="outline" className="border-input" onClick={() => update((s) => setLevel(s, null))}>
                {t('levels.unset')}
              </Button>
            ) : testable ? (
              <Button
                variant="outline"
                className="border-input"
                onClick={() => update((s) => setLevel(s, level.id as typeof state.level))}
              >
                {t('levels.set')}
              </Button>
            ) : null}
          </div>
        </div>

        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label={t('levels.cefr')} value={level.cefr + ' · ' + level.cefrName[lang]} />
          <Fact label={t('levels.vocab')} value={vocab} />
          <Fact label={t('levels.content')} value={`${plural(topics.length, 'levels.topicsCount')} · ${plural(rules.length, 'levels.rulesCount')}`} />
        </dl>

        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
          {testable ? (
            test ? (
              <>
                <Badge variant={test.passed ? 'default' : 'secondary'}>
                  {test.passed ? t('levels.testPassed') : t('levels.testNotPassed')}
                </Badge>
                <span className="num">
                  {t('levels.testBest')}: {test.best}%
                </span>
                <span className="num">{t('levels.testAttempts', { n: test.attempts })}</span>
              </>
            ) : (
              <span>{t('levels.testNever')}</span>
            )
          ) : (
            <span>{t('levels.noTest')}</span>
          )}
        </p>

        <div>
          <h3 className="text-caption font-medium text-muted-foreground">{t('levels.focus')}</h3>
          <p className="mt-1 max-w-[70ch]">{level.focus[lang]}</p>
        </div>
      </section>

      <section className="clay flex flex-col gap-3 p-5">
        <h3 className="text-heading">{t('levels.spheres')}</h3>
        <ul className="flex flex-wrap gap-2">
          {level.spheres.kk.map((kk, i) => (
            <li key={kk} className="rounded-full border bg-sunken/60 px-3 py-1 text-caption">
              <span className="kk" lang="kk">{kk}</span>
              {level.spheres[lang][i] ? <span className="text-muted-foreground"> — {level.spheres[lang][i]}</span> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="clay flex flex-col gap-3 p-5">
        <h3 className="text-heading">{t('levels.official')}</h3>
        <p className="max-w-[70ch]">{level.official[lang]}</p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Bullets title={t('levels.can')} items={level.can[lang]} />
        <Bullets title={t('levels.cefrCan')} items={level.cefrCan[lang]} />
      </div>

      <Bullets title={t('levels.study')} items={level.study[lang]} icon={Lightbulb} />

      {topics.length === 0 && rules.length === 0 ? (
        <section className="clay flex min-w-0 flex-col gap-3 p-5">
          <h3 className="text-heading">{t('levels.content')}</h3>
          <p className="text-muted-foreground">{t('levels.none')}</p>
          <Button asChild variant="outline" size="sm" className="self-start border-input">
            <Link to="/">{t('levels.goCourse')}</Link>
          </Button>
        </section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="clay flex min-w-0 flex-col gap-3 p-5">
            <h3 className="text-heading">{t('levels.topics')}</h3>
            {topics.length === 0 ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-muted-foreground">{t('levels.none')}</p>
                <Button asChild variant="outline" size="sm" className="border-input">
                  <Link to="/">{t('levels.goCourse')}</Link>
                </Button>
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {topics.map((cat) => (
                  <li key={cat.id}>
                    <Link to={'/dict/' + cat.id} className="flex items-start gap-2 rounded-md py-1 hover:text-primary">
                      <NamedIcon name={cat.icon} className="mt-1 size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block">{cat.name[lang]}</span>
                        <span className="kk block text-caption text-muted-foreground" lang="kk">{cat.kk}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="clay flex min-w-0 flex-col gap-3 p-5">
            <h3 className="text-heading">{t('levels.grammar')}</h3>
            {rules.length === 0 ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-muted-foreground">{t('levels.none')}</p>
                <Button asChild variant="outline" size="sm" className="border-input">
                  <Link to="/">{t('levels.goCourse')}</Link>
                </Button>
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {rules.map((rule) => (
                  <li key={rule.id}>
                    <Link to={'/grammar/' + rule.id} className="flex flex-col rounded-md py-1 hover:text-primary">
                      <span>{rule.title[lang]}</span>
                      <span className="kk text-caption text-muted-foreground" lang="kk">{rule.kk}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </article>
  )
}
