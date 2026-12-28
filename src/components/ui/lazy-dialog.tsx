import {
  Suspense,
  lazy,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react'
import { translate } from '@/app/i18n'
import { LazyBoundary } from '@/components/LazyBoundary'
import { DialogPartsContext } from './dialog-context'
import type * as DialogUI from './dialog'

type DialogProps = ComponentProps<typeof DialogUI.Dialog>
type DialogRuntimeComponent = ComponentType<DialogProps>

/** Длительность анимации закрытия слоя (--dur-base 200 мс) с запасом: диалог не исчезает раньше. */
const CLOSE_ANIMATION_MS = 320

let runtimePromise: Promise<DialogRuntimeComponent> | null = null
// Загруженный чанк рантайма: тёплое открытие монтирует его напрямую, без Suspense,
// поэтому индикатор загрузки не мелькает даже на один кадр.
let runtimeComponent: DialogRuntimeComponent | null = null

function requestDialogRuntime(): Promise<DialogRuntimeComponent> {
  if (!runtimePromise) {
    runtimePromise = import('./dialog-runtime')
      .then((module) => {
        runtimeComponent = module.default
        return module.default
      })
      .catch((error: unknown) => {
        // Неудачную попытку не кэшируем: следующее открытие попробует загрузить чанк снова.
        runtimePromise = null
        throw error
      })
  }
  return runtimePromise
}

/** Заранее грузит чанк Radix Dialog при наведении, фокусе или касании кнопки-триггера. */
export function preloadDialog(): void {
  // Ошибку загрузки обработает локальная граница при открытии; здесь глушим unhandled rejection.
  void requestDialogRuntime().catch(() => null)
}

/** Подпись индикатора на языке интерфейса: диалог монтируется и вне I18nProvider (ErrorBoundary). */
function loadingLabel(): string {
  const lang = typeof document !== 'undefined' && document.documentElement.getAttribute('lang') === 'en' ? 'en' : 'ru'
  return translate(lang, 'common.loading')
}

/**
 * Минимальный индикатор загрузки ленивого чанка: неблокирующая плашка под шапкой (63 px),
 * не перехватывает фокус, не сдвигает макет, не мешает нажимать элементы под ней,
 * уважает prefers-reduced-motion и читается скринридером как status.
 */
export function LazyLoadingStatus() {
  return (
    <div
      role="status"
      data-slot="lazy-loading"
      className="pointer-events-none fixed inset-x-0 top-16 z-30 flex justify-center px-4"
    >
      <span className="clay flex items-center gap-2 rounded-full px-3 py-2 text-caption text-muted-foreground">
        <span
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent text-primary motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span className="sr-only">{loadingLabel()}</span>
      </span>
    </div>
  )
}

interface LazyDialogProps extends DialogProps {
  /** Сбой загрузки чанка: диалог закрывается, приложение продолжает работать. */
  onLoadError?: () => void
}

/**
 * Лёгкая замена Dialog из ui/dialog.tsx: тяжёлый Radix Dialog грузится отдельным чанком
 * при первом открытии разворачиваемого элемента и монтируется только тогда, когда нужен.
 */
export function Dialog({ open, onOpenChange, children, onLoadError, ...props }: LazyDialogProps) {
  // Монтируем Radix после первого открытия; после закрытия оставляем на время анимации закрытия.
  const [mounted, setMounted] = useState(false)
  // Номер попытки загрузки: после сбоя новый lazy не переиспользует закэшированную ошибку.
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  // Способ рендера фиксируется на цикл открытия: если чанк уже прогрет — напрямую, иначе через
  // Suspense с индикатором; пока диалог открыт, ветка не меняется (иначе содержимое перемонтировалось бы).
  const directRef = useRef<boolean | null>(null)

  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    if (!mounted) return
    const timer = window.setTimeout(() => {
      directRef.current = null
      setMounted(false)
    }, CLOSE_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [open, mounted])

  // После сбоя и закрытия следующее открытие снова пробует загрузить чанк.
  useEffect(() => {
    if (!open && failed) setFailed(false)
  }, [open, failed])

  const Runtime = useMemo(
    () => lazy(async () => ({ default: await requestDialogRuntime() })),
    [attempt],
  )

  function handleLoadError() {
    directRef.current = null
    setFailed(true)
    setMounted(false)
    setAttempt((value) => value + 1)
    onOpenChange?.(false)
    onLoadError?.()
  }

  if (open && !failed && directRef.current === null) {
    directRef.current = runtimeComponent !== null
  }

  if (!(mounted || open) || failed) return null

  const LoadedRuntime = directRef.current ? runtimeComponent : null

  return (
    <LazyBoundary key={attempt} fallback={null} onError={handleLoadError}>
      {LoadedRuntime ? (
        <LoadedRuntime open={open} onOpenChange={onOpenChange} {...props}>
          {children}
        </LoadedRuntime>
      ) : (
        <Suspense fallback={<LazyLoadingStatus />}>
          <Runtime open={open} onOpenChange={onOpenChange} {...props}>
            {children}
          </Runtime>
        </Suspense>
      )}
    </LazyBoundary>
  )
}

function useDialogParts() {
  const parts = useContext(DialogPartsContext)
  if (!parts) throw new Error('ui/dialog: тяжёлый чанк диалога не смонтирован')
  return parts
}

export function DialogTrigger(props: ComponentProps<typeof DialogUI.DialogTrigger>) {
  const { DialogTrigger: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogPortal(props: ComponentProps<typeof DialogUI.DialogPortal>) {
  const { DialogPortal: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogClose(props: ComponentProps<typeof DialogUI.DialogClose>) {
  const { DialogClose: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogOverlay(props: ComponentProps<typeof DialogUI.DialogOverlay>) {
  const { DialogOverlay: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogContent(props: ComponentProps<typeof DialogUI.DialogContent>) {
  const { DialogContent: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogHeader(props: ComponentProps<typeof DialogUI.DialogHeader>) {
  const { DialogHeader: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogFooter(props: ComponentProps<typeof DialogUI.DialogFooter>) {
  const { DialogFooter: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogTitle(props: ComponentProps<typeof DialogUI.DialogTitle>) {
  const { DialogTitle: Part } = useDialogParts()
  return <Part {...props} />
}

export function DialogDescription(props: ComponentProps<typeof DialogUI.DialogDescription>) {
  const { DialogDescription: Part } = useDialogParts()
  return <Part {...props} />
}
