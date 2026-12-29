import { AlarmClock, ArrowRight, Check, Flame, RotateCcw, Snowflake, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCourse } from '@/app/data'
import { plural, translate, useI18n } from '@/app/i18n'
import { Link, navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { NamedIcon } from '@/components/Icon'
import { CatchUpCard, Onboarding, needsCatchUp, needsOnboarding } from '@/components/Onboarding'
import { Ring } from '@/components/Ring'
import { StatTile } from '@/components/StatTile'
import { grammarRefsOf } from '@/components/grammar/list'
import { LevelSwitch, defaultLevelTab, type LevelTab } from '@/components/home/LevelSwitch'
import { topicLabel, topicName } from '@/components/home/topic'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSoundPrefs } from '@/lib/audio'
import { preloadDraftModules, readCourseDrafts, type CourseDrafts } from '@/lib/draft-loader'
import { LEVEL_IDS } from '@/lib/levels'
import { homePreloadTarget, scheduleAudioManifestPrefetch, scheduleHomePreload } from '@/pages/session/home-preload'
import { estimateMinutes, QUICK_MAX_TASKS, REVIEW_MAX_TASKS } from '@/lib/tasks'
import { accuracy, currentStreak, DAY, freezeDaysLeft, freezeFiredToday, isLearned, lessonId, nextLesson, todayCount, todayKey } from '@/lib/store'
import type { AppState, Category, Course, Lang } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Ключ sessionStorage: день, в который сообщение о заморозке уже объявили. */
const FREEZE_ANNOUNCED_KEY = 'kazakh-trainer-freeze-announced'
/** Запасной след в памяти, если sessionStorage недоступен: живёт до перезагрузки вкладки. */
let freezeAnnouncedDay = ''

/** Объявляли ли уже сообщение о заморозке в этот день (в этой вкладке). */
function freezeAnnouncedBefore(day: string): boolean {
  if (freezeAnnouncedDay === day) return true
  try {
    return sessionStorage.getItem(FREEZE_ANNOUNCED_KEY) === day
  } catch {
    return false
  }
}

function markFreezeAnnounced(day: string): void {
  freezeAnnouncedDay = day
  try {
    sessionStorage.setItem(FREEZE_ANNOUNCED_KEY, day)
  } catch {
    // Хранилище недоступно (приватный режим, запрет): достаточно следа в памяти.
  }
}

/** Календарных дней прошло с последнего ответа: 0 — сегодня, 1 — вчера. */
export function daysSinceLastDay(lastDay: string, now: number = Date.now()): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastDay)
  if (!m) return 0
  const last = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime()
  if (Number.isNaN(last)) return 0
  const d = new Date(now)
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime()
  return Math.max(0, Math.round((today - last) / DAY))
}

export type TodayState = 'fresh' | 'normal' | 'threat' | 'return'

/**
 * Состояние блока «Сегодня»:
 * - threat — сегодня ответов ещё нет, а серия уже набрана (2+ дня);
 * - return — серия обнулилась, последний ответ был 2+ дня назад;
 * - fresh — ответов ещё не было;
 * - normal — обычный день (в том числе второй день после первого урока: серия 1 день).
 */
export function todayStateOf(state: AppState, now: number = Date.now()): TodayState {
  const streak = currentStreak(state, now)
  const today = todayCount(state, now)
  // Серия в 1 день ещё не «под угрозой»: главным действием остаётся продолжение урока.
  if (today === 0 && streak >= 2) return 'threat'
  if (streak === 0 && state.lastDay !== '' && daysSinceLastDay(state.lastDay, now) >= 2) return 'return'
  if (!state.lastDay) return 'fresh'
  return 'normal'
}

export type TodayPrimary = 'lesson' | 'quick' | 'restart' | 'allDone'

/** Главное действие первого экрана: в угрожаемый день и при возврате — короткая тренировка. */
export function primaryActionOf(kind: TodayState, hasContinue: boolean): TodayPrimary {
  if (kind === 'threat') return 'quick'
  if (kind === 'return') return 'restart'
  return hasContinue ? 'lesson' : 'allDone'
}

/** Слов к повторению сейчас: слово уже встречалось и срок повторения наступил (как в dueIds). */
export function dueCountOf(state: AppState, course: Course, now: number = Date.now()): number {
  const cats = new Set(course.categories.map((cat) => cat.id))
  let count = 0
  for (const id in state.words) {
    const word = state.words[id]
    if (!word || word.n <= 0 || word.due > now) continue
    const sep = id.indexOf(':')
    if (sep <= 0 || !cats.has(id.slice(0, sep))) continue
    count += 1
  }
  return count
}

