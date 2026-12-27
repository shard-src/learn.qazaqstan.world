import { BookOpen, ChartColumn, Dumbbell, Ellipsis, FileText, Flame, Gamepad2, Gauge, GraduationCap, Library, Moon, Settings, Snowflake, Star, Sun, Trophy, type LucideIcon } from 'lucide-react'
import { Suspense, lazy, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useI18n } from '@/app/i18n'
import { Link, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { Ring } from '@/components/Ring'
import { LazyBoundary } from '@/components/LazyBoundary'
import { HeaderMenu, type HeaderMenuItem } from '@/components/shell/HeaderMenu'
import { currentStreak, freezeDaysLeft, todayCount } from '@/lib/store'
import type { Lang } from '@/lib/types'
import { cn } from '@/lib/utils'

// Шторка «Ещё» грузится при первом открытии: Radix Sheet/Dialog не попадает в главный чанк.
const loadMoreSheet = () => import('@/components/shell/MoreSheet')

const NAV = [
  { to: '/', key: 'nav.course', icon: BookOpen },
  { to: '/levels', key: 'nav.levels', icon: Gauge },
  { to: '/practice', key: 'nav.practice', icon: Dumbbell },
  { to: '/games', key: 'nav.games', icon: Gamepad2 },
  { to: '/dict', key: 'nav.dict', icon: Library },
  { to: '/grammar', key: 'nav.grammar', icon: GraduationCap },
  { to: '/cheats', key: 'nav.cheats', icon: FileText },
  { to: '/progress', key: 'nav.progress', icon: ChartColumn },
  { to: '/achievements', key: 'nav.achievements', icon: Trophy },
] as const

/** Нижняя панель на телефоне: основные разделы с подписями. */
const PRIMARY_NAV = NAV.filter((item) => item.to === '/' || item.to === '/practice' || item.to === '/dict' || item.to === '/progress')

/** Настройки — в шторке «Ещё» на телефоне; на планшете и десктопе — отдельной кнопкой в шапке. */
const SETTINGS_ITEM = { to: '/settings', key: 'nav.settings', icon: Settings } as const

/** Остальные разделы — в шторке «Ещё» на телефоне. */
const MORE_NAV = [
  ...NAV.filter(
    (item) => item.to === '/levels' || item.to === '/games' || item.to === '/grammar' || item.to === '/cheats' || item.to === '/achievements',
  ),
  SETTINGS_ITEM,
]

/**
 * Горизонтальная навигация в шапке (md+): у каждого пункта видимая подпись на всех ширинах.
 * На 768–1023 помещаются четыре основных раздела; «Уровни» добавляются с lg.
 */
const HEADER_NAV: readonly { to: string; key: string; fromLg?: boolean }[] = [
  { to: '/', key: 'nav.course' },
  { to: '/levels', key: 'nav.levels', fromLg: true },
  { to: '/practice', key: 'nav.practice' },
  { to: '/dict', key: 'nav.dict' },
  { to: '/progress', key: 'nav.progress' },
]

/** Меню «Ещё» в шапке: разделы, не попавшие в основную строку, и настройки. */
const HEADER_MENU: readonly { to: string; key: string; icon: LucideIcon; className?: string }[] = [
  { to: '/levels', key: 'nav.levels', icon: Gauge, className: 'lg:hidden' },
  { to: '/games', key: 'nav.games', icon: Gamepad2 },
  { to: '/grammar', key: 'nav.grammar', icon: GraduationCap },
  { to: '/cheats', key: 'nav.cheats', icon: FileText },
  { to: '/achievements', key: 'nav.achievements', icon: Trophy },
  { to: '/settings', key: 'nav.settings', icon: Settings },
]

function isActive(path: string, to: string): boolean {
  return to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`)
}

/**
 * Включена ли тёмная тема сейчас. Источник истины — класс `dark` на <html>,
 * который ставит applyTheme: читаем его напрямую, чтобы значок в шапке
 * не отставал от переключения темы в настройках.
 */
function useIsDark(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      return () => observer.disconnect()
    },
    () => document.documentElement.classList.contains('dark'),
  )
}

function LangSwitch() {
  const { lang, t } = useI18n()
  const { setLang } = useStore()
  return (
    <div role="group" aria-label={t('lang.label')} className="flex rounded-md border p-0">
      {(['ru', 'en'] as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          // Осознанное исключение из правила 44×44: 32×44 px (WCAG 2.5.8 — не меньше 24×24 выполняется),
          // иначе правый кластер шапки не помещается на 360 px. visual-check такие элементы пропускает.
          data-touch="exempt"
          aria-pressed={lang === code}
          onClick={() => setLang(code)}
          className={cn(
            // Высота зоны нажатия — 44 px, а ширина компактнее: «ru»/«en» умещаются в 32 px,
            // иначе правый кластер шапки не помещается на 360 px.
            'grid min-h-11 min-w-8 place-items-center rounded-sm px-1 text-caption font-medium uppercase',
            lang === code ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {code}
        </button>
      ))}
    </div>
  )
}

function Stats() {
  const { state } = useStore()
  const { t, plural } = useI18n()
  const now = Date.now()
  const today = todayCount(state, now)
  const streak = currentStreak(state, now)
  const freezeLeft = freezeDaysLeft(state, now)
  const freezeOk = freezeLeft === 0
  const freezeText = freezeOk ? t('stats.freeze.available') : plural(freezeLeft, 'stats.freeze.used')
  const freezeShort = freezeOk ? t('stats.freeze.short.available') : plural(freezeLeft, 'stats.freeze.short')
  const streakText = `${t('stats.streak')}: ${plural(streak, 'stats.days')}`
  // У новичка в шапке только кольцо цели: плашки серии и XP появляются с первым ненулевым значением.
  // Высота строки шапки фиксирована (h-16), поэтому появление плашек не меняет её высоту.
  const hasStreak = streak > 0
  const hasXp = state.xp > 0
  return (
    <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 xl:gap-0.5">
      <Link
        to="/progress"
        className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-1.5 text-caption sm:gap-2 sm:px-2 xl:gap-1.5 xl:px-1.5"
        title={t('stats.goal')}
        aria-label={`${t('stats.goal')}: ${today} / ${state.goal}`}
      >
        <Ring value={Math.min(today, state.goal)} max={state.goal} size={22} stroke={4} label={t('stats.goal')} showValue={false} />
        <span className="num font-medium">
          {today}/{state.goal}
        </span>
      </Link>
      {/* Плашка серии: только при ненулевой серии; показывается с 640 px и снова с 1024 px —
          на 360 px и на планшете (768–1023) место в шапке нужно навигации с подписями. */}
      {hasStreak ? (
        <Link
          to="/progress"
          className="hidden h-8 items-center gap-1 rounded-full border bg-card px-1.5 text-caption sm:flex sm:gap-1.5 sm:px-2 md:hidden lg:flex xl:gap-1 xl:px-1.5"
          title={`${streakText} · ${freezeText}`}
          aria-label={`${streakText} · ${freezeText}`}
        >
        <Flame className="size-4 text-gold" aria-hidden="true" />
        <span className="num font-medium">{streak}</span>
        {/* Статус заморозки различается и формой значка: доступна — снежинка,
            использована — перечёркнутая снежинка; текст статуса добавляется с 1024 px. */}
        <span
          className="relative inline-grid shrink-0 place-items-center"
          aria-hidden="true"
          data-freeze-state={freezeOk ? 'available' : 'used'}
        >
          <Snowflake className={cn('size-4', freezeOk ? 'text-primary' : 'text-muted-foreground')} />
          {freezeOk ? null : (
            <span
              data-freeze-slash="true"
              className="pointer-events-none absolute top-1/2 left-1/2 h-[1.5px] w-[18px] -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-muted-foreground lg:hidden"
            />
          )}
        </span>
          <span className={cn('hidden text-caption lg:inline', freezeOk ? 'text-foreground' : 'text-muted-foreground')}>
            {freezeShort}
          </span>
        </Link>
      ) : null}
      {/* Плашка XP: показывается при ненулевом опыте, иначе у новичка оставалось бы «0 XP». */}
      {hasXp ? (
        <Link
          to="/progress"
          className="hidden h-8 items-center gap-1.5 rounded-full border bg-card px-2 text-caption xl:flex xl:gap-1 xl:px-1.5"
          title={`${t('stats.xp')}: ${state.xp} XP`}
          aria-label={`${t('stats.xp')}: ${state.xp} XP`}
        >
          <Star className="size-4 text-gold" aria-hidden="true" />
          <span className="num font-medium">{state.xp}</span>
          <span className="hidden text-muted-foreground lg:inline">XP</span>
        </Link>
      ) : null}
    </div>
  )
}

/** Шапка, навигация и нижняя панель вкладок на узких экранах. */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const route = useRoute()
  const store = useStore()
  const dark = useIsDark()
  const [moreOpen, setMoreOpen] = useState(false)
  // Монтируем шторку после первого открытия и не размонтируем — сохраняется анимация закрытия.
  const [moreMounted, setMoreMounted] = useState(false)
  /** Номер попытки открытия: новый lazy и локальная граница ошибок на каждую попытку. */
  const [moreAttempt, setMoreAttempt] = useState(0)
  /** Шторка смонтирована и открыта: только тогда триггер сообщает aria-expanded=true. */
  const [sheetReady, setSheetReady] = useState(false)
  const morePrefetched = useRef(false)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  // После сбоя чанка следующая попытка открытия снова пробует загрузить модуль,
  // а не переиспользует закэшированную ошибку React.lazy.
  const MoreSheet = useMemo(
    () => lazy(async () => ({ default: (await loadMoreSheet()).MoreSheet })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moreAttempt],
  )
  const prefetchMore = () => {
    if (morePrefetched.current) return
    morePrefetched.current = true
    // Отказ чанка не должен всплывать unhandled rejection: ошибку поймает локальная граница.
    void loadMoreSheet().catch(() => null)
  }
  const openMore = () => {
    prefetchMore()
    setMoreAttempt((n) => n + 1)
    setMoreMounted(true)
    setMoreOpen(true)
  }
  /** Сбой чанка или рендера шторки: тихо закрываем её и возвращаем фокус на кнопку «Ещё». */
  const handleSheetError = () => {
    setMoreOpen(false)
    moreBtnRef.current?.focus()
  }
  const moreActive = MORE_NAV.some((item) => isActive(route.path, item.to))
  const menuItems: HeaderMenuItem[] = HEADER_MENU.map((item) => ({
    to: item.to,
    key: item.key,
    icon: item.icon,
    className: item.className,
    active: isActive(route.path, item.to),
  }))

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        onClick={(e) => {
          // Хеш — это маршрут приложения, поэтому переход к содержимому делаем без смены адреса.
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 print-hide"
      >
        {t('common.skipToContent')}
      </a>

      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md print-hide">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
          <Link
            to="/"
            aria-label={t('app.name')}
            className="flex min-h-11 min-w-11 shrink-0 items-center gap-2.5 rounded-md py-1 pr-0 sm:pr-2 xl:pr-0"
            lang="kk"
          >
            <span
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground"
              aria-hidden="true"
            >
              Қ
            </span>
            <span className="hidden whitespace-nowrap font-semibold lg:inline">{t('app.name')}</span>
          </Link>

          <nav aria-label={t('nav.label')} className="ml-auto hidden min-w-0 items-center gap-0.5 md:flex">
            {HEADER_NAV.map((item) => {
              const active = isActive(route.path, item.to)
              const label = t(item.key)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center rounded-md px-2 text-label font-medium whitespace-nowrap hover:bg-accent/60 hover:text-foreground',
                    active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                    item.fromLg && 'hidden lg:flex',
                  )}
                >
                  {label}
                </Link>
              )
            })}
            <HeaderMenu items={menuItems} />
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1 md:ml-2">
            <Stats />
            <LangSwitch />
            <button
              type="button"
              className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              aria-label={t('theme.toggle')}
              title={t('theme.toggle')}
              onClick={() => store.setTheme(dark ? 'light' : 'dark')}
            >
              {dark ? <Moon className="size-4" aria-hidden="true" /> : <Sun className="size-4" aria-hidden="true" />}
            </button>
            <Link
              to="/settings"
              aria-label={t('nav.settings')}
              title={t('nav.settings')}
              className="hidden size-11 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground md:grid"
            >
              <Settings className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-[calc(6rem_+_env(safe-area-inset-bottom))] outline-hidden sm:px-6 md:pb-12"
      >
        {children}
      </main>

      <nav
        aria-label={t('nav.label')}
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden print-hide"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon
            const active = isActive(route.path, item.to)
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-micro',
                    active ? 'font-semibold text-primary' : 'font-medium text-muted-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-0 h-0.5 w-8 rounded-full bg-primary transition-opacity',
                      active ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <Icon className="size-5" aria-hidden="true" />
                  <span>{t(item.key)}</span>
                </Link>
              </li>
            )
          })}
          <li>
            {/* Кнопка остаётся в главном чанке; содержимое шторки подгружается при первом открытии. */}
            <button
              ref={moreBtnRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={moreOpen && sheetReady}
              aria-current={moreActive ? 'page' : undefined}
              onPointerEnter={prefetchMore}
              onPointerDown={prefetchMore}
              onFocus={prefetchMore}
              onClick={openMore}
              className={cn(
                'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-micro',
                moreActive || (moreOpen && sheetReady)
                  ? 'font-semibold text-primary'
                  : 'font-medium text-muted-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-0 h-0.5 w-8 rounded-full bg-primary transition-opacity',
                  moreActive || (moreOpen && sheetReady) ? 'opacity-100' : 'opacity-0',
                )}
              />
              <Ellipsis className="size-5" aria-hidden="true" />
              <span>{t('nav.more')}</span>
            </button>
          </li>
        </ul>
      </nav>

      {moreMounted ? (
        <LazyBoundary key={moreAttempt} onError={handleSheetError} fallback={null}>
          <Suspense fallback={null}>
            <MoreSheet
              open={moreOpen}
              onOpenChange={setMoreOpen}
              items={MORE_NAV}
              returnFocusRef={moreBtnRef}
              onShown={() => setSheetReady(true)}
            />
          </Suspense>
        </LazyBoundary>
      ) : null}
    </div>
  )
}
