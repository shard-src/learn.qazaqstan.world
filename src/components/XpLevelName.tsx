import type { ReactNode } from 'react'

/**
 * Название уровня опыта: «Бастаушы (новичок)» — первое слово казахское и помечается lang="kk",
 * перевод в скобках остаётся на языке интерфейса. Эвристика KazakhText здесь не подходит:
 * в словах «Бастаушы», «Шешен», «Жазушы», «Білгір», «Абыз» нет казахских букв.
 */
export function XpLevelName({ name }: { name: string }): ReactNode {
  const match = /^([^\s(]+)([\s\S]*)$/.exec(name)
  if (!match) return name
  const first = match[1] ?? name
  const rest = match[2] ?? ''
  return (
    <>
      <span lang="kk">{first}</span>
      {rest}
    </>
  )
}