/** Подпись счётчика «К повторению сегодня»: при N > 20 сессия возьмёт только 20 самых срочных. */
export function dueLabelOf(due: number, lang: Lang): string {
  if (due <= REVIEW_MAX_TASKS) {
    return translate(lang, 'course.today.due', { words: plural(lang, due, 'common.words') })
  }
  return plural(lang, due, 'course.today.dueMore', { shown: REVIEW_MAX_TASKS })
}

/** Адрес занятия практики; черновик «Повторить» с главной открывается со своим признаком due. */
export function practicePathOf(spec: { mode: string | null; catId: string; due?: boolean }): string {
  return '/practice/' + spec.mode + '/' + spec.catId + (spec.due === true ? '?due=1' : '')
}

/** Задержка до следующей полуночи (на секунду позже, чтобы дата уже сменилась). */
export function msUntilNextDay(now: number = Date.now()): number {
  const d = new Date(now)
  const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime()
  return Math.max(1000, nextMidnight - now)
}

/**
 * Пересчёт «сегодня» в полночь и по возвращении на вкладку. Возвращает очистку:
 * снимает таймер и обработчик visibilitychange при размонтировании.
 */
export function scheduleDayRefresh(refresh: () => void, now: number = Date.now()): () => void {
  const timer = window.setTimeout(refresh, msUntilNextDay(now))
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refresh()
  }
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

export interface WordProgress {
  /** Всего слов в курсе. */
  total: number
  /** Изученные: уровень слова не ниже LEARNED_LEVEL (isLearned). */
  learned: number
  /** Слова с ответами, но ещё не изученные. */
  inWork: number
  /** Изученные слова по темам — для плиток тем. */
  byCat: Record<string, number>
}

/** Прогресс по словам для главной: изученные и «в работе» по тем же правилам, что в store.ts. */
export function wordProgressOf(state: AppState, course: Course): WordProgress {
  const perCategory = course.lessonSize * course.lessonsPerCategory
  const total = course.categories.length * perCategory
  const byCat: Record<string, number> = {}
  for (const cat of course.categories) byCat[cat.id] = 0
  let seen = 0
  let learned = 0
  for (const id in state.words) {
    const word = state.words[id]
    if (!word || word.n <= 0) continue
    const sep = id.indexOf(':')
    const catId = sep > 0 ? id.slice(0, sep) : ''
    if (!(catId in byCat)) continue
    seen += 1
    if (isLearned(state, id)) {
      learned += 1
      byCat[catId] += 1
    }
  }
  return { total, learned, inWork: Math.max(0, seen - learned), byCat }
}

/**
 * Текст для sr-only live-области: сообщение о сработавшей заморозке объявляется один раз
 * в день срабатывания. Видимая строка остаётся на месте, а при возврате на главную
 * в тот же день live-область остаётся пустой и ничего не объявляет повторно.
 */
function useFreezeAnnouncement(fired: boolean, day: string, text: string): string {
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (!fired || freezeAnnouncedBefore(day)) return
    markFreezeAnnounced(day)
    setAnnouncement(text)
  }, [fired, day, text])
  return announcement
}

