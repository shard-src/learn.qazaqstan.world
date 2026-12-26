import { Marked, type Tokens } from 'marked'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Markdown → HTML. Сырой HTML из файлов не выполняется: теги экранируются.
 * Таблицы оборачиваются в прокручиваемый блок, ссылки открываются в новой вкладке.
 */
const parser = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag): string {
      return escapeHtml(token.raw)
    },
  },
})

export function renderMarkdown(text: string): string {
  const html = parser.parse(text, { async: false }) as string
  // Сырой HTML уже экранирован, поэтому эти подстроки в выводе принадлежат только самому marked.
  return html
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/<a href="/g, '<a target="_blank" rel="noopener noreferrer" href="')
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text])
  return <div className={cn('prose', className)} dangerouslySetInnerHTML={{ __html: html }} />
}