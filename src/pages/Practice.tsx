import '@/i18n/practice'
import { ArrowRight, Blocks, Check, GraduationCap, Keyboard, Languages, Layers, ListChecks, Puzzle, Shuffle, Target, Zap, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link, navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { topicLabel } from '@/components/home/topic'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEFAULT_LEVEL, estimateMinutes, QUICK_MAX_TASKS, type PracticeMode } from '@/lib/tasks'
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

/** Кнопка режима: описание видно на мобильном и на десктопе, выбранный режим отмечен галочкой. */
export function PracticeModeButton({
  icon: Icon,
  name,
  desc,
  active,
  onSelect,
}: {
  icon: LucideIcon
  name: string
  desc: string
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        'clay flex min-h-touch w-full min-w-0 items-start gap-3 p-4 text-left sm:min-h-0',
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
      <span className="min-w-0 flex-1">
        {/* Выбранный режим отмечен галочкой: состояние читается без опоры на цвет. */}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-label font-medium">
          <span className="min-w-0 break-words">{name}</span>
          {active ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
        </span>
        <span className="mt-1 block text-caption text-muted-foreground">{desc}</span>
      </span>
    </button>
  )
}

/** Список режимов: на мобильном одна колонка с описаниями, на sm+ — прежняя сетка 2/3 колонки. */
export function PracticeModes({
  mode,
  onSelect,
  quickMinutes,
}: {
  mode: PracticeMode
  onSelect: (id: PracticeMode) => void
  quickMinutes: number
}) {
  const { t } = useI18n()
  return (
    <div role="group" aria-label={t('practice.modes')} className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">
      {MODES.map((item) => (
        <PracticeModeButton
          key={item.id}
          icon={item.icon}
          name={t(`practice.mode.${item.id}`)}
          desc={t(`practice.mode.${item.id}.desc`, item.id === 'quick' ? { n: quickMinutes } : undefined)}
          active={mode === item.id}
          onSelect={() => onSelect(item.id)}
        />
      ))}
    </div>
  )
}

/** Страница «Тренажёр»: тема, режим и запуск тренировки. */
export function PracticePage() {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t } = useI18n()
  const [mode, setMode] = useState<PracticeMode>('mix')
  // «Слабые слова» собираются из ошибок: пока их не было, режим пуст — объясняем и предлагаем тренировку дня.
  const noMistakes = !Object.values(state.words).some((w) => w.w > 0)
  // Пустые «Слабые слова»: тренировка не запускается, вместо кнопки старта — понятное действие.
  const weakEmpty = mode === 'weak' && noMistakes
  const [catId, setCatId] = useState('all')
  const catIndex = course.categories.findIndex((cat) => cat.id === catId)
  const topicName = catIndex >= 0 ? topicLabel(catIndex, course.categories[catIndex].name[lang]) : t('practice.allTopics')
  const level = (state.level ?? DEFAULT_LEVEL).toUpperCase()
  // Оценка «Тренировки дня» та же, что у урока: 12 с на задание, верхняя граница — 15 заданий.
  const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('practice.title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('practice.lead')}</p>
      </header>

      {/* Режим — первый шаг: на мобильном список в одну колонку с описаниями каждого режима,
          на sm+ — прежняя сетка 2/3 колонки. Порядок режимов прежний. */}
      <section aria-labelledby="practice-mode-title" className="flex flex-col gap-2 sm:gap-3">
        <h2 id="practice-mode-title" className="text-heading">{t('practice.mode.label')}</h2>
        <PracticeModes mode={mode} onSelect={setMode} quickMinutes={quickMinutes} />
      </section>

      {/* Тема — второй шаг: из неё собираются задания выбранного режима. */}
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
                  {topicLabel(i, cat.name[lang])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="max-w-xs text-caption text-muted-foreground sm:ml-auto">
          {catId === 'all' ? (
            <>
              {t('practice.levelNote', { level })}{' '}
              {/* Зона нажатия 44×44: бокс поднят над строкой (pt-6/-mt-6, align-top), текст на прежней базовой линии;
                  -mb-8 сохраняет высоту строки и раскладку, а низ бокса не доходит до закреплённой кнопки старта. */}
              <Link
                to="/levels"
                className="inline-flex min-h-touch min-w-touch items-start align-top pt-6 -mt-6 -mb-8 text-primary underline underline-offset-4"
              >
                {t('nav.levels')}
              </Link>
            </>
          ) : (
            t('practice.filterHint')
          )}
        </p>
      </section>

      {mode === 'weak' && noMistakes ? (
        <div className="clay flex flex-col items-start gap-3 p-6">
          <h2 className="text-heading">{t('practice.weak.empty')}</h2>
          <p className="max-w-[60ch] text-sm text-muted-foreground">{t('practice.weak.emptyHint', { n: quickMinutes })}</p>
          <Button size="lg" onClick={() => navigate('/practice/quick/all')}>
            <Zap className="size-4" aria-hidden="true" />
            {t('practice.weak.tryQuick')}
          </Button>
        </div>
      ) : null}

      {/* Запуск — отдельное действие: сначала выбираем режим, потом начинаем.
          На узких экранах панель закреплена внизу над нижней навигацией, чтобы старт был виден сразу. */}
      {!weakEmpty ? (
        <div className="sticky bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-background/95 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 md:static md:mx-0 md:border-t-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
          <Button size="lg" onClick={() => navigate(`/practice/${mode}/${catId}`)}>
            {t('practice.start')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
          <p className="text-caption text-muted-foreground">
            {t('practice.summary', { mode: t(`practice.mode.${mode}`), topic: topicName })}
          </p>
        </div>
      ) : null}
    </div>
  )
}
