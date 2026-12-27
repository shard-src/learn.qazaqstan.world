import { lazy, Suspense, useEffect, useRef } from 'react'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { AchievementsToast } from '@/components/AchievementsToast'
import { AppShell } from '@/components/AppShell'
import { Skeleton } from '@/components/ui/skeleton'
import { isGameId } from '@/lib/games'
import {
  REMINDERS_CHANGED_EVENT,
  REMINDERS_KEY,
  canNotifyAt,
  markNotified,
  nextReminderAt,
  readLastNotified,
  readReminders,
} from '@/lib/reminders'
import { todayCount, todayKey } from '@/lib/store'
import { CoursePage } from '@/pages/Course'

// Главная остаётся в основном чанке, остальные страницы грузятся по требованию.
const SessionPage = lazy(() => import('@/pages/Session').then((m) => ({ default: m.SessionPage })))
const LevelTestPage = lazy(() => import('@/pages/LevelTest').then((m) => ({ default: m.LevelTestPage })))
const GamePlayPage = lazy(() => import('@/pages/GamePlay').then((m) => ({ default: m.GamePlayPage })))
const GamesPage = lazy(() => import('@/pages/Games').then((m) => ({ default: m.GamesPage })))
const PracticePage = lazy(() => import('@/pages/Practice').then((m) => ({ default: m.PracticePage })))
const LevelsPage = lazy(() => import('@/pages/Levels').then((m) => ({ default: m.LevelsPage })))
const CheatsheetsPage = lazy(() => import('@/pages/Cheatsheets').then((m) => ({ default: m.CheatsheetsPage })))
const CheatsheetPage = lazy(() => import('@/pages/Cheatsheets').then((m) => ({ default: m.CheatsheetPage })))
const DictionaryPage = lazy(() => import('@/pages/Dictionary').then((m) => ({ default: m.DictionaryPage })))
const GrammarPage = lazy(() => import('@/pages/Grammar').then((m) => ({ default: m.GrammarPage })))
const ProgressPage = lazy(() => import('@/pages/Progress').then((m) => ({ default: m.ProgressPage })))
const SettingsPage = lazy(() => import('@/pages/Settings').then((m) => ({ default: m.SettingsPage })))
const AchievementsPage = lazy(() => import('@/pages/Achievements').then((m) => ({ default: m.AchievementsPage })))
const NotFoundPage = lazy(() => import('@/pages/NotFound').then((m) => ({ default: m.NotFoundPage })))

/** Скелетон на время загрузки чанка страницы. */
function PageSkeleton({ focused = false }: { focused?: boolean }) {
  const { t } = useI18n()
  return (
    <div
      role="status"
      aria-busy="true"
      className={
        focused ? 'mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-4 px-4 pt-8' : 'flex flex-col gap-4'
      }
    >
      <span className="sr-only">{t('common.loading')}</span>
      <Skeleton className="h-8 w-48" aria-hidden="true" />
      <Skeleton className="h-4 w-2/3" aria-hidden="true" />
      <Skeleton className="h-44 w-full rounded-xl" aria-hidden="true" />
      <Skeleton className="h-44 w-full rounded-xl" aria-hidden="true" />
    </div>
  )
}

/** Наибольшая задержка setTimeout, которую браузеры принимают без переполнения (~24,8 суток). */
const MAX_TIMEOUT = 2_147_483_647

/** localStorage может бросать в приватном режиме — напоминания тогда просто не работают. */
function remindersStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Показывает уведомление: напрямую через Notification, а если браузер не даёт создать его
 * (в Chrome для Android уведомления возможны только через service worker) — через
 * ServiceWorkerRegistration.showNotification. Возвращает true, если уведомление показано.
 */
async function showReminder(title: string, options: NotificationOptions, onClose: () => void): Promise<boolean> {
  try {
    const notification = new Notification(title, options)
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
    notification.onclose = onClose
    return true
  } catch {
    // Конструктор недоступен (Android) или браузер не дал показать — пробуем через service worker.
  }
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
    const registration = await navigator.serviceWorker.ready
    await registration.showNotification(title, options)
    return true
  } catch {
    return false
  }
}

/**
 * Напоминание, пока приложение открыто: таймер на ближайшее разрешённое время.
 * Не больше одного уведомления в день, не показывается при выполненной цели дня и ночью
 * (22:00–08:00). Таймер перезапускается при возвращении на вкладку, смене настроек
 * и после закрытия уведомления. Без разрешения браузера ничего не показывает.
 */
