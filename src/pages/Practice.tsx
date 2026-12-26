import { Blocks, GraduationCap, Keyboard, Languages, Layers, ListChecks, Puzzle, Shuffle, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate } from '@/app/router'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { PracticeMode } from '@/lib/tasks'
import { cn } from '@/lib/utils'

export const MODES: { id: PracticeMode; icon: LucideIcon }[] = [
  { id: 'cards', icon: Layers },
  { id: 'choice', icon: ListChecks },
  { id: 'type', icon: Keyboard },
  { id: 'sentence', icon: Puzzle },
  { id: 'morph', icon: Blocks },
  { id: 'quiz', icon: GraduationCap },
  { id: 'context', icon: Languages },
  { id: 'mix', icon: Shuffle },
]

/** Страница «Тренажёр»: выбор режима и темы. */
export function PracticePage() {
  const course = useCourse()
  const { lang, t } = useI18n()
  const [mode, setMode] = useState<PracticeMode>('mix')
  const [catId, setCatId] = useState('all')

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('practice.title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('practice.lead')}</p>
      </header>

      <div role="group" aria-label={t('practice.title')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                  {t(`practice.mode.${item.id}.desc`)}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="clay flex flex-wrap items-end gap-4 p-4">
        <div className="flex min-w-56 flex-col gap-2">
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
        <Button size="lg" onClick={() => navigate(`/practice/${mode}/${catId}`)}>
          {t('practice.start')}
        </Button>
      </div>
    </div>
  )
}