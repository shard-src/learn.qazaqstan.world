import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { AchievementsToast } from '@/components/AchievementsToast'
import { AppShell } from '@/components/AppShell'
import { LazyBoundary } from '@/components/LazyBoundary'
import { Skeleton } from '@/components/ui/skeleton'
import { isGameId } from '@/lib/games'
import { removeBootSplash } from '@/lib/boot-splash'
import { keepPendingOnReload } from '@/lib/chunk-reload'
import { scrollToTop } from '@/lib/scroll'
import { CoursePage } from '@/pages/Course'
import { SessionPrefetch } from '@/pages/session/SessionPrefetch'

// Главная остаётся в основном чанке, остальные страницы грузятся по требованию.
// keepPendingOnReload: сбой чанка, запустивший автоперезагрузку, остаётся загрузкой
// (скелетон Suspense), а не мелькает экраном ошибки; офлайн-сбой идёт в границу как раньше.
const SessionPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Session').then((m) => ({ default: m.SessionPage }))),
)
const LevelTestPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/LevelTest').then((m) => ({ default: m.LevelTestPage }))),
)
const GamePlayPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/GamePlay').then((m) => ({ default: m.GamePlayPage }))),
)
const GamesPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Games').then((m) => ({ default: m.GamesPage }))),
)
const PracticePage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Practice').then((m) => ({ default: m.PracticePage }))),
)
const LevelsPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Levels').then((m) => ({ default: m.LevelsPage }))),
)
const CheatsheetsPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Cheatsheets').then((m) => ({ default: m.CheatsheetsPage }))),
)
const CheatsheetPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Cheatsheets').then((m) => ({ default: m.CheatsheetPage }))),
)
const DictionaryPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Dictionary').then((m) => ({ default: m.DictionaryPage }))),
)
const GrammarPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Grammar').then((m) => ({ default: m.GrammarPage }))),
)
const ProgressPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Progress').then((m) => ({ default: m.ProgressPage }))),
)
const SettingsPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Settings').then((m) => ({ default: m.SettingsPage }))),
)
const AchievementsPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/Achievements').then((m) => ({ default: m.AchievementsPage }))),
)
const NotFoundPage = lazy(() =>
  keepPendingOnReload(() => import('@/pages/NotFound').then((m) => ({ default: m.NotFoundPage }))),
)
// Напоминание о занятии не нужно первому экрану: watcher, reminders и notify-sw грузятся отдельным чанком.
const ReminderWatcher = lazy(() =>
  keepPendingOnReload(() =>
    import('@/components/ReminderWatcher').then((m) => ({ default: m.ReminderWatcher })),
  ),
)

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

/** Флаг обработанного перехода: путь, для которого дочерняя страница уже прокрутила экран. */
export interface RouteScrollHandled {
  current: string | null
}

/**
 * Эффект смены маршрута: прокручивает к началу страницы, кроме перехода, который уже
 * прокручен дочерней страницей (флаг хранит путь этого перехода). Флаг сбрасывается всегда,
 * поэтому протухший флаг не пропустит следующий переход.
 */
export function useRouteScroll(routePath: string, routeScrollHandled: RouteScrollHandled): void {
  useEffect(() => {
    const handled = routeScrollHandled.current === routePath
    routeScrollHandled.current = null
    if (!handled) scrollToTop()
  }, [routePath, routeScrollHandled])
}

export default function App() {
  // Заставка из index.html снимается в том же кадре (до отрисовки), где React впервые показал приложение:
  // без вспышки пустого экрана и без сдвига макета.
  useLayoutEffect(() => {
    removeBootSplash()
  }, [])

  const route = useRoute()
  const { t } = useI18n()
  // Возврат из статьи грамматики к списку прокручивает к карточке сама GrammarPage;
  // её дочерний эффект выполняется раньше эффекта маршрута и помечает переход обработанным
  // для текущего пути. Флаг всегда сбрасывается: протухший флаг не пропустит переход.
  const routeScrollHandled = useRef<string | null>(null)
  const markRouteScrollHandled = useCallback((path: string) => {
    routeScrollHandled.current = path
  }, [])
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
    page = <GrammarPage onRouteScrollHandled={markRouteScrollHandled} />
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

  useRouteScroll(route.path, routeScrollHandled)

  const content = <Suspense fallback={<PageSkeleton focused={session || focused} />}>{page}</Suspense>
  return (
    <>
      {/* Данные занятия грузятся параллельно с чанком Session: маршрут уже известен. */}
      {session ? <SessionPrefetch key={route.path} kind={first === 'lesson' ? 'lesson' : 'practice'} /> : null}
      {session || focused ? content : <AppShell>{content}</AppShell>}
      {/* Сбой чанка напоминаний не должен ронять приложение: локальная граница тихо его скрывает. */}
      <LazyBoundary fallback={null}>
        <Suspense fallback={null}>
          <ReminderWatcher />
        </Suspense>
      </LazyBoundary>
      <AchievementsToast />
    </>
  )
}
