import { ArrowRight, Blocks, GraduationCap, Keyboard, Languages, Layers, ListChecks, Puzzle, Shuffle, Target, Zap, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { estimateMinutes, QUICK_MAX_TASKS, type PracticeMode } from '@/lib/tasks'
import { cn } from '@/lib/utils'

export const MODES: { id: PracticeMode; icon: LucideIcon }[] = [
  { id: 'quick', icon: Zap },
  { id: 'cards', icon: Layers },
  { id: 'choice', icon: ListChecks },
  { id: 'type', icon: Keyboard },
  { id: 'sentence', icon: Puzzle },
  { id: 'morph', icon: Blocks },
  { id: 'quiz', icon: GraduationCap },
  { id: 'context', icon: Languages },
  { id: 'mix', icon: Shuffle },
  { id: 'weak', icon: Target },
]

/** Страница «Тренажёр»: тема, режим и запуск тренировки. */
export function PracticePage() {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t } = useI18n()
  const [mode, setMode] = useState<PracticeMode>('mix')
  // «Слабые слова» собираются из ошибок: пока их не было, режим пуст — объясняем и предлагаем тренировку дня.
  const noMistakes = !Object.values(state.words).some((w) => w.w > 0)
  const [catId, setCatId] = useState('all')
  const catIndex = course.categories.findIndex((cat) => cat.id === catId)
  const topicName = catIndex >= 0 ? `${catIndex + 1}. ${course.categories[catIndex].name[lang]}` : t('practice.allTopics')
  // Оценка «Тренировки дня» та же, что у урока: 12 с на задание, верхняя граница — 15 заданий.
  const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('practice.title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('practice.lead')}</p>
      </header>

      {/* Фильтр по теме — сразу под заголовком, чтобы карточки режимов шли ниже. */}
      <section aria-label={t('practice.filter')} className="clay flex flex-wrap items-end gap-4 p-4">
        <div className="flex w-full min-w-56 flex-col gap-2 sm:w-auto">
          <Label htmlFor="practice-topic">{t('practice.topic')}</Label>
          <Select value={catId} onValueChange={setCatId}>
            <SelectTrigger id="practice-topic" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('practice.allTopics')}</SelectItem>
              {course.categories.map((cat, i) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {i + 1}. {cat.name[lang]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="max-w-xs text-caption text-muted-foreground sm:ml-auto">{t('practice.filterHint')}</p>
      </section>

      <div role="group" aria-label={t('practice.modes')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MODES.map((item) => {
          const Icon = item.icon
          const active = mode === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(item.id)}
              className={cn(
                'clay flex w-full min-w-0 items-start gap-3 p-4 text-left',
                active && 'border-primary ring-2 ring-ring/30',
              )}
            >
              <span
                className={cn(
                  'grid size-10 shrink-0 place-items-center rounded-lg',
                  active ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground',
                )}
                aria-hidden="true"
              >
                <Icon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{t(`practice.mode.${item.id}`)}</span>
                <span className="mt-1 block text-caption text-muted-foreground">
                  {t(`practice.mode.${item.id}.desc`, item.id === 'quick' ? { n: quickMinutes } : undefined)}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {mode === 'weak' && noMistakes ? (
        <div className="clay flex flex-wrap items-center gap-3 p-4">
          <p className="max-w-[60ch] text-sm text-muted-foreground">{t('practice.weak.emptyHint', { n: quickMinutes })}</p>
          <Button variant="outline" className="min-h-11" onClick={() => navigate('/practice/quick/all')}>
            <Zap className="size-4" aria-hidden="true" />
            {t('practice.weak.tryQuick')}
          </Button>
        </div>
      ) : null}

      {/* Запуск — отдельное действие: сначала выбираем режим, потом начинаем. */}
      <div className="flex flex-wrap items-center gap-4">
        <Button size="lg" onClick={() => navigate(`/practice/${mode}/${catId}`)}>
          {t('practice.start')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
        <p className="text-caption text-muted-foreground">
          {t('practice.summary', { mode: t(`practice.mode.${mode}`), topic: topicName })}
        </p>
      </div>
    </div>
  )
}