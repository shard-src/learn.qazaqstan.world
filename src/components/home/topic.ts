/**
 * Единое правило показа названий тем: с заглавной буквы, остальное — как в данных курса.
 * Данные курса (data/course.json) не меняем: если название пришло со строчной, здесь оно
 * приводится к общему виду, чтобы карточка, список и подписи выглядели одинаково.
 */
export function topicName(name: string): string {
  const text = name.trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Название темы с номером в курсе: «1. Знакомство и общение». */
export function topicLabel(index: number, name: string): string {
  return (index + 1) + '. ' + topicName(name)
}
