import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react'
import { LazyBoundary } from '@/components/LazyBoundary'
import type { GrammarSheet as GrammarSheetType } from '@/components/GrammarSheet'

type GrammarSheetProps = ComponentProps<typeof GrammarSheetType>

/** Длительность анимации закрытия шторки (--dur-base 200 мс) с запасом. */
const CLOSE_ANIMATION_MS = 320

let sheetPromise: Promise<ComponentType<GrammarSheetProps>> | null = null

function requestGrammarSheet(): Promise<ComponentType<GrammarSheetProps>> {
  if (!sheetPromise) {
    sheetPromise = import('@/components/GrammarSheet')
      .then((module) => module.GrammarSheet)
      .catch((error: unknown) => {
        // Неудачную попытку не кэшируем: следующее открытие попробует загрузить чанк снова.
        sheetPromise = null
        throw error
      })
  }
  return sheetPromise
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

  useEffect(() => {
    if (grammarId) {
      setMounted(true)
      return
    }
    if (!mounted) return
    const timer = window.setTimeout(() => setMounted(false), CLOSE_ANIMATION_MS)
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
    setFailed(true)
    setMounted(false)
    setAttempt((value) => value + 1)
    onClose()
  }

  if (!(mounted || grammarId) || failed) return null

  return (
    <LazyBoundary key={attempt} fallback={null} onError={handleLoadError}>
      <Suspense fallback={null}>
        <Sheet grammarId={grammarId} onClose={onClose} />
      </Suspense>
    </LazyBoundary>
  )
}
