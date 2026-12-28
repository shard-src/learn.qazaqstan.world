// Аудит контента data/: смешение алфавитов, орфография, морфология, перекрёстные ссылки.
// Запуск: node scripts/content-audit.mjs [--json <файл>] [--quiet]
// Код возврата 1, если есть находки уровня error.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble } from '../src/lib/explain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const QUIET = args.includes('--quiet');

const read = (rel) => fs.readFileSync(path.join(DATA, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const exists = (rel) => fs.existsSync(path.join(DATA, rel));
const listJson = (dir) => fs.readdirSync(path.join(DATA, dir)).filter((f) => f.endsWith('.json')).sort();

const CYR = /\p{Script=Cyrillic}/u;
const LAT = /\p{Script=Latin}/u;
const KK_SPECIAL = /[әғқңөұүһі]/i;
const VOWELS_BACK = 'аоұыуяё';
const VOWELS_FRONT = 'әеіөүиэ';
const VOWELS = VOWELS_BACK + VOWELS_FRONT;
const VOICING = { п: 'б', к: 'г', қ: 'ғ' };

const findings = [];
function add(severity, file, where, code, message, extra = {}) {
  findings.push({ severity, file: 'data/' + file, where, code, message, ...extra });
}
const lineCache = new Map();
function lineOf(rel, needle) {
  if (!needle) return 0;
  if (!lineCache.has(rel)) lineCache.set(rel, read(rel).split('\n'));
  const lines = lineCache.get(rel);
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
  return 0;
}
function allJsonFiles(dir = DATA, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) allJsonFiles(p, acc);
    else if (e.name.endsWith('.json')) acc.push(path.relative(DATA, p).split(path.sep).join('/'));
  }
  return acc.sort();
}
function walkStrings(value, cb, p = '') {
  if (typeof value === 'string') cb(value, p);
  else if (Array.isArray(value)) value.forEach((v, i) => walkStrings(v, cb, p + '[' + i + ']'));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walkStrings(v, cb, p ? p + '.' + k : k);
}
const lastVowel = (s) => [...s].reverse().find((ch) => VOWELS.includes(ch)) || null;
const bare = (b) => b.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