function ReminderWatcher() {
  const { state } = useStore()
  const { lang, t } = useI18n()
  const stateRef = useRef(state)
  stateRef.current = state
  const langRef = useRef(lang)
  langRef.current = lang
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    let timer: number | undefined
    let stopped = false

    const schedule = () => {
      window.clearTimeout(timer)
      if (stopped) return
      const store = remindersStorage()
      const settings = readReminders(store)
      if (!settings.enabled || Notification.permission !== 'granted') return
      const now = Date.now()
      const today = todayKey(now)
      const current = stateRef.current
      const at = nextReminderAt(settings, now, {
        lastNotified: readLastNotified(store),
        goalMet: (key) => key === today && todayCount(current, now) >= current.goal,
      })
      if (at === null) return
      timer = window.setTimeout(() => {
        if (stopped) return
        const firedAt = Date.now()
        // Таймер мог сработать позже назначенного: после сна ноутбука, троттлинга фоновой
        // вкладки или пробуждения утром. В тихие часы и в чужие сутки уведомление не показываем,
        // а переназначаем напоминание: иначе оно разбудило бы ночью и «съело» дневное.
        if (!canNotifyAt(at, firedAt)) {
          schedule()
          return
        }
        const day = todayKey(firedAt)
        const fresh = readReminders(remindersStorage())
        const latest = stateRef.current
        // Перепроверяем перед показом: пользователь мог выключить напоминание,
        // выполнить цель дня или уже получить уведомление сегодня.
        if (
          !fresh.enabled ||
          Notification.permission !== 'granted' ||
          readLastNotified(remindersStorage()) === day ||
          todayCount(latest, firedAt) >= latest.goal
        ) {
          schedule()
          return
        }
        void showReminder(
          tRef.current('settings.reminders.notification.title'),
          {
            body: tRef.current('settings.reminders.notification.body'),
            tag: 'kazakh-trainer-reminder',
            lang: langRef.current,
          },
          () => schedule(),
        ).then((shown) => {
          // День отмечаем только если уведомление действительно показано.
          if (shown) {
            markNotified(remindersStorage(), day)
            // Подсказка «Следующее напоминание» на странице настроек пересчитывается после показа.
            window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
          }
          schedule()
        })
      }, Math.min(Math.max(0, at - Date.now()), MAX_TIMEOUT))
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') schedule()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === REMINDERS_KEY) schedule()
    }
    schedule()
    window.addEventListener(REMINDERS_CHANGED_EVENT, schedule)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('storage', onStorage)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.removeEventListener(REMINDERS_CHANGED_EVENT, schedule)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('storage', onStorage)
    }
  }, [state, lang, t])

  return null
}

export default function App() {
  const route = useRoute()
  const { t } = useI18n()
  const first = route.segments[0]
  const session = first === 'lesson' || (first === 'practice' && route.segments.length >= 3)
  // Тест и игра занимают весь экран: шапка с навигацией не нужна.
  const focused = first === 'test' || (first === 'games' && route.segments.length >= 2)
  // Старые якоря и адреса блока настроек и сохранения на странице «Прогресс» ведут в отдельный раздел:
  // #progress-settings-title, #progress-data-title, #/progress#progress-data-title, #/progress/settings, #/progress/data.
  const legacySettings =
    (first !== undefined &&
      (first.startsWith('progress-settings') ||
        first.startsWith('progress-data') ||
        (first === 'progress' && (route.segments[1] === 'settings' || route.segments[1] === 'data')))) ||
    route.path.includes('#progress-settings') ||
    route.path.includes('#progress-data')

  let title: string
  let page: React.ReactNode
  if (session) {
    title = t('nav.lesson')
    page = <SessionPage key={route.path} kind={first === 'lesson' ? 'lesson' : 'practice'} />
  } else if (first === 'test') {
    title = t('test.title')
    page = <LevelTestPage key={route.path} />
  } else if (first === 'games' && route.segments.length >= 2) {
    const id = route.segments[1] ?? ''
    title = isGameId(id) ? t('games.name.' + id) : t('games.title')
    page = <GamePlayPage key={route.path} />
  } else if (first === 'practice') {
    title = t('practice.title')
    page = <PracticePage />
  } else if (first === 'levels') {
    title = t('levels.title')
    page = <LevelsPage />
  } else if (first === 'games') {
    title = t('games.title')
    page = <GamesPage />
  } else if (first === 'cheats') {
    const id = route.segments[1]
    title = t('cheats.title')
    page = id ? <CheatsheetPage key={id} id={id} /> : <CheatsheetsPage />
  } else if (first === 'dict') {
    title = t('nav.dict')
    page = <DictionaryPage />
  } else if (first === 'grammar') {
    title = t('nav.grammar')
    page = <GrammarPage />
  } else if (first === 'settings' || legacySettings) {
    title = t('nav.settings')
    page = <SettingsPage />
  } else if (first === 'progress') {
    title = t('nav.progress')
    page = <ProgressPage />
  } else if (first === 'achievements') {
    title = t('nav.achievements')
    page = <AchievementsPage />
  } else if (first === undefined) {
    title = t('course.title')
    page = <CoursePage />
  } else {
    title = t('common.notFound.title')
    page = <NotFoundPage />
  }

  useEffect(() => {
    document.title = `${title} · ${t('app.name')}`
  }, [title, t])

  useEffect(() => {
    if (legacySettings) navigate('/settings', true)
  }, [legacySettings])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [route.path])

  const content = <Suspense fallback={<PageSkeleton focused={session || focused} />}>{page}</Suspense>
  return (
    <>
      {session || focused ? content : <AppShell>{content}</AppShell>}
      <ReminderWatcher />
      <AchievementsToast />
    </>
  )
}
