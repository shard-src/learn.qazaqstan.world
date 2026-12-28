import type { Marked, Tokens } from 'marked'
import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { splitKazakh } from '@/components/grammar/kazakh'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { isChunkReloading } from '@/lib/chunk-reload'
import { cn } from '@/lib/utils'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Подписи столбцов таблицы из её thead (без тегов и сущностей) — для доступного имени обёртки. */
function tableColumnsLabel(innerHtml: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }
  return [...innerHtml.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)]
    .map((match) =>
      match[1]
        .replace(/<[^>]*>/g, '')
        .replace(/&(amp|lt|gt|quot|#39|apos);/g, (_entity, name: string) => entities[name] ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join(', ')
}

/** Доступное имя прокручиваемой таблицы: шаблон страницы («Таблица: {cols}») и подписи столбцов. */
function tableRegionLabel(innerHtml: string, template?: string): string {
  const columns = tableColumnsLabel(innerHtml)
  if (!template) return columns
  if (!columns) return template.replace(/\s*\{cols\}\s*/, '').replace(/[\s:—\-]+$/, '').trim()
  return template.replace('{cols}', columns)
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Экранирует текст как marked: уже готовые HTML-сущности (&amp; …) не кодируются повторно. */
function escapeMarkedText(text: string): string {
  return text.replace(/[<>"']|&(?!(?:#\d{1,7}|#[xX][a-fA-F0-9]{1,6}|\w+);)/g, (ch) => ESCAPES[ch] ?? ch)
}

/** Текстовая нода Markdown: казахские слова оборачиваются в <span lang="kk">, остальное экранируется. */
function markKazakhHtml(text: string, alreadyEscaped: boolean): string {
  return splitKazakh(text)
    .map((part) => {
      const safe = alreadyEscaped ? part.text : escapeMarkedText(part.text)
      return part.kk ? `<span lang="kk">${safe}</span>` : safe
    })
    .join('')
}

let parser: Marked | null = null
let loading: Promise<Marked> | null = null

/** Ленивая загрузка marked отдельным чанком: в основной бандл парсер не попадает. */
function loadParser(): Promise<Marked> {
  if (parser) return Promise.resolve(parser)
  if (!loading) {
    loading = import('marked')
      .then((mod) => {
        // Сбой чанка, погашенный автоперезагрузкой, отдаёт undefined: ждём выгрузки.
        if (isChunkReloading() && !mod) return new Promise<Marked>(() => {})
        parser = new mod.Marked({
          gfm: true,
          breaks: false,
          renderer: {
            html(token: Tokens.HTML | Tokens.Tag): string {
              return escapeHtml(token.raw)
            },
            // Казахские слова в тексте статьи получают lang="kk" на уровне текстовых узлов:
            // данные в data/ остаются без разметки, эвристика — по буквам ә і ң ғ ү ұ қ ө һ.
            text(token: Tokens.Text | Tokens.Escape): string {
              const nested = 'tokens' in token ? token.tokens : undefined
              if (nested && nested.length > 0) return this.parser.parseInline(nested)
              const alreadyEscaped = 'escaped' in token && token.escaped === true
              return markKazakhHtml(token.text, alreadyEscaped)
            },
          },
        })
        return parser
      })
      .catch((err: unknown) => {
        loading = null
        // Сбой чанка запустил автоперезагрузку: остаёмся в состоянии загрузки,
        // пока документ не выгрузится, без вспышки «Ошибка» с «Повторить».
        if (isChunkReloading()) return new Promise<Marked>(() => {})
        throw err
      })
  }
  return loading
}

function format(instance: Marked, text: string, tableLabel?: string): string {
  const html = instance.parse(text, { async: false }) as string
  // Сырой HTML уже экранирован, поэтому эти подстроки в выводе принадлежат только самому marked.
  return html
    .replace(/<table>([\s\S]*?)<\/table>/g, (_match, inner: string) => {
      // Таблица шире экрана прокручивается по горизонтали: обёртка фокусируется с клавиатуры
      // (tabindex=0) и названа заголовками столбцов; role=group — имена таблиц могут повторяться.
      const label = tableRegionLabel(inner, tableLabel)
      return `<div class="table-wrap" tabindex="0" role="group" aria-label="${escapeHtml(label)}"><table>${inner}</table></div>`
    })
    // Инлайновые ссылки внутри текста — исключение WCAG 2.5.8: не растягиваем их до 44 px,
    // поэтому помечаем data-touch="exempt" (DESIGN.md, раздел 12).
    .replace(/<a href="/g, '<a target="_blank" rel="noopener noreferrer" data-touch="exempt" href="')
}

/**
 * Markdown → HTML. Сырой HTML из файлов не выполняется: теги экранируются.
 * Казахские слова в текстовых узлах оборачиваются в <span lang="kk"> (эвристика по буквам).
 * Таблицы оборачиваются в фокусируемый прокручиваемый блок с именем из заголовков столбцов
 * (префикс — таблица i18n «common.tableRegion»), ссылки открываются в новой вкладке.
 * Парсер marked грузится лениво; до его загрузки возвращается экранированный текст.
 */
export function renderMarkdown(text: string, tableLabel?: string): string {
  if (!parser) {
    void loadParser().catch(() => {})
    return escapeHtml(text).replace(/\r?\n/g, '<br>')
  }
  return format(parser, text, tableLabel)
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n()
  const tableLabel = t('common.tableRegion')
  const [ready, setReady] = useState(() => parser !== null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    // loadParser() резолвится сразу, если парсер уже загружен другим экземпляром,
    // поэтому гонка «загрузился между рендером и эффектом» не оставляет компонент в скелетоне.
    loadParser().then(
      () => {
        if (!alive) return
        setFailed(false)
        setReady(true)
      },
      () => {
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [attempt])

  const html = useMemo(
    () => (ready && !failed ? renderMarkdown(text, tableLabel) : ''),
    [ready, failed, text, tableLabel],
  )

  if (!ready) {
    return (
      <div className={cn('prose', className)} aria-busy={!failed} role={failed ? undefined : 'status'}>
        {failed ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted-foreground">{t('common.error')}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setFailed(false)
                setAttempt((n) => n + 1)
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <>
            <span className="sr-only">{t('common.loading')}</span>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-2/3" aria-hidden="true" />
              <Skeleton className="h-4 w-full" aria-hidden="true" />
              <Skeleton className="h-24 w-full rounded-xl" aria-hidden="true" />
            </div>
          </>
        )}
      </div>
    )
  }

  return <div className={cn('prose', className)} dangerouslySetInnerHTML={{ __html: html }} />
}
