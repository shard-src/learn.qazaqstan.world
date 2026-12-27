import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { Button } from '@/components/ui/button'
import { isLevelId } from '@/lib/levels'

/**
 * Пустое состояние игры: для выбранного уровня не хватило слов.
 * Объясняет причину и даёт действие: перейти на все уровни или к списку игр.
 */
export function GameEmpty({ gameId }: { gameId?: string }) {
  const { t } = useI18n()
  const route = useRoute()
  const scoped = !!gameId && isLevelId(route.segments[2] ?? '')
  return (
    <section className="clay flex flex-col items-start gap-4 p-6">
      <div className="min-w-0">
        <h2 className="text-heading">{t('games.noWords')}</h2>
        <p className="mt-1 max-w-[70ch] text-muted-foreground">{t('games.noWordsHint')}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        {scoped ? (
          <Button onClick={() => navigate('/games/' + gameId + '/all')}>{t('games.allLevels')}</Button>
        ) : null}
        <Button variant={scoped ? 'outline' : 'default'} onClick={() => navigate('/games')}>
          {t('games.toGames')}
        </Button>
      </div>
    </section>
  )
}
