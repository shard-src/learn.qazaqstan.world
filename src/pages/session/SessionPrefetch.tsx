import { useEffect, useMemo } from 'react'
import { useCourse } from '@/app/data'
import { useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { startSessionPreload } from './preload'
import { hashQuery, specFromRoute } from './spec'

/**
 * Ранняя загрузка данных занятия: стартует, как только маршрут занятия разрешён, —
 * одновременно с запросом чанка Session, не дожидаясь его выполнения. Загрузчик Session
 * подключается к тем же запросам dataClient по ключу кэша, повторных запросов нет.
 */
export function SessionPrefetch({ kind }: { kind: 'lesson' | 'practice' }) {
  const route = useRoute()
  const course = useCourse()
  const { state } = useStore()
  const spec = useMemo(
    () => specFromRoute(kind, route.segments, course, kind === 'practice' ? hashQuery() : ''),
    [kind, route.segments, course],
  )
  const level = state.level
  useEffect(() => {
    const preload = startSessionPreload(course, spec, level)
    return () => preload.release()
  }, [course, spec, level])
  return null
}
