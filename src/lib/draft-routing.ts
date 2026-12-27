// Черновик «Тренировки дня» хранится в отдельном ключе: короткая тренировка не должна
// вытеснять черновик незавершённого урока или обычной тренировки из общего ключа
// kazakh-trainer-draft-v1. Маршрутизация по spec: занятия режима 'quick' читают, пишут
// и очищают свой ключ, остальные занятия работают с общим ключом без изменений.
import {
  DRAFT_KEY,
  clearDraft,
  clearDraftForSpec,
  readDraft,
  saveDraft,
  type DraftSpec,
  type SessionDraft,
} from './draft'

/** Ключ черновика «Тренировки дня»: отдельный от общего ключа уроков и обычных тренировок. */
export const QUICK_DRAFT_KEY = 'kazakh-trainer-draft-quick-v1'

type DraftStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function defaultStorage(): DraftStorage | null {
  try {
    const store = typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') return null
    if (typeof store.removeItem !== 'function') return null
    return store
  } catch {
    return null
  }
}

/** Хранилище с подменой ключа черновика: функции draft.ts работают с выбранным ключом. */
function keyedStorage(key: string, storage?: DraftStorage | null): DraftStorage | null {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return null
  const swap = (k: string): string => (k === DRAFT_KEY ? key : k)
  return {
    getItem: (k) => store.getItem(swap(k)),
    setItem: (k, v) => store.setItem(swap(k), v),
    removeItem: (k) => store.removeItem(swap(k)),
  }
}

/** Режим «Тренировка дня»: у него отдельный ключ черновика. */
export function isQuickSpec(spec: DraftSpec): boolean {
  return spec.kind === 'practice' && spec.mode === 'quick'
}

/** Ключ хранилища, в котором живёт черновик этого занятия. */
export function draftKeyFor(spec: DraftSpec): string {
  return isQuickSpec(spec) ? QUICK_DRAFT_KEY : DRAFT_KEY
}

/** Черновик тренировки дня из её ключа; null — нет, битый или просроченный. */
export function readQuickDraft(now: number = Date.now(), storage?: DraftStorage | null): SessionDraft | null {
  const store = keyedStorage(QUICK_DRAFT_KEY, storage)
  return store ? readDraft(now, store) : null
}

/** Черновик занятия: «Тренировка дня» читает свой ключ, остальные — общий ключ черновика. */
export function readDraftFor(spec: DraftSpec, now: number = Date.now(), storage?: DraftStorage | null): SessionDraft | null {
  if (isQuickSpec(spec)) return readQuickDraft(now, storage)
  if (storage === undefined) return readDraft(now)
  return storage === null ? null : readDraft(now, storage)
}

/**
 * Сохраняет черновик в ключ своего занятия с тем же слиянием и меткой вкладки, что и draft.ts:
 * «Тренировка дня» — в отдельный ключ, остальные занятия — в общий ключ.
 */
export function saveDraftFor(draft: SessionDraft, storage?: DraftStorage | null): boolean {
  if (isQuickSpec(draft.spec)) {
    const store = keyedStorage(QUICK_DRAFT_KEY, storage)
    return store ? saveDraft(draft, store) : false
  }
  if (storage === undefined) return saveDraft(draft)
  return storage === null ? false : saveDraft(draft, storage)
}

/**
 * «Начать заново»: удаляет черновик этого занятия, если он записан этой вкладкой (или без метки).
 * Черновик другого занятия в другом ключе не трогается.
 */
export function clearDraftFor(spec: DraftSpec, storage?: DraftStorage | null): boolean {
  if (isQuickSpec(spec)) {
    const store = keyedStorage(QUICK_DRAFT_KEY, storage)
    return store ? clearDraft(store) : false
  }
  if (storage === undefined) return clearDraft()
  return storage === null ? false : clearDraft(storage)
}

/**
 * Завершение занятия: удаляет черновик только этого занятия в его ключе, независимо от того,
 * какая вкладка его записала. Черновик другого занятия (например, урока во время тренировки дня)
 * остаётся на месте.
 */
export function clearFinishedDraftFor(spec: DraftSpec, storage?: DraftStorage | null): boolean {
  if (isQuickSpec(spec)) {
    const store = keyedStorage(QUICK_DRAFT_KEY, storage)
    return store ? clearDraftForSpec(spec, store) : false
  }
  if (storage === undefined) return clearDraftForSpec(spec)
  return storage === null ? false : clearDraftForSpec(spec, storage)
}
