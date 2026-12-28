// Ленивая загрузка черновиков для главной: draft.ts и draft-routing.ts не нужны в главном чанке.
// Предзагрузка стартует в main.tsx параллельно с загрузкой данных курса; если чанк уже готов
// к первому рендеру главной, черновики читаются синхронно и кнопка «Продолжить» не меняется после отрисовки.
type DraftModule = typeof import('./draft')
type DraftRoutingModule = typeof import('./draft-routing')

export interface CourseDrafts {
  draft: ReturnType<DraftModule['readDraft']>
  quickDraft: ReturnType<DraftRoutingModule['readQuickDraft']>
  position: DraftModule['draftPosition']
}

let loaded: { draft: DraftModule; routing: DraftRoutingModule } | null = null
let pending: Promise<void> | null = null

/**
 * Начинает загрузку чанков черновика (один раз на страницу).
 * Промис никогда не отклоняется: сбой чанка означает лишь «черновиков нет» —
 * главная показывает стабильное состояние без unhandled rejection.
 */
export function preloadDraftModules(): Promise<void> {
  if (!loaded && !pending) {
    pending = Promise.all([import('./draft'), import('./draft-routing')])
      .then(([draft, routing]) => {
        // Сбой чанка мог быть погашен автоперезагрузкой (chunk-reload): тогда импорт
        // возвращает undefined — пустые модули не сохраняем, черновиков просто нет.
        if (!draft || !routing) return
        loaded = { draft, routing }
      })
      .catch(() => {
        // Чанк не загрузился: черновики недоступны, приложение продолжает работать.
      })
  }
  return pending ?? Promise.resolve()
}

/** Черновики главной, если модули уже загружены; иначе null. */
export function readCourseDrafts(): CourseDrafts | null {
  if (!loaded) return null
  return {
    draft: loaded.draft.readDraft(),
    quickDraft: loaded.routing.readQuickDraft(),
    position: loaded.draft.draftPosition,
  }
}
