import { useEffect, useMemo, useRef, useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { GrammarArticle } from '@/components/grammar/GrammarArticle'
import { GrammarList } from '@/components/grammar/GrammarList'
import { categoriesForGrammar, filterGrammar } from '@/components/grammar/list'
import type { LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Страница «Грамматика»: список разделов и текст выбранного раздела. */
export function GrammarPage() {
  const course = useCourse()
  const route = useRoute()
  const { lang, t, plural } = useI18n()
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<LevelId | 'all'>('all')

  const requested = route.segments[1] ?? null
  const selected = requested ? (course.grammar.find((g) => g.id === requested) ?? null) : null
  const selectedId = selected ? selected.id : null

  const sections = useMemo(
    () => filterGrammar(course.grammar, query, lang, level),
    [course.grammar, query, lang, level],
  )
  const categories = useMemo(
    () => (selected ? categoriesForGrammar(course.categories, selected.id) : []),
    [course.categories, selected],
  )

  // На узком экране выбор раздела скрывает список, поэтому переводим фокус
  // на статью или обратно на список, чтобы клавиатура не терялась.
  const articleRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLElement>(null)
  const prevSelected = useRef<string | null>(selectedId)
  useEffect(() => {
    const prev = prevSelected.current
    if (prev === selectedId) return
    prevSelected.current = selectedId
    if (selectedId) articleRef.current?.focus({ preventScroll: true })
    else if (prev) listRef.current?.focus({ preventScroll: true })
  }, [selectedId])

  // Заменяем запись «раздел» на список, чтобы кнопка «Назад» в браузере не возвращала в статью.
  const backToList = () => navigate('/grammar', true)

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-title">{t('grammar.title')}</h1>
        <p className="mt-1 text-muted-foreground">{plural(course.grammar.length, 'grammar.lead')}</p>
      </header>

      <div className="grid gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:items-start lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <aside
          ref={listRef}
          tabIndex={-1}
          className={cn(
            'min-w-0 outline-none md:sticky md:top-20 md:max-h-[calc(100dvh_-_6rem)] md:overflow-y-auto [scrollbar-width:thin]',
            selectedId ? 'hidden md:block' : 'block',
          )}
        >
          <GrammarList
            sections={sections}
            all={course.grammar}
            categories={course.categories}
            selectedId={selectedId}
            query={query}
            onQueryChange={setQuery}
            level={level}
            onLevelChange={setLevel}
            onReset={() => {
              setQuery('')
              setLevel('all')
            }}
          />
        </aside>

        <section
          ref={articleRef}
          tabIndex={-1}
          aria-label={t('grammar.articleLabel')}
          className={cn('min-w-0 outline-none', selectedId ? 'block' : 'hidden md:block')}
        >
          {selected ? (
            <GrammarArticle section={selected} categories={categories} onBack={backToList} />
          ) : (
            <div className="clay flex flex-col gap-2 p-6 sm:p-8">
              <h2 className="text-heading">{t('grammar.choose')}</h2>
              <p className="text-muted-foreground">{t('grammar.chooseHint')}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