/** Страница «Курс»: общий прогресс, следующий урок, темы с уроками. */
export function CoursePage() {
  const course = useCourse()
  const { state } = useStore()
  const { lang, t, plural } = useI18n()

  // Онбординг показывает главную вместо hero: на первом экране остаётся ровно один главный CTA.
  const [onboardingOpen, setOnboardingOpen] = useState(() => needsOnboarding(state))
  // Догоняющая карточка: прогресс уже есть, а онбординг не показывали (например, вход из поиска прямо в урок).
  // Она идёт после hero и не заменяет главное действие экрана.
  const [catchupOpen, setCatchupOpen] = useState(() => needsCatchUp(state))
  // Вкладка уровней: выбранный уровень профиля, у новичка — A1; «Все уровни» — отдельный явный выбор.
  const [levelTab, setLevelTab] = useState<LevelTab>(() => defaultLevelTab(state.level))
  useEffect(() => {
    setLevelTab(defaultLevelTab(state.level))
  }, [state.level])

  const perCategory = course.lessonSize * course.lessonsPerCategory

  // Изученные слова и слова «в работе» считаем по state.words — файлы слов для этого не нужны.
  const wordProgress = useMemo(() => wordProgressOf(state, course), [state, course])
  const totalWords = wordProgress.total
  const learned = wordProgress.learned
  const inWork = wordProgress.inWork
  const learnedByCat = wordProgress.byCat
  const next = nextLesson(state, course)
  const nextCat = next ? course.categories.find((c) => c.id === next.catId) : undefined
  const started = state.xp > 0 || Object.keys(state.words).length > 0
  // «Сегодня» пересчитывается в полночь и по возвращении на вкладку: открытая всю ночь
  // главная не держит вчерашние состояние дня, серию и счётчик (как на «Прогрессе»).
  const [dayKey, setDayKey] = useState(() => todayKey())
  const now = useMemo(() => Date.now(), [state, dayKey])
  useEffect(() => {
    const refresh = () => setDayKey(todayKey())
    return scheduleDayRefresh(refresh)
  }, [dayKey])
  const streak = currentStreak(state, now)
  const today = todayCount(state, now)
  const freezeLeft = freezeDaysLeft(state, now)
  const freezeOk = freezeLeft === 0
  const freezeText = freezeOk ? t('stats.freeze.available') : plural(freezeLeft, 'stats.freeze.used')
  // Состояние блока «Сегодня»: угрожаемый день, возврат после 2+ дней, первый день или обычный день.
  const todayState = todayStateOf(state, now)
  // Подсказка «серия под угрозой»: сегодня ещё нет ответов, а серия жива.
  const threat = todayState === 'threat'
  const returnAfterBreak = todayState === 'return'
  // Слова к повторению сегодня: есть ответы и срок повторения наступил (как в dueIds).
  const dueCount = dueCountOf(state, course, now)
  // Заморозка сработала сегодня: вчерашний пропуск закрыт ею, серия сохранена.
  const freezeFired = freezeFiredToday(state, now)
  const freezeAnnouncement = useFreezeAnnouncement(freezeFired, todayKey(now), t('course.today.freezeFired'))
  const goal = state.goal
  const met = today >= goal
  const left = Math.max(0, goal - today)
  // Черновики читаем один раз при открытии главной: они важнее следующего урока для «Продолжить».
  // Модули черновиков грузятся отдельным чанком; если предзагрузка (main.tsx) уже успела,
  // значения читаются синхронно в первом же рендере, иначе обновляются, когда чанк готов.
  const [draftsState, setDraftsState] = useState<{ drafts: CourseDrafts | null; ready: boolean }>(() => {
    const initial = readCourseDrafts()
    return { drafts: initial, ready: initial !== null }
  })
  const drafts = draftsState.drafts
  const draftsReady = draftsState.ready
  useEffect(() => {
    if (draftsReady) return
    let alive = true
    void preloadDraftModules()
      .catch(() => null)
      .then(() => {
        // Сбой чанка preloadDraftModules гасит сам: черновиков нет — кнопка остаётся в стабильном состоянии.
        if (alive) setDraftsState({ drafts: readCourseDrafts(), ready: true })
      })
    return () => {
      alive = false
    }
  }, [draftsReady])
  // Ранняя загрузка манифеста озвучки: CoursePage рендерится уже после загрузки данных курса
  // (DataProvider), эффект — после первого кадра; в простое после загрузки страницы запускаем
  // загрузку манифеста, чтобы к первому заданию были готовы задания «на слух» и кнопки
  // озвучки. Выключенная озвучка запрос не делает; StrictMode и возврат на главную дублей
  // не дают (отмена ожидания + singleton loadAudioManifest).
  const soundEnabled = useSoundPrefs().enabled
  useEffect(() => {
    if (!soundEnabled) return
    return scheduleAudioManifestPrefetch()
  }, [soundEnabled])
  const draft = drafts?.draft ?? null
  // Черновик «Тренировки дня» лежит в своём ключе: тренировка не вытесняет черновик урока,
  // а кнопка «Тренировка дня» показывает, на каком задании она продолжится.
  const quickDraft = drafts?.quickDraft ?? null
  const draftPosition = drafts?.position
  const quickMinutes = estimateMinutes(QUICK_MAX_TASKS)
  const quickDraftValid =
    quickDraft !== null && (quickDraft.spec.catId === 'all' || course.categories.some((c) => c.id === quickDraft.spec.catId))
  const quickMeta =
    quickDraftValid && quickDraft && draftPosition
      ? t('course.today.draftProgress', { i: draftPosition(quickDraft.index, quickDraft.tasks.length), n: quickDraft.tasks.length })
      : ''
  const draftCat = draft ? course.categories.find((c) => c.id === draft.spec.catId) : undefined
  const draftValid =
    draft !== null &&
    (draft.spec.kind === 'lesson'
      ? draftCat !== undefined && draft.spec.lessonIndex >= 0 && draft.spec.lessonIndex < course.lessonsPerCategory
      : draft.spec.catId === 'all' || draftCat !== undefined)
  let continueTo: string | null = null
  let continueLabel = ''
  let continueMeta = ''
  if (draftValid && draft) {
    if (draft.spec.kind === 'lesson' && draftCat) {
      continueTo = '/lesson/' + draftCat.id + '/' + (draft.spec.lessonIndex + 1)
      continueLabel = t('course.today.continueLesson', { n: draft.spec.lessonIndex + 1, cat: topicName(draftCat.name[lang]) })
      continueMeta = draftPosition ? t('course.today.draftProgress', { i: draftPosition(draft.index, draft.tasks.length), n: draft.tasks.length }) : ''
    } else if (draft.spec.kind === 'practice' && draft.spec.mode) {
      continueTo = practicePathOf(draft.spec)
      continueLabel = t('course.today.continuePractice')
      continueMeta = draftPosition ? t('course.today.draftProgress', { i: draftPosition(draft.index, draft.tasks.length), n: draft.tasks.length }) : ''
    }
  } else if (next && nextCat) {
    continueTo = '/lesson/' + next.catId + '/' + (next.lessonIndex + 1)
    continueLabel = t(started ? 'course.continue' : 'course.start', { n: next.lessonIndex + 1, cat: topicName(nextCat.name[lang]) })
  }

  // Главное действие первого экрана: в угрожаемый день и при возврате — короткая тренировка.
  const primaryAction = primaryActionOf(todayState, continueTo !== null || !draftsReady)
  const quickPrimary = primaryAction === 'quick' || primaryAction === 'restart'

  // Предзагрузка занятия главной кнопки: когда главная готова (черновики прочитаны, первый экран
  // отрисован) и основной поток свободен, заранее запрашиваем чанк Session и данные того занятия,
  // куда ведёт кнопка. Уход с главной или смена уровня отменяют ожидание и идущие запросы.
  const preloadTarget = useMemo(
    () =>
      homePreloadTarget(course, {
        draftsReady,
        onboardingOpen,
        primaryAction,
        continueTo,
        level: state.level,
      }),
    [course, draftsReady, onboardingOpen, primaryAction, continueTo, state.level],
  )
  // Цель — новый объект на каждый пересчёт, а ключ загрузки часто остаётся прежним: например,
  // онбординг при старте первого урока ставит level: null → a1, но ключ тот же. Эффект зависит
  // только от ключа, а саму цель берёт из ref: иначе смена уровня null→a1 отменяла бы идущую
  // предзагрузку и те же файлы запрашивались бы заново.
  const preloadTargetRef = useRef(preloadTarget)
  useEffect(() => {
    preloadTargetRef.current = preloadTarget
  })
  const preloadKey = preloadTarget?.key ?? null
  useEffect(() => {
    const current = preloadTargetRef.current
    if (!preloadKey || !current) return
    return scheduleHomePreload(course, current)
  }, [course, preloadKey])

  const levelTabs = levelTab === 'all' ? LEVEL_IDS : [levelTab]

  return (
    <div className="flex flex-col gap-6">
      {onboardingOpen ? (
        <Onboarding onDone={() => setOnboardingOpen(false)} />
      ) : (
        <section className="clay clay-raised grid gap-4 p-4 sm:gap-6 sm:p-6 md:grid-cols-[auto_1fr] md:items-center md:p-8">
          {/* Контент-колонка первая в DOM: порядок фокуса совпадает с визуальным на обоих брейкпоинтах.
              Внутри колонки один порядок: заголовок → сообщение → кнопки → счётчик → уровень → статистика. */}
          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <h1 className="text-display" lang="kk">{t('app.name')}</h1>
              <p className="mt-1 text-muted-foreground">
                {t('course.lead', {
                  cats: course.categories.length,
                  lessons: course.categories.length * course.lessonsPerCategory,
                  words: totalWords,
                })}
              </p>
            </div>

            {threat ? (
              <p
                role="status"
                className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-caption"
              >
                <AlarmClock className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  {plural(streak, 'course.today.threat')}
                  {freezeOk ? ` ${t('course.today.threatFreeze')}` : ''}
                </span>
              </p>
            ) : null}
            {returnAfterBreak ? (
              <p
                role="status"
                className="flex items-start gap-2 rounded-md border border-primary/40 bg-accent px-3 py-2 text-caption text-accent-foreground"
              >
                <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t('course.today.return', { n: quickMinutes })}</span>
              </p>
            ) : null}

            <div className="flex flex-col items-start gap-3">
              {quickPrimary ? (
                <div className="flex flex-col items-start gap-1">
                  {/* Угрожаемый день или возврат: главное действие — короткая тренировка ~ 3 мин. */}
                  <Button
                    size="lg"
                    className="h-auto max-w-full whitespace-normal py-2 text-left"
                    onClick={() => navigate('/practice/quick/all')}
                  >
                    <Zap className="size-4" aria-hidden="true" />
                    {primaryAction === 'restart'
                      ? t('course.today.restart', { n: quickMinutes })
                      : t('course.today.quick', { n: quickMinutes })}
                  </Button>
                  {draftsReady && quickMeta ? (
                    <span className="num text-caption text-muted-foreground">{quickMeta}</span>
                  ) : null}
                </div>
              ) : null}
              {!draftsReady ? (
                // Пока черновики не загружены, не показываем ложное «Продолжить: урок N»:
                // нейтральный скелетон кнопки фиксированного размера, чтобы текст не «прыгал».
                <div className="flex flex-col items-start gap-1">
                  <Skeleton className="h-11 w-60 max-w-full" aria-hidden="true" />
                  <Skeleton className="h-4 w-24" aria-hidden="true" />
                  <span className="sr-only" role="status">
                    {t('common.loading')}
                  </span>
                </div>
              ) : continueTo ? (
                <div className="flex flex-col items-start gap-1">
                  <Button
                    variant={quickPrimary ? 'outline' : undefined}
                    size="lg"
                    className="h-auto max-w-full whitespace-normal py-2 text-left"
                    onClick={() => navigate(continueTo as string)}
                  >
                    {continueLabel}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                  {/* Черновик важнее следующего урока: подпись та же, что в «Сегодня» и в интро. */}
                  {continueMeta ? (
                    <span className="num text-caption text-muted-foreground">{continueMeta}</span>
                  ) : (
                    // Оценка времени до старта: ожидание совпадает с реальностью.
                    <span className="text-caption text-muted-foreground">{t('course.lessonTime')}</span>
                  )}
                </div>
              ) : quickPrimary ? null : (
                <Button size="lg" className="h-auto max-w-full self-start whitespace-normal py-2 text-left" onClick={() => navigate('/practice')}>
                  {t('course.allDone')}
                </Button>
              )}
            </div>

            {dueCount > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-1.5">
                <p className="flex min-w-0 items-center gap-2 text-caption">
                  <RotateCcw className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  <span>{dueLabelOf(dueCount, lang)}</span>
                </p>
                {/* Повторение — компактное вторичное действие рядом со счётчиком: главная кнопка одна. */}
                <Button
                  variant="ghost"
                  className="min-h-touch shrink-0 px-2 text-primary"
                  onClick={() => navigate('/practice/cards/all?due=1')}
                >
                  {t('course.today.review')}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            ) : null}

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
              <StatTile value={`${today} / ${goal}`} label={t('course.goal')} />
            </div>
          </div>

          {/* Кольцо прогресса слов — второе в DOM; на десктопе встаёт слева только через md:order-first. */}
          <div className="flex flex-col items-center gap-2 md:order-first">
            <Ring value={learned} max={totalWords} label={t('course.learned')} valueClassName="text-title" />
            <p className="text-caption text-muted-foreground">{t('course.learnedOf', { n: totalWords })}</p>
            {/* До первого ответа не показываем «В работе: 0 слов» и подсказку — на старте не шумим. */}
            {learned > 0 || inWork > 0 ? (
              <>
                <p className="num text-caption text-muted-foreground">
                  {t('course.inWork', { words: plural(inWork, 'common.words') })}
                </p>
                <p className="max-w-[34ch] text-center text-caption text-muted-foreground">{t('course.learnedHint')}</p>
              </>
            ) : null}
          </div>
        </section>
      )}

      {/* Догоняющая карточка уровня и цели — только если прогресс уже есть, а онбординг не показывали. */}
      {catchupOpen ? <CatchUpCard onDone={() => setCatchupOpen(false)} /> : null}

      {/* Переключатель уровней: выбранный уровень или осознанный выбор «Все уровни». */}
      <LevelSwitch value={levelTab} onChange={setLevelTab} />

      <section className="clay flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="course-today-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="course-today-title" className="text-heading">
            {t('course.today.title')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-caption"
              title={t('course.today.streak', { value: plural(streak, 'course.streakDays') })}
            >
              <Flame className="size-4 text-gold" aria-hidden="true" />
              <span className="num font-medium">{t('course.today.streak', { value: plural(streak, 'course.streakDays') })}</span>
            </span>
            <span
              className={cn(
                'flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-caption',
                freezeOk ? 'text-foreground' : 'text-muted-foreground',
              )}
              title={freezeText}
            >
              <Snowflake
                className={cn('size-4 shrink-0', freezeOk ? 'text-primary' : 'text-muted-foreground')}
                aria-hidden="true"
              />
              <span>{freezeText}</span>
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex items-center gap-3">
            <Ring
              value={Math.min(today, goal)}
              max={goal}
              size={56}
              stroke={7}
              label={today > goal ? t('course.today.goalAriaOver', { today }) : t('course.today.goalAria', { today, goal })}
              valueClassName="num text-sm"
            />
            <div>
              <p className="text-sm font-medium">
                {met ? t('course.today.met') : t('course.today.left', { answers: plural(left, 'common.answers') })}
              </p>
              <p className="num text-caption text-muted-foreground">
                {today > goal ? t('course.today.progressOver', { today }) : t('course.today.progress', { today, goal })}
              </p>
            </div>
          </div>
          {!quickPrimary ? (
            <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
              {/* Короткая тренировка — вторичное действие: главный CTA на экране один (в hero или онбординге). */}
              <div className="flex flex-col gap-1 sm:items-end">
                <Button
                  variant="outline"
                  size="lg"
                  className="h-auto max-w-full whitespace-normal py-2 text-left"
                  onClick={() => navigate('/practice/quick/all')}
                >
                  <Zap className="size-4 text-gold" aria-hidden="true" />
                  {t('course.today.quick', { n: quickMinutes })}
                </Button>
                {!draftsReady ? (
                  <Skeleton className="h-4 w-20" aria-hidden="true" />
                ) : quickMeta ? (
                  <span className="num text-caption text-muted-foreground">{quickMeta}</span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        {freezeFired ? (
          <p className="flex items-start gap-2 rounded-md border border-success/40 bg-success-soft px-3 py-2 text-caption">
            <Snowflake className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <span>{t('course.today.freezeFired')}</span>
          </p>
        ) : null}
        {/* Строка выше видна весь день; live-область получает её текст один раз в день. */}
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {freezeAnnouncement}
        </div>
      </section>

      {levelTabs.map((levelId) => (
        <section key={levelId}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-title">
              <span className="num">{levelId.toUpperCase()}</span> · {t('level.name.' + levelId)}
            </h2>
            <Link to="/levels" className="text-caption text-primary underline underline-offset-4">
              {t('course.levelMore')}
            </Link>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
  const grammar = grammarRefsOf(course.grammar, cat)

  return (
    <article className="clay flex flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground" aria-hidden="true">
          <NamedIcon name={cat.icon} className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-heading">{topicLabel(index, cat.name[lang])}</h3>
          <p className="kk text-caption text-muted-foreground" lang="kk">
            {cat.kk}
          </p>
        </div>
      </div>

      {grammar.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption text-muted-foreground">
          <span>{t('nav.grammar')}:</span>
          {grammar.map((section) => (
            <Link
              key={section.id}
              to={'/grammar/' + section.id}
              className="inline-flex min-h-touch items-center text-primary underline underline-offset-4"
            >
              {section.title[lang]}
            </Link>
          ))}
        </p>
      ) : null}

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
                aria-label={`${t('course.lessonAria', { n: li + 1, cat: cat.name[lang] })}${status}, ${t('course.lessonTime')}`}
                title={`${t('course.lesson', { n: li + 1 })} · ${t('course.lessonWords', { n: course.lessonSize })} · ${t('course.lessonTime')}${status}`}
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
