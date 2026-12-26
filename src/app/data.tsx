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

/** Один клиент данных на приложение: запросы кэшируются в нём. */
export const dataClient: DataClient = createDataClient()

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
    let alive = true
    setStatus('loading')
    dataClient.course().then(
      (c) => {
        if (!alive) return
        setCourse(c)
        setStatus('ready')
      },
      () => {
        if (alive) setStatus('error')
      },
    )
    return () => {
      alive = false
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
 * `load` читается из замыкания на момент запуска.
 */
export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: false, retry: () => {} })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: false }))
    load().then(
      (data) => {
        if (alive) setState({ data, loading: false, error: false, retry })
      },
      () => {
        if (alive) setState({ data: null, loading: false, error: true, retry })
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt])

  return state
}