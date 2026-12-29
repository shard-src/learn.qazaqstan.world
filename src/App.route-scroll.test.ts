// Рантайм-тест инварианта флага routeScrollHandled (W14-01, L4): эффект маршрута App
// пропускает прокрутку только для пути, который пометила GrammarPage, всегда сбрасывает флаг
// и не теряет scrollToTop() из-за протухшего флага (флаг выставлен, но перехода по пути не было).
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTestClients, mountClient } from '@/components/ui/test-dom'

const scrollToTop = vi.hoisted(() => vi.fn())
vi.mock('@/lib/scroll', () => ({ scrollToTop, scrollToY: vi.fn() }))

import { useRouteScroll, type RouteScrollHandled } from './App'

const flag: RouteScrollHandled = { current: null }

function Harness({ path }: { path: string }) {
  useRouteScroll(path, flag)
  return null
}

afterEach(async () => {
  await cleanupTestClients()
  scrollToTop.mockClear()
  flag.current = null
})

describe('эффект маршрута App: флаг routeScrollHandled', () => {
  it('флаг не выставлен → scrollToTop() вызывается ровно один раз', async () => {
    const client = await mountClient()
    await client.render(createElement(Harness, { path: '/dict' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    expect(flag.current).toBeNull()
  })

  it('флаг выставлен для этого пути → scrollToTop() не вызывается, флаг сбрасывается', async () => {
    const client = await mountClient()
    flag.current = '/grammar'
    await client.render(createElement(Harness, { path: '/grammar' }))
    expect(scrollToTop).not.toHaveBeenCalled()
    expect(flag.current).toBeNull()
  })

  it('переход, помеченный GrammarPage: флаг совпал с новым путём → scrollToTop() не вызывается, флаг сброшен', async () => {
    const client = await mountClient()
    await client.render(createElement(Harness, { path: '/grammar/foo' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    scrollToTop.mockClear()
    // Дочерний эффект GrammarPage прокрутил к карточке и пометил новый путь до эффекта App.
    flag.current = '/grammar'
    await client.render(createElement(Harness, { path: '/grammar' }))
    expect(scrollToTop).not.toHaveBeenCalled()
    expect(flag.current).toBeNull()
  })

  it('переход на другой путь при выставленном флаге → scrollToTop() один раз, флаг сброшен', async () => {
    const client = await mountClient()
    await client.render(createElement(Harness, { path: '/grammar' }))
    scrollToTop.mockClear()
    flag.current = '/grammar'
    await client.render(createElement(Harness, { path: '/dict' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    expect(flag.current).toBeNull()
  })

  it('протухший флаг: выставлен, но перехода по пути не было → следующий переход прокручивает к началу', async () => {
    const client = await mountClient()
    await client.render(createElement(Harness, { path: '/grammar/foo' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    scrollToTop.mockClear()
    // Динамическое обновление course могло пометить переход для текущего пути без смены маршрута.
    flag.current = '/grammar/foo'
    await client.render(createElement(Harness, { path: '/grammar/foo' }))
    expect(scrollToTop).not.toHaveBeenCalled()
    expect(flag.current).toBe('/grammar/foo')
    await client.render(createElement(Harness, { path: '/grammar' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    expect(flag.current).toBeNull()
  })

  it('протухший флаг чужого пути не пропускает переход', async () => {
    const client = await mountClient()
    flag.current = '/grammar/foo'
    await client.render(createElement(Harness, { path: '/grammar' }))
    expect(scrollToTop).toHaveBeenCalledTimes(1)
    expect(flag.current).toBeNull()
  })
})
