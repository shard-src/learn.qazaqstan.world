import '@/i18n/progress'
import {
  BookOpen,
  BookOpenCheck,
  CalendarCheck,
  Check,
  Crown,
  Flame,
  Gamepad2,
  GraduationCap,
  Library,
  Sparkles,
  Star,
  Target,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { XpLevelName } from '@/components/XpLevelName'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  ACHIEVEMENTS,
  XP_LEVELS,
  openedAchievements,
  xpProgress,
  type Achievement,
  type AchievementIcon,
} from '@/lib/achievements'
import type { AppState } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Иконки достижений: имена из achievements.ts сопоставлены с компонентами lucide-react. */
const ICONS: Record<AchievementIcon, LucideIcon> = {
  BookOpen,
  Flame,
  CalendarCheck,
  BookOpenCheck,
  Library,
  Target,
  Sparkles,
  GraduationCap,
  Crown,
  Trophy,
  Gamepad2,
  Zap,
}

/** Карточка достижения: иконка, название, описание и прогресс, пока оно закрыто. */
function AchievementCard({
  item,
  unlocked,
  state,
}: {
  item: Achievement
  unlocked: boolean
  state: AppState
}) {
  const { t, plural } = useI18n()
  const Icon = ICONS[item.icon]
  const title = t(item.titleKey)
  const meter = unlocked ? null : item.meter(state)
  const pct = meter ? Math.min(100, Math.round((meter.value / meter.target) * 100)) : 0
  const progress = meter
    ? item.unit === 'percent'
      ? t('achievements.progress.percent', { value: meter.value, target: meter.target })
      : t('achievements.progress.of', { value: meter.value, goal: plural(meter.target, item.unit) })
    : ''

  return (
    <li className={cn('clay flex items-start gap-3 p-4', unlocked ? 'border-primary/40' : null)}>
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-lg',
          unlocked ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
        )}
        aria-hidden="true"
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-heading">{title}</h3>
          {unlocked ? (
            <Badge variant="secondary">
              <Check aria-hidden="true" />
              {t('achievements.badge.unlocked')}
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-caption text-muted-foreground">{t(item.textKey)}</p>
        {meter ? (
          <div className="mt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-caption">
              <span className="text-muted-foreground">{t('achievements.progress.label')}</span>
              <span className="num font-medium">{progress}</span>
            </div>
            <Progress
              className="mt-1.5"
              value={pct}
              aria-valuenow={pct}
              aria-valuetext={progress}
              aria-label={`${title}: ${progress}`}
            />
          </div>
        ) : null}
      </div>
    </li>
  )
}

/** Страница «Достижения»: уровень опыта, открытые и закрытые достижения с прогрессом. */
export function AchievementsPage() {
  const { state } = useStore()
  const { t } = useI18n()
  // Открытые = объявленные ранее (даже если условие сейчас не выполняется) + выполняющиеся сейчас.
  const unlocked = openedAchievements(state)
  const xp = xpProgress(state.xp)
  const levelName = t(xp.level.titleKey)
  const nextName = xp.next ? t(xp.next.titleKey) : ''
  const nextSentence = xp.next
    ? t('achievements.xp.next', { n: xp.next.number, name: nextName, xp: xp.remaining })
    : ''
  // Название уровня в предложении рендерится компонентом XpLevelName: ищем его в готовой строке перевода.
  const nextAt = nextName ? nextSentence.indexOf(nextName) : -1
  const pct = Math.round(xp.fraction * 100)
  // Текст для чтения с экрана: сколько опыта внутри уровня или сообщение о последнем уровне.
  const xpValueText = xp.next ? t('achievements.xp.value', { into: xp.into, span: xp.span }) : t('achievements.xp.max')
  const open = ACHIEVEMENTS.filter((item) => unlocked.has(item.id))
  const locked = ACHIEVEMENTS.filter((item) => !unlocked.has(item.id))

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('achievements.title')}</h1>
        <p className="mt-1 max-w-[70ch] text-muted-foreground">{t('achievements.lead')}</p>
      </header>

      <section className="clay flex flex-col gap-4 p-4 sm:p-6" aria-labelledby="xp-level-title">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
              aria-hidden="true"
            >
              <Star className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 id="xp-level-title" className="text-heading">
                {t('achievements.xp.title')}
              </h2>
              <p className="text-caption text-muted-foreground">
                {t('achievements.xp.levelOf', { n: xp.level.number, total: XP_LEVELS.length })}
              </p>
            </div>
          </div>
          <p className="num text-caption text-muted-foreground sm:text-right">
            {t('achievements.xp.total', { xp: state.xp })}
          </p>
        </div>

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-heading">
              <XpLevelName name={levelName} />
            </p>
            <p className="num text-caption text-muted-foreground">{state.xp} XP</p>
          </div>
          <Progress
            className="mt-2"
            value={pct}
            aria-valuenow={pct}
            aria-valuetext={xpValueText}
            aria-label={t('achievements.xp.progressLabel', { n: xp.level.number, name: levelName, pct })}
          />
          <p className="mt-2 text-caption text-muted-foreground">
            {xp.next ? (
              nextAt >= 0 ? (
                <>
                  {nextSentence.slice(0, nextAt)}
                  <XpLevelName name={nextName} />
                  {nextSentence.slice(nextAt + nextName.length)}
                </>
              ) : (
                nextSentence
              )
            ) : (
              t('achievements.xp.max')
            )}
          </p>
        </div>
      </section>

      <section aria-labelledby="achievements-unlocked-title" className="flex flex-col gap-3">
        <div>
          <h2 id="achievements-unlocked-title" className="text-heading">
            {t('achievements.unlocked.title')}
          </h2>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {t('achievements.unlocked.count', { n: open.length, total: ACHIEVEMENTS.length })}
          </p>
        </div>
        {open.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {open.map((item) => (
              <AchievementCard key={item.id} item={item} unlocked={true} state={state} />
            ))}
          </ul>
        ) : (
          <div className="clay flex flex-col items-start gap-3 p-4 sm:p-6">
            <p className="text-caption text-muted-foreground">{t('achievements.unlocked.empty')}</p>
            <Button asChild size="sm" className="self-start">
              <Link to="/">{t('achievements.empty.course')}</Link>
            </Button>
          </div>
        )}
      </section>

      <section aria-labelledby="achievements-locked-title" className="flex flex-col gap-3">
        <div>
          <h2 id="achievements-locked-title" className="text-heading">
            {t('achievements.locked.title')}
          </h2>
          <p className="mt-0.5 text-caption text-muted-foreground">{t('achievements.locked.lead')}</p>
        </div>
        {locked.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {locked.map((item) => (
              <AchievementCard key={item.id} item={item} unlocked={false} state={state} />
            ))}
          </ul>
        ) : (
          <div className="clay flex flex-col items-start gap-3 p-4 sm:p-6">
            <p className="text-caption text-muted-foreground">{t('achievements.locked.empty')}</p>
            <Button asChild variant="outline" size="sm" className="self-start">
              <Link to="/progress">{t('achievements.toProgress')}</Link>
            </Button>
          </div>
        )}
      </section>

      <p>
        <Link
          to="/progress"
          className="inline-flex min-h-6 items-center gap-1.5 py-0.5 text-label text-primary underline underline-offset-4"
        >
          {t('achievements.toProgress')}
        </Link>
      </p>
    </div>
  )
}
