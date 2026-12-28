import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { pwa } from '../i18n/pwa'
import { PwaBannerView, type PwaBannerViewProps } from './PwaBanner'

const dict = pwa as Record<string, { ru: string; en: string }>
const t = (key: string) => dict[key]?.ru ?? key
const handlers = { onUpdate: () => {}, onDismissUpdate: () => {}, onInstall: () => {}, onDismissInstall: () => {} }

function render(patch: Partial<PwaBannerViewProps> = {}): string {
  return renderToStaticMarkup(
    createElement(PwaBannerView, {
      t,
      content: { update: false, install: false },
      ...handlers,
      ...patch,
    }),
  )
}

function buttons(markup: string): Array<{ attrs: string; label: string }> {
  const list: Array<{ attrs: string; label: string }> = []
  for (const match of markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    list.push({ attrs: match[1] ?? '', label: (match[2] ?? '').replace(/<[^>]+>/g, '').trim() })
  }
  return list
}

function attrValue(attrs: string, name: string): string | undefined {
  return attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
}

function classTokens(markup: string): string[] {
  return [...markup.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
    (match[1] ?? '').split(/\s+/).filter(Boolean),
  )
}

describe('плашка PWA', () => {
  it('ничего не рендерит, когда показывать нечего', () => {
    expect(render()).toBe('')
    expect(render({ updating: true })).toBe('')
  })

  it('в потоке, с role=status и aria-live=polite, без фиксации поверх экрана', () => {
    const markup = render({ content: { update: false, install: true } })
    const rootTag = markup.match(/^<div\b([^>]*)>/)?.[1] ?? ''
    expect(attrValue(rootTag, 'role')).toBe('status')
    expect(attrValue(rootTag, 'aria-live')).toBe('polite')
    const classes = (attrValue(rootTag, 'class') ?? '').split(/\s+/)
    expect(classes).toContain('print-hide')
    expect(classes.filter((c) => ['fixed', 'absolute', 'sticky'].includes(c))).toEqual([])
  })

  it('на узких экранах показывает короткое сообщение, с 640 px — прежнее', () => {
    for (const content of [
      { update: true, install: false },
      { update: false, install: true },
      { update: true, install: true },
    ]) {
      const markup = render({ content })
      expect(markup).toMatch(/<span class="sm:hidden">[^<]+<\/span>/)
      expect(markup).toMatch(/<span class="hidden sm:inline">[^<]+<\/span>/)
    }
    for (const row of ['update', 'install'] as const) {
      const shortKey = `pwa.${row}.availableShort`
      const longKey = `pwa.${row}.available`
      for (const lang of ['ru', 'en'] as const) {
        expect(dict[shortKey][lang].length).toBeGreaterThan(0)
        expect(dict[longKey][lang].length).toBeGreaterThan(dict[shortKey][lang].length)
      }
    }
  })

  it('плашка обновления компактнее по вертикали на узких экранах, установка без изменений', () => {
    const updateTokens = classTokens(render({ content: { update: true, install: false } }))
    expect(updateTokens).toContain('py-1')
    expect(updateTokens).not.toContain('py-2')
    expect(updateTokens).toContain('sm:py-2.5')

    const installTokens = classTokens(render({ content: { update: false, install: true } }))
    expect(installTokens).toContain('py-2')
    expect(installTokens).not.toContain('py-1')
    expect(installTokens).toContain('sm:py-2.5')

    const bothTokens = classTokens(render({ content: { update: true, install: true } }))
    expect(bothTokens).toContain('py-1')
    expect(bothTokens).not.toContain('py-2')
    expect(bothTokens).toContain('sm:py-2.5')
  })

  it('показывает нужные строки по содержимому: установка, обновление или оба сразу', () => {
    const installOnly = render({ content: { update: false, install: true } })
    expect(installOnly).toContain(t('pwa.install.action'))
    expect(installOnly).toContain(t('pwa.install.later'))
    expect(installOnly).not.toContain(t('pwa.update.action'))

    const updateOnly = render({ content: { update: true, install: false } })
    expect(updateOnly).toContain(t('pwa.update.action'))
    expect(updateOnly).toContain(t('pwa.update.later'))
    expect(updateOnly).not.toContain(t('pwa.install.action'))

    const both = render({ content: { update: true, install: true } })
    expect(both).toContain(t('pwa.update.action'))
    expect(both).toContain(t('pwa.install.action'))
    expect(both).toContain(t('pwa.update.availableShort'))
    expect(both).toContain(t('pwa.install.availableShort'))
  })

  it('кнопки плашки вторичные: ни одной .clay-primary, основные действия — outline', () => {
    const both = render({ content: { update: true, install: true } })
    expect(both).not.toContain('clay-primary')
    const list = buttons(both)
    expect(list).toHaveLength(4)
    for (const button of list) {
      expect(['outline', 'ghost']).toContain(attrValue(button.attrs, 'data-variant'))
    }
    for (const label of [t('pwa.update.action'), t('pwa.install.action')]) {
      const action = list.find((b) => b.label === label)
      expect(action, label).toBeDefined()
      expect(attrValue(action?.attrs ?? '', 'data-variant')).toBe('outline')
    }
  })

  it('во время обновления кнопки плашки обновления недоступны', () => {
    const markup = render({ content: { update: true, install: false }, updating: true })
    const list = buttons(markup)
    expect(list).toHaveLength(2)
    for (const button of list) {
      expect(button.attrs).toMatch(/\bdisabled=""/)
    }
  })
})
