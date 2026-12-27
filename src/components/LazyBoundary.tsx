import { Component, type ErrorInfo, type ReactNode } from 'react'

interface LazyBoundaryProps {
  children: ReactNode
  /** Тихий фолбэк: по умолчанию ничего не рендерим. */
  fallback?: ReactNode
  /** Вызывается один раз при ошибке загрузки чанка или рендера поддерева. */
  onError?: () => void
}

interface LazyBoundaryState {
  failed: boolean
}

/**
 * Локальная граница ошибок для ленивых поддеревьев (меню, шторка, напоминания):
 * сбой загрузки чанка или рендера не должен ронять приложение до корневого ErrorBoundary —
 * поддерево тихо заменяется фолбэком (по умолчанию ничем), остальное приложение работает.
 */
export class LazyBoundary extends Component<LazyBoundaryProps, LazyBoundaryState> {
  state: LazyBoundaryState = { failed: false }

  static getDerivedStateFromError(): LazyBoundaryState {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.props.onError?.()
  }

  render(): ReactNode {
    if (this.state.failed) return this.props.fallback ?? null
    return this.props.children
  }
}
