import { ArrowLeft, Trophy } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { StatTile } from '@/components/StatTile'
import { AssembleGame } from '@/components/games/AssembleGame'
import { EndingsGame } from '@/components/games/EndingsGame'
import { FindGame } from '@/components/games/FindGame'
import { PairsGame } from '@/components/games/PairsGame'
import { RevealGame } from '@/components/games/RevealGame'
import { SortGame } from '@/components/games/SortGame'
import { SpeedGame } from '@/components/games/SpeedGame'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { categoryIds, gameMeta, isGameId } from '@/lib/games'
import { isLevelId, LEVEL_IDS } from '@/lib/levels'
import { finishGame } from '@/lib/store'
import type { LevelId } from '@/lib/types'

interface GameResult {
  score: number
  xp: number
  best: boolean
}

/** Страница игры: заголовок, выбор уровня, сама игра и итог. */
export function GamePlayPage() {
  const route = useRoute()
  const course = useCourse()
  const { state, update } = useStore()
  const { lang, t, plural } = useI18n()

  const rawId = route.segments[1] ?? ''
  const meta = isGameId(rawId) ? gameMeta(rawId) : undefined
  const rawLevel = route.segments[2] ?? ''
  // Сортировка сравнивает уровни, поэтому всегда берёт все темы.
  const scope: LevelId | 'all' = rawId === 'sort' ? 'all' : isLevelId(rawLevel) ? rawLevel : (state.level ?? 'all')
  const selectable = !!meta?.words && rawId !== 'sort'

  const { data, loading, error, retry } = useAsync(async () => {
    if (!meta?.words) return []
    return dataClient.words(categoryIds(course, scope))
  }, [rawId, scope])

  const [round, setRound] = useState(0)
  const [result, setResult] = useState<GameResult | null>(null)

  useEffect(() => {
    setResult(null)
    setRound(0)
  }, [rawId, scope])

  const finish = useCallback(
    (score: number, xp: number) => {
      if (!meta) return
      const prev = state.games[meta.id]?.best
      const best = prev === undefined || (meta.lowerIsBetter ? score < prev : score > prev)
      update((s) => finishGame(s, meta.id, score, xp, Date.now(), meta.lowerIsBetter))
      setResult({ score, xp, best })
    },
    [meta, state.games, update],
  )

  const exit = () => navigate('/games')

  if (!meta) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h1 className="text-title">{t('games.notFound')}</h1>
          <Button onClick={exit}>{t('games.toGames')}</Button>
        </div>
      </main>
    )
  }

  const key = meta.id + ':' + scope + ':' + round
  const props = { words: data ?? [], lang, onFinish: finish }
  let game: React.ReactNode = null
  if (meta.id === 'pairs') game = <PairsGame key={key} {...props} />
  else if (meta.id === 'speed') game = <SpeedGame key={key} {...props} />
  else if (meta.id === 'assemble') game = <AssembleGame key={key} {...props} />
  else if (meta.id === 'endings') game = <EndingsGame key={key} {...props} />
  else if (meta.id === 'sort') game = <SortGame key={key} {...props} />
  else if (meta.id === 'find') game = <FindGame key={key} {...props} />
  else if (meta.id === 'reveal') game = <RevealGame key={key} {...props} />

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Button variant="ghost" size="sm" onClick={exit}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t('games.exit')}
          </Button>
          <span className="min-w-0 text-sm font-medium">{t('games.name.' + meta.id)}</span>
          {selectable ? (
            <div className="ml-auto flex items-center gap-2">
              <Label htmlFor="game-level" className="text-caption text-muted-foreground">
                {t('games.level')}
              </Label>
              <Select value={scope} onValueChange={(value) => navigate('/games/' + meta.id + '/' + value)}>
                <SelectTrigger id="game-level" className="h-9 w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('games.allLevels')}</SelectItem>
                  {LEVEL_IDS.map((id) => (
                    <SelectItem key={id} value={id}>
                      {id.toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6 sm:px-6">
        {error ? (
          <div className="clay flex flex-col items-start gap-4 p-6">
            <h1 className="text-title">{t('games.loadError')}</h1>
            <Button onClick={retry}>{t('common.retry')}</Button>
          </div>
        ) : loading ? (
          <Skeleton className="h-72 w-full rounded-xl" />
        ) : result ? (
          <section className="clay clay-raised my-auto flex flex-col items-center gap-6 p-6 text-center sm:p-10">
            <div>
              <h1 className="text-title">{t('games.result')}</h1>
              <p className="mt-1 text-muted-foreground">{t('games.name.' + meta.id)}</p>
            </div>
            <div className="grid w-full max-w-md grid-cols-2 gap-3">
              <StatTile
                className="items-center text-center"
                value={result.score}
                label={plural(result.score, meta.unit)}
                icon={result.best ? <Trophy className="size-5 text-gold" aria-hidden="true" /> : undefined}
              />
              <StatTile className="items-center text-center" value={'+' + result.xp} label={t('games.xp')} />
            </div>
            {result.best ? <Badge>{t('games.newBest')}</Badge> : null}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                onClick={() => {
                  setResult(null)
                  setRound((n) => n + 1)
                }}
              >
                {t('games.again')}
              </Button>
              <Button variant="ghost" onClick={exit}>
                {t('games.toGames')}
              </Button>
            </div>
          </section>
        ) : meta.words && (data?.length ?? 0) < 4 ? (
          <p className="text-muted-foreground">{t('games.noWords')}</p>
        ) : (
          game
        )}
      </main>
    </div>
  )
}
