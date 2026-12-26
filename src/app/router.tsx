import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react'

export interface Route {
  /** Путь без решётки, например «/lesson/greetings/2». */
  path: string
  segments: string[]
}

function readHash(): string {
  const raw = window.location.hash.replace(/^#/, '').split('?')[0]
  return raw.startsWith('/') ? raw : '/' + raw
}

/** Сегмент адреса: битая последовательность %XX не должна ронять приложение. */
function decode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function parse(path: string): Route {
  return { path, segments: path.split('/').filter(Boolean).map(decode) }
}

function normalize(to: string): string {
  return to.startsWith('/') ? to : '/' + to
}

const RouterContext = createContext<Route>({ path: '/', segments: [] })

/** Маршрутизация по решётке: работает на GitHub Pages без серверной настройки. */
export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(readHash)
  useEffect(() => {
    const on = () => setPath(readHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const route = useMemo(() => parse(path), [path])
  return <RouterContext.Provider value={route}>{children}</RouterContext.Provider>
}

export function useRoute(): Route {
  return useContext(RouterContext)
}

/** Перейти по адресу внутри приложения. */
export function navigate(to: string, replace = false): void {
  const target = '#' + normalize(to)
  if (!replace) {
    window.location.hash = target
    return
  }
  window.history.replaceState(null, '', target)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }

export function Link({ to, children, ...props }: LinkProps) {
  return (
    <a href={'#' + normalize(to)} {...props}>
      {children}
    </a>
  )
}