// --- 1. Смешение алфавитов в одном слове (по всем JSON) ---
for (const rel of allJsonFiles()) {
  let j;
  try {
    j = readJson(rel);
  } catch (e) {
    add('error', rel, '', 'json-parse', e.message);
    continue;
  }
  walkStrings(j, (s, p) => {
    for (const token of s.split(/[\s«»"“”„”()[\],;:!?.\-—–…/\\]+/u)) {
      if (token && CYR.test(token) && LAT.test(token)) {
        add('error', rel, p, 'mixed-script-word', 'В одном слове кириллица и латиница: «' + token + '»', { text: s, line: lineOf(rel, token) });
      }
    }
  });
}

const course = readJson('course.json');
const grammarIds = new Set(course.grammar.map((g) => g.id));
const catIds = new Set(course.categories.map((c) => c.id));

// --- 2. Слова ---
const allWords = [];
for (const f of listJson('words')) {
  const rel = 'words/' + f;
  const j = readJson(rel);
  (j.words || []).forEach((w, i) => {
    allWords.push({ file: f, w });
    const where = 'words[' + i + '] «' + w.kk + '»';
    const line = lineOf(rel, '"' + w.kk + '"');
    const put = (sev, code, msg, extra = {}) => add(sev, rel, where, code, msg, { line, ...extra });
    const all = [w.kk, w.ex, w.ru.w, w.ru.ex, w.en.w, w.en.ex];
    if (LAT.test(w.kk)) put('error', 'latin-in-kk', 'Латиница в казахском слове', { text: w.kk });
    if (LAT.test(w.ex)) put('error', 'latin-in-ex', 'Латиница в казахском примере', { text: w.ex });
    if (/[ёъ]/i.test(w.kk + ' ' + w.ex)) put('warn', 'yo-or-hard-sign', 'ё/ъ в казахском тексте — проверить', { text: w.kk + ' | ' + w.ex });
    if (all.some((s) => /\s{2,}/.test(s))) put('warn', 'double-space', 'Двойной пробел');
    if (all.some((s) => /^\s|\s$/.test(s))) put('warn', 'edge-space', 'Пробел по краю');
    if (!/^[А-ЯЁӘҒҚҢӨҰҮҺІA-Z«]/.test(w.ex)) put('warn', 'ex-not-capitalized', 'Пример не с заглавной буквы', { text: w.ex });
    if (!/[.!?]$/.test(w.ex)) put('warn', 'ex-no-final-punct', 'Пример без знака в конце', { text: w.ex });
    if (w.ru.w.trim() === w.kk.trim()) put('info', 'ru-w-equals-kk', 'Перевод слова совпадает с казахским (имя собственное?)');
    if (w.en.w.trim().toLowerCase() === w.kk.trim().toLowerCase()) put('info', 'en-w-equals-kk', 'Перевод слова совпадает с казахским');
    if (KK_SPECIAL.test(w.ru.w)) put('warn', 'kk-letters-in-ru-w', 'Казахские буквы в русском переводе слова', { text: w.ru.w });
    if (CYR.test(w.en.w)) put('error', 'cyrillic-in-en-w', 'Кириллица в английском переводе слова', { text: w.en.w });
    if (KK_SPECIAL.test(w.ru.ex)) put('info', 'kk-letters-in-ru-ex', 'Казахские буквы в русском переводе примера', { text: w.ru.ex });
    if (CYR.test(w.en.ex)) put('error', 'cyrillic-in-en-ex', 'Кириллица в английском переводе примера', { text: w.en.ex });
    if (w.ru.ex.trim() === w.ex.trim()) put('error', 'ru-ex-equals-ex', 'Русский перевод примера не переведён');
    if (w.en.ex.trim() === w.ex.trim()) put('error', 'en-ex-equals-ex', 'Английский перевод примера не переведён');
    if (!w.ex.toLowerCase().includes(w.kk.toLowerCase())) put('info', 'headword-not-in-ex', 'Слово не встречается в примере');

    // Перевод слова должен быть виден в переводе примера (иначе задание «пропуск» не решить по переводу).
    const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const stemOf = (s) => {
      const t = norm(s).replace(/\s+/g, '');
      return t.slice(0, Math.max(3, Math.ceil(t.length * 0.6)));
    };
    const kkLen = w.ex.length;
    for (const [lang, tr] of [['ru', w.ru], ['en', w.en]]) {
      const ex = norm(tr.ex);
      const st = stemOf(tr.w);
      if (st.length >= 3 && !ex.includes(st)) put('info', lang + '-w-not-in-ex', 'Перевод слова не встречается в переводе примера', { text: tr.w + ' | ' + tr.ex });
      if (kkLen >= 25 && tr.ex.length < kkLen * 0.35) put('info', lang + '-ex-too-short', 'Перевод примера заметно короче оригинала', { text: tr.ex });
      if (kkLen >= 25 && tr.ex.length > kkLen * 3) put('info', lang + '-ex-too-long', 'Перевод примера заметно длиннее оригинала', { text: tr.ex });
    }
    if (w.ru.w.trim().toLowerCase() === w.en.w.trim().toLowerCase()) put('info', 'ru-w-equals-en-w', 'Русский и английский переводы слова совпадают');
    if (w.ru.ex.trim().toLowerCase() === w.en.ex.trim().toLowerCase()) put('info', 'ru-ex-equals-en-ex', 'Русский и английский переводы примера совпадают');
  });
}
const byKk = new Map();
for (const { file, w } of allWords) {
  const k = w.kk.toLowerCase();
  if (!byKk.has(k)) byKk.set(k, []);
  byKk.get(k).push(file);
}
for (const [k, files] of byKk) {
  if (files.length > 1) add('info', 'words', '«' + k + '»', 'duplicate-headword', 'Слово повторяется в темах: ' + files.join(', '));
}

// --- 3. Квизы и тесты уровня ---
function auditChoiceItem(rel, where, it, line) {
  const kk = it.options && it.options.kk;
  if (kk) {
    const correct = kk[it.correct];
    kk.forEach((o) => {
      if (LAT.test(o)) add('error', rel, where, 'latin-in-option', 'Латиница в варианте: «' + o + '»', { line });
    });
    const why = (it.ru?.why || '') + ' ' + (it.en?.why || '');
    const endings = [...why.matchAll(/(^|[\s(«"])-([а-яәғқңөұүһі]{1,10})/giu)].map((m) => m[2].toLowerCase());
    if (endings.length && correct && !endings.some((e) => correct.toLowerCase().includes(e))) {
      add('warn', rel, where, 'why-vs-correct', 'Объяснение называет окончания, которых нет в верном варианте', { line, correct, why: it.ru?.why });
    }
  } else {
    for (const o of it.options?.en || []) {
      // Казахские окончания и буквы в английских вариантах — норма; ошибка — вариант без латиницы,
      // который не состоит из суффиксов вида «-ған/-ген».
      const suffixOnly = o.split(/[\s,/]+/).filter(Boolean).every((t) => t.startsWith('-'));
      if (CYR.test(o) && !LAT.test(o) && !suffixOnly) {
        add('error', rel, where, 'cyrillic-in-en-option', 'Вариант на английском не переведён: «' + o + '»', { line });
      }
    }
    for (const o of it.options?.ru || []) {
      if (KK_SPECIAL.test(o)) add('info', rel, where, 'kk-letters-in-ru-option', 'Казахские буквы в русском варианте: «' + o + '»', { line });
    }
  }
  for (const lang of ['ru', 'en']) {
    const q = it.q ? it.q[lang] : it[lang]?.q;
    const why = it.why ? it.why[lang] : it[lang]?.why;
    if (!q || !why) add('error', rel, where, 'missing-text', 'Нет текста на ' + lang, { line });
  }
  if (it.options?.ru && it.options?.en && it.options.ru.length !== it.options.en.length) {
    add('error', rel, where, 'options-length', 'Разное число вариантов ru/en', { line });
  }
}

for (const f of listJson('quiz')) {
  const rel = 'quiz/' + f;
  const j = readJson(rel);
  (j.items || []).forEach((it, i) => {
    const line = lineOf(rel, '"q": ' + JSON.stringify(it.ru?.q || '').slice(0, 40)) || lineOf(rel, (it.ru?.q || '').slice(0, 30));
    auditChoiceItem(rel, 'items[' + i + ']', it, line);
  });
}

for (const f of listJson('leveltest')) {
  const rel = 'leveltest/' + f;
  const j = readJson(rel);
  (j.items || []).forEach((it, i) => {
    const where = 'items[' + i + '] ' + it.id;
    const line = lineOf(rel, '"id": "' + it.id + '"');
    auditChoiceItem(rel, where, it, line);
    const frame = /«([^»]*…[^»]*)»/.exec(it.q.ru || '');
    if (frame && it.options.kk) {
      const composed = it.options.kk.map((o) => frame[1].replace('…', o));
      composed.forEach((c, k) => {
        if (/\s{2,}/.test(c)) add('warn', rel, where, 'frame-double-space', 'Двойной пробел при подстановке варианта ' + k, { line });
      });
      add('info', rel, where, 'frame', frame[1] + ' → ' + composed[it.correct], { line, composed });
    }
    if (it.topic !== 'text' && !grammarIds.has(it.topic) && !catIds.has(it.topic)) {
      add('error', rel, where, 'unknown-topic', 'Неизвестная тема: ' + it.topic, { line });
    }
  });
}

// --- 4. Сборка предложений и морфем ---
const stems = readJson('stems.json').stems;
const stemKeys = new Set(stems.map((s) => s.kk.toLowerCase()));
const endingGroups = readJson('endings.json').groups;
const formKeys = new Set(endingGroups.flatMap((g) => g.forms.map((f) => f.toLowerCase())));
const particleKeys = new Set(
  endingGroups.filter((g) => g.kind === 'particle').flatMap((g) => g.forms.map((f) => f.toLowerCase())),
);

for (const f of listJson('morph')) {
  const rel = 'morph/' + f;
  const j = readJson(rel);
  (j.items || []).forEach((it, i) => {
    const where = 'items[' + i + ']';
    const line = lineOf(rel, '"' + (it.blocks[0] || '') + '"');
    const sentence = assemble(it.blocks);
    if (it.solution && it.solution !== sentence) {
      add('warn', rel, where, 'solution-mismatch', 'solution не совпадает со сборкой блоков', { line, sentence, solution: it.solution });
    }
    for (const w of it.wrong || []) {
      if (it.blocks.includes(w)) add('error', rel, where, 'wrong-equals-correct', 'Лишний блок совпадает с нужным: ' + w, { line });
    }
    for (const b of it.blocks) {
      const key = bare(b).toLowerCase();
      if (b.startsWith('-')) {
        if (!formKeys.has(key)) add('info', rel, where, 'unknown-ending', 'Окончание не в словаре: ' + b, { line });
      } else if (!stemKeys.has(key) && !particleKeys.has(key)) {
        add('info', rel, where, 'unknown-stem', 'Слова нет в словаре основ: ' + b, { line });
      }
    }
    if (LAT.test(sentence)) add('error', rel, where, 'latin-in-sentence', 'Латиница в собранном предложении', { line, sentence });
    for (const lang of ['ru', 'en']) {
      if (!it[lang]?.prompt) add('error', rel, where, 'missing-prompt', 'Нет prompt на ' + lang, { line });
    }
    add('info', rel, where, 'morph-sentence', sentence, { line, prompt: it.ru?.prompt });
  });
}

// --- 5. Игра «Окончания»: независимая проверка морфологии ---
const game = readJson('games/endings.json');
game.items.forEach((it, i) => {
  const rel = 'games/endings.json';
  const where = 'items[' + i + '] ' + it.stem + ' + ' + it.ending;
  const line = lineOf(rel, '"stem":"' + it.stem + '"');
  const e = it.ending.replace(/^-/, '');
  const last = it.stem.slice(-1);
  const join = (ending) => {
    const en = ending.replace(/^-/, '');
    const s = VOICING[last] && VOWELS.includes(en[0]) ? it.stem.slice(0, -1) + VOICING[last] : it.stem;
    return s + en;
  };
  const expected = join(it.ending);
  if (expected !== it.word) {
    add('error', rel, where, 'endings-word-mismatch', 'Слово не собирается: ожидается «' + expected + '», указано «' + it.word + '»', { line });
  }
  const v = lastVowel(it.stem);
  const ev = [...e].find((ch) => VOWELS.includes(ch));
  // Окончания с фиксированной гласной (-мен/-бен/-пен, -гер/-кер, -паз, -хана) гармонии не подчиняются.
  const FIXED_VOWEL = /^(мен|бен|пен|гер|кер|паз|хана)$/;
  if (v && ev && !FIXED_VOWEL.test(e) && VOWELS_BACK.includes(v) !== VOWELS_BACK.includes(ev)) {
    add('warn', rel, where, 'endings-harmony', 'Гармония гласных: основа «' + it.stem + '» и окончание «' + it.ending + '»', { line });
  }
  if ((it.wrong || []).includes(it.ending)) add('error', rel, where, 'wrong-includes-correct', 'Верное окончание есть среди лишних', { line });
  for (const w of it.wrong || []) {
    if (join(w) === it.word) add('error', rel, where, 'wrong-produces-correct', 'Лишнее окончание «' + w + '» даёт то же слово', { line });
  }
  if (!it.ru || !it.en) add('error', rel, where, 'missing-translation', 'Нет перевода', { line });
});

// --- 6. Словарь основ и окончаний ---
stems.forEach((s, i) => {
  const rel = 'stems.json';
  const where = 'stems[' + i + '] «' + s.kk + '»';
  const line = lineOf(rel, '"kk": "' + s.kk + '"');
  if (LAT.test(s.kk)) add('error', rel, where, 'latin-in-kk', 'Латиница в основе', { line });
  if (!s.ru || !s.en) add('error', rel, where, 'missing-translation', 'Нет перевода', { line });
  if (CYR.test(s.en || '')) add('warn', rel, where, 'cyrillic-in-en', 'Кириллица в английском переводе: ' + s.en, { line });
});
const stemCount = new Map();
for (const s of stems) {
  const k = s.kk.toLowerCase();
  stemCount.set(k, (stemCount.get(k) || 0) + 1);
}
for (const [k, n] of stemCount) {
  if (n > 1) add('warn', 'stems.json', '«' + k + '»', 'duplicate-stem', 'Основа повторяется ' + n + ' раз(а)');
}
endingGroups.forEach((g, i) => {
  const rel = 'endings.json';
  const where = 'groups[' + i + '] ' + g.id;
  if (g.grammar && !grammarIds.has(g.grammar)) add('warn', rel, where, 'unknown-grammar', 'Раздел грамматики не найден: ' + g.grammar);
  for (const f of g.forms) {
    if (!/^-?[а-яәғқңөұүһі]+$/i.test(f)) add('error', rel, where, 'bad-form', 'Недопустимые символы в форме: ' + f);
  }
  for (const k of Object.keys(g.after || {})) {
    if (!g.forms.includes(k)) add('error', rel, where, 'after-unknown-form', 'after ссылается на форму вне группы: ' + k);
  }
});

// --- 7. Перекрёстные ссылки курса ---
for (const c of course.categories) {
  for (const g of [c.grammar, ...(c.grammarExtra || [])]) {
    if (!grammarIds.has(g)) add('error', 'course.json', c.id, 'unknown-grammar', 'Раздел грамматики не найден: ' + g);
    for (const p of ['grammar/' + g + '.ru.md', 'grammar/' + g + '.en.md']) {
      if (!exists(p)) add('error', 'course.json', c.id, 'missing-grammar-file', p);
    }
  }
  if (!exists('words/' + c.id + '.json')) add('error', 'course.json', c.id, 'missing-words', 'Нет файла слов');
  if (!exists('morph/' + c.grammar + '.json')) add('error', 'course.json', c.id, 'missing-morph', 'Нет morph/' + c.grammar + '.json');
  if (!exists('quiz/' + c.grammar + '.json')) add('error', 'course.json', c.id, 'missing-quiz', 'Нет quiz/' + c.grammar + '.json');
}
for (const g of course.grammar) {
  for (const p of ['grammar/' + g.id + '.ru.md', 'grammar/' + g.id + '.en.md']) {
    if (!exists(p)) add('error', 'course.json', g.id, 'missing-grammar-file', p);
  }
}
for (const f of listJson('words')) {
  if (!catIds.has(f.replace('.json', ''))) add('warn', 'words/' + f, '', 'orphan-words', 'Файл слов без темы курса');
}
for (const f of listJson('morph')) {
  if (!grammarIds.has(f.replace('.json', ''))) add('warn', 'morph/' + f, '', 'orphan-morph', 'Файл морфем без раздела грамматики');
}
for (const f of listJson('quiz')) {
  if (!grammarIds.has(f.replace('.json', ''))) add('warn', 'quiz/' + f, '', 'orphan-quiz', 'Файл квиза без раздела грамматики');
}

// --- 8. Шпаргалки ---
const index = readJson('cheatsheets/index.json');
const sheetIds = new Set();
for (const item of index.items) {
  sheetIds.add(item.id);
  const rel = 'cheatsheets/' + item.id + '.json';
  if (!exists(rel)) {
    add('error', 'cheatsheets/index.json', item.id, 'missing-sheet', 'Нет файла листа');
    continue;
  }
  const s = readJson(rel);
  if (s.id !== item.id) add('error', rel, '', 'sheet-id', 'id листа не совпадает с индексом: ' + s.id);
  if (s.level !== item.level) add('warn', rel, '', 'sheet-level', 'level листа не совпадает с индексом');
  (s.drill || []).forEach((d, i) => {
    const where = 'drill[' + i + ']';
    const line = lineOf(rel, '"q": "' + (d.q || '').slice(0, 20));
    if (!String(d.q).includes('___')) add('error', rel, where, 'drill-no-gap', 'В вопросе нет пропуска ___', { line });
    if (!d.a) add('error', rel, where, 'drill-no-answer', 'Нет ответа', { line });
    if (!d.ru || !d.en) add('error', rel, where, 'drill-no-translation', 'Нет перевода', { line });
    const filled = String(d.q).replace('___', String(d.a));
    if (LAT.test(filled)) add('error', rel, where, 'latin-in-drill', 'Латиница в собранной фразе: ' + filled, { line });
  });
  (s.blocks || []).forEach((b, i) => {
    const where = 'blocks[' + i + ']';
    if (b.type === 'table') {
      const n = b.head.ru.length;
      if (b.head.en.length !== n) add('error', rel, where, 'head-length', 'Разная длина шапки ru/en');
      b.rows.forEach((row, r) => {
        if (row.length !== n) add('error', rel, where, 'row-length', 'Строка ' + r + ': ' + row.length + ' ячеек вместо ' + n);
      });
    } else if (b.type === 'list') {
      b.items.forEach((cell, k) => {
        if (!cell.kk || !cell.ru || !cell.en) add('error', rel, where, 'empty-cell', 'Пустая ячейка списка ' + k);
      });
    } else if (b.type === 'note') {
      if (!b.text.ru || !b.text.en) add('error', rel, where, 'empty-note', 'Пустая заметка');
    } else {
      add('error', rel, where, 'unknown-block', 'Неизвестный тип блока: ' + b.type);
    }
  });
}
for (const f of listJson('cheatsheets')) {
  const id = f.replace('.json', '');
  if (id !== 'index' && !sheetIds.has(id)) add('warn', 'cheatsheets/' + f, '', 'orphan-sheet', 'Лист не в индексе');
}

// --- 9. Статьи грамматики ---
const mdStats = new Map();
for (const f of fs.readdirSync(path.join(DATA, 'grammar')).filter((x) => x.endsWith('.md')).sort()) {
  const rel = 'grammar/' + f;
  const m = /^([a-z0-9-]+)\.(ru|en)\.md$/.exec(f);
  if (!m) {
    add('warn', rel, '', 'bad-md-name', 'Неожиданное имя файла');
    continue;
  }
  const [, id, lang] = m;
  const text = read(rel);
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!fm) add('error', rel, '', 'no-frontmatter', 'Нет YAML-шапки');
  else {
    const idm = /^id:\s*(.+)$/m.exec(fm[1]);
    if (!idm || idm[1].trim() !== id) add('error', rel, '', 'frontmatter-id', 'id в шапке не совпадает с именем файла');
  }
  for (const token of text.split(/\s+/)) {
    const t = token.replace(/[^\p{L}\p{N}-]/gu, '');
    if (t && CYR.test(t) && LAT.test(t)) {
      add('error', rel, '', 'mixed-script-word', 'В одном слове кириллица и латиница: «' + t + '»', { line: lineOf(rel, token) });
    }
  }
  if (!mdStats.has(id)) mdStats.set(id, {});
  mdStats.get(id)[lang] = {
    headings: (text.match(/^#{1,6} /gm) || []).length,
    tableRows: (text.match(/^\|/gm) || []).length,
    kkLetters: (text.match(/[әғқңөұүһі]/gi) || []).length,
  };
}
for (const [id, s] of mdStats) {
  if (!s.ru || !s.en) {
    add('error', 'grammar', id, 'missing-lang', 'Нет статьи на одном из языков');
    continue;
  }
  if (s.ru.headings !== s.en.headings) add('info', 'grammar', id, 'headings-differ', 'Заголовков ru/en: ' + s.ru.headings + ' / ' + s.en.headings);
  if (s.ru.tableRows !== s.en.tableRows) add('info', 'grammar', id, 'tables-differ', 'Строк таблиц ru/en: ' + s.ru.tableRows + ' / ' + s.en.tableRows);
}

// --- Вывод ---
const counts = {};
const byCode = {};
for (const f of findings) {
  counts[f.severity] = (counts[f.severity] || 0) + 1;
  byCode[f.code] = (byCode[f.code] || 0) + 1;
}
console.log('Всего находок: ' + findings.length + ' ' + JSON.stringify(counts));
console.log('По кодам:');
for (const [c, n] of Object.entries(byCode).sort((a, b) => b[1] - a[1])) console.log('  ' + String(n).padStart(5) + '  ' + c);
if (!QUIET) {
  for (const sev of ['error', 'warn']) {
    const list = findings.filter((f) => f.severity === sev);
    console.log('\n=== ' + sev.toUpperCase() + ' (' + list.length + ') ===');
    for (const f of list) {
      console.log(f.file + (f.line ? ':' + f.line : '') + ' [' + f.code + '] ' + f.where + ' — ' + f.message + (f.text ? ' | ' + f.text : ''));
    }
  }
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 1));
process.exit(findings.some((f) => f.severity === 'error') ? 1 : 0);
