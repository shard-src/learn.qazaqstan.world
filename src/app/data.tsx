import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { createDataClient, type DataClient } from '@/lib/data'
import type { Course } from '@/lib/types'

declare global {
  interface Window {
    /**
     * Ранний fetch data/course.json из index.html: стартует ещё до загрузки JS-бандла.
     * При сбое (ещё до подписки приложения) отдаёт null, чтобы не было unhandled rejection.
     */
    __coursePrefetch?: Promise<Response | null>
  }
}

/**
 * Один клиент данных на приложение: запросы кэшируются в нём.
 * course.json берётся из ранней загрузки index.html (если она есть и удалась):
 * это убирает лишний RTT до появления первого экрана. Ответ одноразовый — после
 * использования ссылка очищается, чтобы повторный запрос (retry) шёл заново.
 */
export const dataClient: DataClient = createDataClient({
  fetch: (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const preloaded = typeof window !== 'undefined' ? window.__coursePrefetch : undefined
    if (preloaded && url.endsWith('data/course.json')) {
      window.__coursePrefetch = undefined
      return preloaded.then(
        (res) => (res && res.ok && !res.bodyUsed ? res : globalThis.fetch(input, init)),
        () => globalThis.fetch(input, init),
      )
    }
    return globalThis.fetch(input, init)
  },
})

interface DataValue {
  course: Course
  client: DataClient
}

const DataContext = createContext<DataValue | null>(null)

type Status = 'loading' | 'ready' | 'error'

/** Загружает описание курса; без него страницы не рисуются. */
export function DataProvider({ children, fallback }: { children: ReactNode; fallback: (status: Status, retry: () => void) => ReactNode }) {
  const [course, setCourse] = useState<Course | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setStatus('loading')
    dataClient.course(controller.signal).then(
      (c) => {
        if (!alive) return
        setCourse(c)
        setStatus('ready')
      },
      () => {
        if (alive && !controller.signal.aborted) setStatus('error')
      },
    )
    return () => {
      alive = false
      controller.abort()
    }
  }, [attempt])

  if (status !== 'ready' || !course) return <>{fallback(status, retry)}</>
  return <DataContext.Provider value={{ course, client: dataClient }}>{children}</DataContext.Provider>
}

export function useCourse(): Course {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useCourse вызван вне DataProvider')
  return ctx.course
}

export interface AsyncState<T> {
  data: T | null
  loading: boolean
  error: boolean
  retry: () => void
}

/**
 * Загрузка данных по требованию. `deps` определяет, когда запрос повторяется;
 * `load` читается из замыкания на момент запуска и получает AbortSignal:
 * при размонтировании или смене `deps` запрос отменяется, а состояние не обновляется.
 */
export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: false, retry: () => {} })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setState((s) => ({ ...s, loading: true, error: false }))
    load(controller.signal).then(
      (data) => {
        if (alive) setState({ data, loading: false, error: false, retry })
      },
      () => {
        if (alive && !controller.signal.aborted) setState({ data: null, loading: false, error: true, retry })
      },
    )
    return () => {
      alive = false
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt])

  return state
}
