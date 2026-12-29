import '@/i18n/grammar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { GrammarArticle } from '@/components/grammar/GrammarArticle'
import { GrammarList } from '@/components/grammar/GrammarList'
import { categoriesForGrammar, filterGrammar, neighboursOf } from '@/components/grammar/list'
import { scrollToTop, scrollToY } from '@/lib/scroll'
import type { LevelId } from '@/lib/types'

const NO_NEIGHBOURS = { prev: null, next: null }

/** Страница «Грамматика»: список разделов или текст выбранного раздела. */
export function GrammarPage({ onRouteScrollHandled }: { onRouteScrollHandled?: (path: string) => void }) {
  const course = useCourse()
  const route = useRoute()
  const { lang, t, plural } = useI18n()
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<LevelId | 'all'>('all')

  const requested = route.segments[1] ?? null
  const index = requested ? course.grammar.findIndex((g) => g.id === requested) : -1
  const selected = index >= 0 ? course.grammar[index] : null
  const selectedId = selected ? selected.id : null

  const sections = useMemo(
    () => filterGrammar(course.grammar, query, lang, level),
    [course.grammar, query, lang, level],
  )
  const categories = useMemo(
    () => (selected ? categoriesForGrammar(course.categories, selected.id) : []),
    [course.categories, selected],
  )
  const neighbours = useMemo(
    () => (selected ? neighboursOf(course.grammar, selected.id) : NO_NEIGHBOURS),
    [course.grammar, selected],
  )

  // Список и статья — разные экраны: при переходе к статье прокручивает эффект маршрута App
  // (один вызов на переход), а при возврате — карточку раздела, который только что читали.
  const articleRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const prevSelected = useRef<string | null>(selectedId)
  useEffect(() => {
    const prev = prevSelected.current
    if (prev === selectedId) return
    prevSelected.current = selectedId
    if (selectedId) {
      articleRef.current?.focus({ preventScroll: true })
    } else if (prev) {
      listRef.current?.focus({ preventScroll: true })
      const card = document.getElementById('grammar-' + prev)
      if (card) {
        const rect = card.getBoundingClientRect()
        // Центр карточки — в центр вьюпорта (block: 'center' смещается на scroll-padding-top шапки).
        const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2
        scrollToY(Math.max(0, top))
      } else {
        scrollToTop()
      }
      // Возврат к списку уже прокручен: родительский эффект маршрута не должен сбрасывать прокрутку.
      onRouteScrollHandled?.(route.path)
    }
  }, [selectedId, onRouteScrollHandled])

  // Заменяем запись «раздел» на список, чтобы кнопка «Назад» в браузере не возвращала в статью.
  const backToList = () => navigate('/grammar', true)

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('grammar.title')}</h1>
        <p className="mt-1 text-muted-foreground">{plural(course.grammar.length, 'grammar.lead')}</p>
      </header>

      {selected ? (
        <section ref={articleRef} tabIndex={-1} aria-label={t('grammar.articleLabel')} className="outline-none">
          <GrammarArticle
            section={selected}
            number={index + 1}
            categories={categories}
            prev={neighbours.prev}
            next={neighbours.next}
            onBack={backToList}
          />
        </section>
      ) : (
        <div ref={listRef} tabIndex={-1} className="outline-none">
          <GrammarList
            sections={sections}
            all={course.grammar}
            categories={course.categories}
            query={query}
            onQueryChange={setQuery}
            level={level}
            onLevelChange={setLevel}
            onReset={() => {
              setQuery('')
              setLevel('all')
            }}
          />
        </div>
      )}
    </div>
  )
}
