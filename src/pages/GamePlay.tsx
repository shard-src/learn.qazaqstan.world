import { ArrowLeft, Infinity as InfinityIcon, Trophy } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { resolveRounds } from '@/lib/game-config'
import { categoryIds, gameMeta, isGameId } from '@/lib/games'
import { isLevelId, LEVEL_IDS } from '@/lib/levels'
import { finishGame, gameBest, saveEndless, setGameRounds } from '@/lib/store'
import type { LevelId } from '@/lib/types'

interface GameResult {
  score: number
  xp: number
  best: boolean
  /** Итог бесконечного режима: счёт — накопленный объём. */
  endless: boolean
}

/** Партия, на которой достигнут лимит: итог и объём для бесконечного режима. */
interface Party {
  result: GameResult
  volume: number
}

/** Что сделать после подтверждения выхода из бесконечного режима. */
type Leave = { kind: 'exit' } | { kind: 'level'; value: string } | { kind: 'rounds'; value: number }

/** Страница игры: заголовок, выбор уровня и числа раундов, сама игра и итог. */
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
  const rounds = meta ? resolveRounds(meta.id, state.gameRounds[meta.id]) : 0

  const { data, loading, error, retry } = useAsync(async () => {
    if (!meta?.words) return []
    return dataClient.words(categoryIds(course, scope))
  }, [rawId, scope])

  const [round, setRound] = useState(0)
  const [result, setResult] = useState<GameResult | null>(null)
  const [endless, setEndless] = useState(false)
  const [total, setTotal] = useState(0)
  const [live, setLive] = useState(0)
  const [xp, setXp] = useState(0)
  const [limit, setLimit] = useState<Party | null>(null)
  const [leave, setLeave] = useState<Leave | null>(null)
  const liveRef = useRef(0)
  const stayRef = useRef<HTMLButtonElement>(null)

  const reset = useCallback(() => {
    setResult(null)
    setLimit(null)
    setLeave(null)
    setEndless(false)
    setTotal(0)
    setLive(0)
    setXp(0)
    liveRef.current = 0
  }, [])

  // Смена игры или уровня начинает всё заново.
  useEffect(() => {
    reset()
    setRound(0)
  }, [rawId, scope, reset])

  const onScore = useCallback((volume: number) => {
    liveRef.current = volume
    setLive(volume)
  }, [])

  const finish = useCallback(
    (score: number, gain: number, volume: number) => {
      if (!meta) return
      const prev = gameBest(state, meta.id, rounds)
      const best = prev === undefined || (meta.lowerIsBetter ? score < prev : score > prev)
      const party: GameResult = { score, xp: Math.max(0, Math.round(gain)), best, endless: false }
      update((s) => finishGame(s, meta.id, score, gain, Date.now(), { rounds, lowerIsBetter: meta.lowerIsBetter }))
      setXp((n) => n + party.xp)
      if (!endless) {
        // Первый лимит: спрашиваем, уйти с результатом или продолжить без ограничений.
        setLimit({ result: party, volume })
        return
      }
      // Бесконечный режим: объём партий копится, рекорд обновляется после каждой партии.
      const next = total + volume
      setTotal(next)
      update((s) => saveEndless(s, meta.id, next))
      liveRef.current = 0
      setLive(0)
      setRound((n) => n + 1)
    },
    [meta, rounds, state, update, endless, total],
  )

  const continueEndless = () => {
    if (!limit || !meta) return
    setEndless(true)
    setTotal(limit.volume)
    update((s) => saveEndless(s, meta.id, limit.volume))
    liveRef.current = 0
    setLive(0)
    setLimit(null)
    setRound((n) => n + 1)
  }

  const leaveAtLimit = () => {
    if (!limit) return
    setResult(limit.result)
    setLimit(null)
  }

  const again = () => {
    reset()
    setRound((n) => n + 1)
  }

  const applyRounds = (value: number) => {
    if (!meta) return
    update((s) => setGameRounds(s, meta.id, value))
    reset()
    setRound((n) => n + 1)
  }

  // В бесконечном режиме выход и смена настроек спрашивают подтверждения: счёт не должен пропасть.
  const requestExit = () => {
    if (endless && !result) setLeave({ kind: 'exit' })
    else navigate('/games')
  }

  const requestLevel = (value: string) => {
    if (!meta || value === scope) return
    if (endless && !result) setLeave({ kind: 'level', value })
    else navigate('/games/' + meta.id + '/' + value)
  }

  const requestRounds = (value: number) => {
    if (!meta || value === rounds) return
    if (endless && !result) setLeave({ kind: 'rounds', value })
    else applyRounds(value)
  }

  const confirmLeave = () => {
    if (!leave || !meta) return
    const score = total + liveRef.current
    const best = score > (state.games[meta.id]?.endless ?? 0)
    update((s) => saveEndless(s, meta.id, score))
    setLeave(null)
    if (leave.kind === 'exit') setResult({ score, xp, best, endless: true })
    else if (leave.kind === 'level') navigate('/games/' + meta.id + '/' + leave.value)
    else applyRounds(leave.value)
  }

  if (!meta) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h1 className="text-title">{t('games.notFound')}</h1>
          <Button onClick={() => navigate('/games')}>{t('games.toGames')}</Button>
        </div>
      </main>
    )
  }

  const key = meta.id + ':' + scope + ':' + rounds + ':' + round
  const props = { words: data ?? [], lang, rounds, onFinish: finish, onScore }
  let game: React.ReactNode = null
  if (meta.id === 'pairs') game = <PairsGame key={key} {...props} />
  else if (meta.id === 'speed') game = <SpeedGame key={key} {...props} />
  else if (meta.id === 'assemble') game = <AssembleGame key={key} {...props} />
  else if (meta.id === 'endings') game = <EndingsGame key={key} {...props} />
  else if (meta.id === 'sort') game = <SortGame key={key} {...props} />
  else if (meta.id === 'find') game = <FindGame key={key} {...props} />
  else if (meta.id === 'reveal') game = <RevealGame key={key} {...props} />

  const volume = total + live
  const limitScore = limit?.result.score ?? 0

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Button variant="ghost" size="sm" onClick={requestExit}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t('games.exit')}
          </Button>
          <span className="min-w-0 text-sm font-medium">{t('games.name.' + meta.id)}</span>
          {endless ? (
            <Badge variant="secondary">
              <InfinityIcon aria-hidden="true" />
              {t('games.endlessOn')}: {volume} {plural(volume, meta.endlessUnit)}
            </Badge>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Label htmlFor="game-rounds" className="text-caption text-muted-foreground">
              {t('games.rounds')}
            </Label>
            <Select value={String(rounds)} onValueChange={(value) => requestRounds(Number(value))}>
              <SelectTrigger id="game-rounds" className="h-9 w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {meta.rounds.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} {plural(n, meta.roundUnit)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectable ? (
              <>
                <Label htmlFor="game-level" className="text-caption text-muted-foreground">
                  {t('games.level')}
                </Label>
                <Select value={scope} onValueChange={requestLevel}>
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
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6 sm:px-6">
        {error ? (
          <div className="clay flex flex-col items-start gap-4 p-6">
            <h1 className="text-title">{t('games.loadError')}</h1>
            <Button onClick={retry}>{t('common.retry')}</Button>
          </div>
        ) : loading ? (
          <div role="status">
            <span className="sr-only">{t('common.loading')}</span>
            <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />
          </div>
        ) : result ? (
          <section className="clay clay-raised my-auto flex flex-col items-center gap-6 p-6 text-center sm:p-10">
            <div>
              <h1 className="text-title">{t(result.endless ? 'games.resultEndless' : 'games.result')}</h1>
              <p className="mt-1 text-muted-foreground">{t('games.name.' + meta.id)}</p>
            </div>
            <div className="grid w-full max-w-md grid-cols-2 gap-3">
              <StatTile
                className="items-center text-center"
                value={result.score}
                label={plural(result.score, result.endless ? meta.endlessUnit : meta.unit)}
                icon={result.best ? <Trophy className="size-5 text-gold" aria-hidden="true" /> : undefined}
              />
              <StatTile className="items-center text-center" value={'+' + result.xp} label={t('games.xp')} />
            </div>
            {result.best ? <Badge>{t(result.endless ? 'games.endlessNewBest' : 'games.newBest')}</Badge> : null}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button onClick={again}>{t('games.again')}</Button>
              <Button variant="ghost" onClick={() => navigate('/games')}>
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

      {/* Лимит раундов: закрыть можно только выбором кнопки. */}
      <Dialog open={!!limit}>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            stayRef.current?.focus()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('games.limit.title')}</DialogTitle>
            <DialogDescription>
              {t('games.limit.text', { score: limitScore, unit: plural(limitScore, meta.unit) })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={leaveAtLimit}>
              {t('games.limit.leave')}
            </Button>
            <Button ref={stayRef} onClick={continueEndless}>
              {t('games.limit.stay')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Выход из бесконечного режима: закрытие диалога означает «остаться». */}
      <Dialog open={!!leave} onOpenChange={(open) => !open && setLeave(null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('games.leave.title')}</DialogTitle>
            <DialogDescription>{t('games.leave.text', { score: volume, unit: plural(volume, meta.endlessUnit) })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeave(null)}>
              {t('games.leave.no')}
            </Button>
            <Button onClick={confirmLeave}>{t('games.leave.yes')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
