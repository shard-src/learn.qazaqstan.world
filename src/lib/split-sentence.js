// Деление предложения на блоки для заданий «Собери предложение» и «Контекст».
// Вынесено из explain.js: этот модуль нужен главной (через tasks.ts), а разбор ошибок — нет.

const TAIL = /^(.*?)([^\p{L}\p{N}]+)$/u;

/**
 * Делит предложение на блоки и прячет знаки препинания.
 * Возвращает [{text, punct}]: text — что видно в блоке, punct — что проявится после проверки.
 * Отдельный блок-тире приклеивается к предыдущему слову и тоже прячется.
 */
export function splitSentence(text) {
  const out = [];
  for (const part of String(text).trim().split(/\s+/)) {
    const m = part.match(TAIL);
    const word = m ? m[1] : part;
    const punct = m ? m[2] : '';
    if (!word && out.length) {
      out[out.length - 1].punct += ' ' + punct;
      continue;
    }
    if (!word) {
      out.push({ text: part, punct: '' });
      continue;
    }
    out.push({ text: word, punct });
  }
  return out;
}
