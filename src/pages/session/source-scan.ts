/**
 * Тестовый помощник для статических проверок исходников: вырезает комментарии // и /* *\/,
 * не трогая строковые и шаблонные литералы и JSX-текст. Апостроф или кавычка в JSX-тексте
 * («об'ём», don't) не открывают строку, поэтому остаток файла не «съедается».
 * Комментарии внутри JSX-выражений ({/* ... *\/}) тоже вырезаются.
 */
export interface StripCommentsOptions {
  /** Разбирать JSX (файлы .tsx). Для .ts передайте false. */
  jsx?: boolean
}

const EXPR_PREFIX_CHARS = new Set(['(', '{', '[', ',', ';', ':', '?', '=', '!', '&', '|', '+', '-', '*', '/', '%', '^', '~', '>', '<'])
const JSX_KEYWORDS = new Set(['return', 'yield', 'await', 'else', 'do', 'case', 'default'])
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case'])

export function stripComments(source: string, options: StripCommentsOptions = {}): string {
  const jsx = options.jsx !== false
  let out = ''
  let i = 0

  function readString(quote: string): void {
    out += source[i]
    i += 1
    while (i < source.length) {
      const ch = source[i]
      out += ch
      i += 1
      if (ch === '\\') {
        if (i < source.length) {
          out += source[i]
          i += 1
        }
        continue
      }
      if (ch === quote) return
    }
  }

  function readTemplate(): void {
    out += source[i]
    i += 1
    while (i < source.length) {
      const ch = source[i]
      if (ch === '\\') {
        out += ch + (source[i + 1] ?? '')
        i += 2
        continue
      }
      if (ch === '`') {
        out += ch
        i += 1
        return
      }
      if (ch === '$' && source[i + 1] === '{') {
        out += '${'
        i += 2
        readCode(true)
        if (i < source.length && source[i] === '}') {
          out += '}'
          i += 1
        }
        continue
      }
      out += ch
      i += 1
    }
  }

  function prevWord(): string {
    let j = i - 1
    while (j >= 0 && /\s/.test(source[j])) j -= 1
    if (j < 0 || !/[A-Za-z0-9_$]/.test(source[j])) return ''
    let start = j
    while (start > 0 && /[A-Za-z0-9_$]/.test(source[start - 1])) start -= 1
    return source.slice(start, j + 1)
  }

  function prevSignificant(): string {
    let j = i - 1
    while (j >= 0 && /\s/.test(source[j])) j -= 1
    return j >= 0 ? source[j] : ''
  }

  function looksLikeJsxStart(): boolean {
    if (!jsx) return false
    const next = source[i + 1]
    if (!next) return false
    if (next === '>') return true
    if (!/[A-Za-z_$]/.test(next)) return false
    const rest = source.slice(i, i + 80)
    // Обобщённый параметр/аргумент (<T,>, <T extends X>, <T>(...)) — не JSX.
    if (/^<[A-Za-z_$][\w$]*\s*(?:,|extends\b)/.test(rest)) return false
    if (/^<[A-Za-z_$][\w$]*>\s*\(/.test(rest)) return false
    const prev = prevSignificant()
    if (!prev) return true
    if (EXPR_PREFIX_CHARS.has(prev)) return true
    if (/[A-Za-z0-9_$]/.test(prev)) return JSX_KEYWORDS.has(prevWord())
    return false
  }

  function looksLikeRegexStart(): boolean {
    const prev = prevSignificant()
    if (!prev) return true
    if (EXPR_PREFIX_CHARS.has(prev)) return true
    if (/[A-Za-z0-9_$]/.test(prev)) return REGEX_KEYWORDS.has(prevWord())
    return false
  }

  function readRegex(): void {
    out += '/'
    i += 1
    let inClass = false
    while (i < source.length) {
      const ch = source[i]
      out += ch
      i += 1
      if (ch === '\\') {
        if (i < source.length) {
          out += source[i]
          i += 1
        }
        continue
      }
      if (ch === '[') inClass = true
      else if (ch === ']') inClass = false
      else if (ch === '/' && !inClass) return
      else if (ch === '\n') return
    }
  }

  /** Открывающий или закрывающий JSX-тег; возвращает true, если элемент открыт и у него есть дети. */
  function readJsxTag(): boolean {
    out += '<'
    i += 1
    if (source[i] === '/') {
      out += '/'
      i += 1
      while (i < source.length) {
        const ch = source[i]
        out += ch
        i += 1
        if (ch === '>') break
      }
      return false
    }
    let selfClosing = false
    while (i < source.length) {
      const ch = source[i]
      if (ch === '"' || ch === "'") {
        readString(ch)
        continue
      }
      if (ch === '{') {
        out += '{'
        i += 1
        readCode(true)
        if (source[i] === '}') {
          out += '}'
          i += 1
        }
        continue
      }
      if (ch === '>') {
        selfClosing = source[i - 1] === '/'
        out += '>'
        i += 1
        break
      }
      out += ch
      i += 1
    }
    return !selfClosing
  }

  function readJsxElement(): void {
    const hasChildren = readJsxTag()
    if (!hasChildren) return
    while (i < source.length) {
      const ch = source[i]
      if (ch === '{') {
        out += '{'
        i += 1
        readCode(true)
        if (source[i] === '}') {
          out += '}'
          i += 1
        }
        continue
      }
      if (ch === '<') {
        const next = source[i + 1]
        if (next === '/') {
          readJsxTag()
          return
        }
        if (next && /[A-Za-z_$>]/.test(next)) {
          readJsxElement()
          continue
        }
      }
      out += ch
      i += 1
    }
  }

  function readCode(inExpression: boolean): void {
    let depth = 0
    while (i < source.length) {
      const ch = source[i]
      const next = source[i + 1]
      if (ch === '/' && next === '/') {
        while (i < source.length && source[i] !== '\n') i += 1
        out += '\n'
        continue
      }
      if (ch === '/' && next === '*') {
        i += 2
        while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1
        i += 2
        out += ' '
        continue
      }
      if (ch === '/' && looksLikeRegexStart()) {
        readRegex()
        continue
      }
      if (ch === '"' || ch === "'") {
        readString(ch)
        continue
      }
      if (ch === '`') {
        readTemplate()
        continue
      }
      if (ch === '{') {
        depth += 1
        out += ch
        i += 1
        continue
      }
      if (ch === '}') {
        if (inExpression && depth === 0) return
        depth -= 1
        out += ch
        i += 1
        continue
      }
      if (ch === '<' && looksLikeJsxStart()) {
        readJsxElement()
        continue
      }
      out += ch
      i += 1
    }
  }

  readCode(false)
  return out
}
