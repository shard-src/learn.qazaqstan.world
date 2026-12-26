import { Eye, Grid2x2, Puzzle, Search, Shapes, Timer, WholeWord, type LucideIcon } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { GAMES, type GameId } from '@/lib/games'

const ICONS: Record<GameId, LucideIcon> = {
  pairs: Grid2x2,
  speed: Timer,
  assemble: Puzzle,
  endings: WholeWord,
  sort: Shapes,
  find: Search,
  reveal: Eye,
}

/** Страница «Игры»: список игр с рекордом. */
export function GamesPage() {
  const { t, plural } = useI18n()
  const { state } = useStore()

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('games.title')}</h1>
        <p className="mt-1 max-w-[70ch] text-muted-foreground">{t('games.lead')}</p>
      </header>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {GAMES.map((game) => {
          const Icon = ICONS[game.id]
          const record = state.games[game.id]
          return (
            <li key={game.id}>
              <article className="clay flex h-full flex-col gap-4 p-4">
                <div className="flex items-start gap-3">
                  <span
                    className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
                    aria-hidden="true"
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-heading">{t('games.name.' + game.id)}</h2>
                    <p className="mt-1 text-caption text-muted-foreground">{t('games.desc.' + game.id)}</p>
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between gap-3">
                  <span className="num text-caption text-muted-foreground">
                    {t('games.best')}: {record ? record.best + ' ' + plural(record.best, game.unit) : '—'}
                  </span>
                  <Button size="sm" asChild>
                    <Link to={'/games/' + game.id}>{t('games.play')}</Link>
                  </Button>
                </div>
              </article>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
