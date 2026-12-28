import '@/i18n/games'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { useStore } from '@/app/store'
import { GAME_ICONS } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { GAMES, gameRecord } from '@/lib/games'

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
          const Icon = GAME_ICONS[game.id]
          const best = gameRecord(game, state.games[game.id])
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
                <div className="mt-auto flex items-end justify-between gap-3">
                  <dl className="flex min-w-0 flex-wrap gap-x-2 text-caption text-muted-foreground">
                    <dt>{t('games.best')}</dt>
                    <dd className="num text-foreground">
                      {best === null ? '—' : best + ' ' + plural(best, game.endlessUnit)}
                    </dd>
                  </dl>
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
