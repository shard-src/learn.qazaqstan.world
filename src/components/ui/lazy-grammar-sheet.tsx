import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react'
import { LazyBoundary } from '@/components/LazyBoundary'
import { LazyLoadingStatus } from './lazy-dialog'
import type { GrammarSheet as GrammarSheetType } from '@/components/GrammarSheet'

type GrammarSheetProps = ComponentProps<typeof GrammarSheetType>

/** Длительность анимации закрытия шторки (--dur-base 200 мс) с запасом. */
const CLOSE_ANIMATION_MS = 320

let sheetPromise: Promise<ComponentType<GrammarSheetProps>> | null = null
// Загруженный чанк шторки: тёплое открытие монтирует его напрямую, без Suspense,
// поэтому индикатор загрузки не мелькает даже на один кадр.
let sheetComponent: ComponentType<GrammarSheetProps> | null = null

function requestGrammarSheet(): Promise<ComponentType<GrammarSheetProps>> {
  if (!sheetPromise) {
    sheetPromise = import('@/components/GrammarSheet')
      .then((module) => {
        sheetComponent = module.GrammarSheet
        return module.GrammarSheet
      })
      .catch((error: unknown) => {
        // Неудачную попытку не кэшируем: следующее открытие попробует загрузить чанк снова.
        sheetPromise = null
        throw error
      })
  }
  return sheetPromise
}

/** Заранее грузит чанк шторки грамматики при наведении, фокусе или касании триггера. */
export function preloadGrammarSheet(): void {
  // Ошибку загрузки обработает локальная граница при открытии; здесь глушим unhandled rejection.
  void requestGrammarSheet().catch(() => null)
}

/**
 * Лёгкая обёртка шторки грамматики: тяжёлый модуль (Radix Sheet, Markdown, ScrollArea)
 * грузится отдельным чанком при первом открытии, когда grammarId не null, и остаётся
 * смонтированным на время анимации закрытия.
 */
export function LazyGrammarSheet({ grammarId, onClose }: { grammarId: string | null; onClose: () => void }) {
  const [mounted, setMounted] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  // Способ рендера фиксируется на цикл открытия: прогретый чанк монтируется напрямую, без
  // Suspense; пока шторка открыта, ветка не меняется, чтобы содержимое не перемонтировалось.
  const directRef = useRef<boolean | null>(null)

  useEffect(() => {
    if (grammarId) {
      setMounted(true)
      return
    }
    if (!mounted) return
    const timer = window.setTimeout(() => {
      directRef.current = null
      setMounted(false)
    }, CLOSE_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [grammarId, mounted])

  // После сбоя и закрытия следующее открытие снова пробует загрузить чанк.
  useEffect(() => {
    if (!grammarId && failed) setFailed(false)
  }, [grammarId, failed])

  const Sheet = useMemo(
    () => lazy(async () => ({ default: await requestGrammarSheet() })),
    [attempt],
  )

  function handleLoadError() {
    directRef.current = null
    setFailed(true)
    setMounted(false)
    setAttempt((value) => value + 1)
    onClose()
  }

  if (grammarId && !failed && directRef.current === null) {
    directRef.current = sheetComponent !== null
  }

  if (!(mounted || grammarId) || failed) return null

  const LoadedSheet = directRef.current ? sheetComponent : null

  return (
    <LazyBoundary key={attempt} fallback={null} onError={handleLoadError}>
      {LoadedSheet ? (
        <LoadedSheet grammarId={grammarId} onClose={onClose} />
      ) : (
        <Suspense fallback={<LazyLoadingStatus />}>
          <Sheet grammarId={grammarId} onClose={onClose} />
        </Suspense>
      )}
    </LazyBoundary>
  )
}
