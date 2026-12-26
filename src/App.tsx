import { useEffect } from 'react'
import { useI18n } from '@/app/i18n'
import { useRoute } from '@/app/router'
import { AppShell } from '@/components/AppShell'
import { CheatsheetPage, CheatsheetsPage } from '@/pages/Cheatsheets'
import { CoursePage } from '@/pages/Course'
import { DictionaryPage } from '@/pages/Dictionary'
import { GamePlayPage } from '@/pages/GamePlay'
import { GamesPage } from '@/pages/Games'
import { GrammarPage } from '@/pages/Grammar'
import { LevelsPage } from '@/pages/Levels'
import { LevelTestPage } from '@/pages/LevelTest'
import { PracticePage } from '@/pages/Practice'
import { ProgressPage } from '@/pages/Progress'
import { SessionPage } from '@/pages/Session'
import { isGameId } from '@/lib/games'

export default function App() {
  const route = useRoute()
  const { t } = useI18n()
  const first = route.segments[0]
  const session = first === 'lesson' || (first === 'practice' && route.segments.length >= 3)
  // Тест и игра занимают весь экран: шапка с навигацией не нужна.
  const focused = first === 'test' || (first === 'games' && route.segments.length >= 2)

  let title: string
  let page: React.ReactNode
  if (session) {
    title = t('nav.lesson')
    page = <SessionPage key={route.path} kind={first === 'lesson' ? 'lesson' : 'practice'} />
  } else if (first === 'test') {
    title = t('test.title')
    page = <LevelTestPage key={route.path} />
  } else if (first === 'games' && route.segments.length >= 2) {
    const id = route.segments[1] ?? ''
    title = isGameId(id) ? t('games.name.' + id) : t('games.title')
    page = <GamePlayPage key={route.path} />
  } else if (first === 'practice') {
    title = t('practice.title')
    page = <PracticePage />
  } else if (first === 'levels') {
    title = t('levels.title')
    page = <LevelsPage />
  } else if (first === 'games') {
    title = t('games.title')
    page = <GamesPage />
  } else if (first === 'cheats') {
    const id = route.segments[1]
    title = t('cheats.title')
    page = id ? <CheatsheetPage key={id} id={id} /> : <CheatsheetsPage />
  } else if (first === 'dict') {
    title = t('nav.dict')
    page = <DictionaryPage />
  } else if (first === 'grammar') {
    title = t('nav.grammar')
    page = <GrammarPage />
  } else if (first === 'progress') {
    title = t('nav.progress')
    page = <ProgressPage />
  } else {
    title = t('course.title')
    page = <CoursePage />
  }

  useEffect(() => {
    document.title = `${title} · ${t('app.name')}`
  }, [title, t])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [route.path])

  return session || focused ? page : <AppShell>{page}</AppShell>
}
