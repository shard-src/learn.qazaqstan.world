import { BookOpen, ChartColumn, Dumbbell, Ellipsis, FileText, Flame, Gamepad2, Gauge, GraduationCap, Library, Moon, Settings, Snowflake, Star, Sun, Trophy } from 'lucide-react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { useI18n } from '@/app/i18n'
import { Link, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { Ring } from '@/components/Ring'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { currentStreak, freezeDaysLeft, todayCount } from '@/lib/store'
import type { Lang } from '@/lib/types'
import { cn } from '@/lib/utils'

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

/** Настройки — в шторке «Ещё» на телефоне; на десктопе вход есть в шапке «Прогресса». */
const SETTINGS_ITEM = { to: '/settings', key: 'nav.settings', icon: Settings } as const

/** Остальные разделы — в шторке «Ещё» на телефоне. */
const MORE_NAV = [
  ...NAV.filter(
    (item) => item.to === '/levels' || item.to === '/games' || item.to === '/grammar' || item.to === '/cheats' || item.to === '/achievements',
  ),
  SETTINGS_ITEM,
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
      {/* Плашка серии показывается с 640 px: на 360 px вместе с зонами нажатия 44 px
          она переполняла шапку и обрезала кнопку темы. */}
      <Link
        to="/progress"
        className="hidden h-8 items-center gap-1 rounded-full border bg-card px-1.5 text-caption sm:flex sm:gap-1.5 sm:px-2 xl:gap-1 xl:px-1.5"
        title={`${streakText} · ${freezeText}`}
        aria-label={`${streakText} · ${freezeText}`}
      >
        <Flame className="size-4 text-gold" aria-hidden="true" />
        <span className="num font-medium">{streak}</span>
        {/* На узких экранах статус заморозки различается и формой значка: доступна — снежинка,
            использована — перечёркнутая снежинка; текст статуса добавляется с 640 px. */}
        <span
          className="relative inline-grid shrink-0 place-items-center"
          aria-hidden="true"
          data-freeze-state={freezeOk ? 'available' : 'used'}
        >
          <Snowflake className={cn('size-4', freezeOk ? 'text-primary' : 'text-muted-foreground')} />
          {freezeOk ? null : (
            <span
              data-freeze-slash="true"
              className="pointer-events-none absolute top-1/2 left-1/2 h-[1.5px] w-[18px] -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-muted-foreground sm:hidden"
            />
          )}
        </span>
        <span className={cn('hidden text-caption sm:inline', freezeOk ? 'text-foreground' : 'text-muted-foreground')}>
          {freezeShort}
        </span>
      </Link>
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
  const moreActive = MORE_NAV.some((item) => isActive(route.path, item.to))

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
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-1 px-4 sm:gap-3 sm:px-6 xl:gap-2">
          <Link
            to="/"
            aria-label={t('app.name')}
            className="flex min-h-11 min-w-11 shrink-0 items-center gap-2.5 rounded-md py-1 pr-0 sm:pr-2 xl:pr-0"
          >
            <span
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground"
              aria-hidden="true"
            >
              Қ
            </span>
            <span className="hidden whitespace-nowrap font-semibold lg:inline xl:hidden">{t('app.name')}</span>
          </Link>

          <nav aria-label={t('nav.label')} className="ml-auto hidden shrink-0 items-center gap-0.5 md:flex xl:gap-0">
            {NAV.map((item) => {
              const Icon = item.icon
              const active = isActive(route.path, item.to)
              const label = t(item.key)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                  title={label}
                  className={cn(
                    'flex h-8 items-center gap-2 rounded-md px-1.5 text-sm font-medium whitespace-nowrap xl:px-1 xl:tracking-tight',
                    active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  <Icon className="size-4 xl:hidden" aria-hidden="true" />
                  <span className="hidden xl:inline">{label}</span>
                </Link>
              )
            })}
          </nav>

          <div className="ml-auto flex items-center gap-0.5 sm:gap-1 md:ml-2 xl:ml-0">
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
            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-current={moreActive ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-micro',
                    moreActive || moreOpen ? 'font-semibold text-primary' : 'font-medium text-muted-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-0 h-0.5 w-8 rounded-full bg-primary transition-opacity',
                      moreActive || moreOpen ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <Ellipsis className="size-5" aria-hidden="true" />
                  <span>{t('nav.more')}</span>
                </button>
              </SheetTrigger>
              <SheetContent
                side="bottom"
                closeLabel={t('common.close')}
                className="max-h-[80dvh] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]"
              >
                <SheetHeader className="pr-10 pb-2">
                  <SheetTitle>{t('nav.moreTitle')}</SheetTitle>
                  <SheetDescription className="sr-only">{t('nav.moreLead')}</SheetDescription>
                </SheetHeader>
                <ul className="grid gap-1 px-4 pb-6">
                  {MORE_NAV.map((item) => {
                    const Icon = item.icon
                    const active = isActive(route.path, item.to)
                    return (
                      <li key={item.to}>
                        <Link
                          to={item.to}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setMoreOpen(false)}
                          className={cn(
                            'flex min-h-12 items-center gap-3 rounded-lg px-3 text-base font-medium',
                            active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                          )}
                        >
                          <Icon className="size-5" aria-hidden="true" />
                          {t(item.key)}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </SheetContent>
            </Sheet>
          </li>
        </ul>
      </nav>
    </div>
  )
}