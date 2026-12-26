// Типы описаны в JSDoc. Файл намеренно не помечен `// @ts-check`: движок проверен отдельно
// (tools/explain_check.py, 2654 запуска в headless Edge), а строгая проверка типов даёт здесь
// только шум. В проекте TypeScript берёт из этого файла выведенные типы.

/**
 * Разбор ошибок в заданиях, где предложение собирается из блоков.
 *
 * Модуль не зависит от фреймворка: на вход — задание, ответ ученика и словари
 * (окончания, слова, грамматика), на выход — список причин ошибки со ссылками на разделы.
 *
 * Форма — окончание (блок с дефисом) или частица из словаря окончаний.
 * Слово — блок без дефиса, которого нет в словаре окончаний.
 *
 * @typedef {{id: string, grammar?: string, kind?: string, ru: string, en: string, forms: string[],
 *            after?: Record<string, {ru: string, en: string}>, note?: {ru: string, en: string}}} EndingGroup
 * @typedef {{groups?: EndingGroup[], notes?: Record<string, {ru: string, en: string}>}} Endings
 * @typedef {{stems?: {kk: string, ru: string, en: string}[]}} Stems
 * @typedef {{id: string, kk: string, title: {ru: string, en: string}}} GrammarSection
 * @typedef {{blocks: string[], wrong?: string[], solution?: string, ru: {prompt: string, hint?: string}, en: {prompt: string, hint?: string}}} MorphItem
 * @typedef {{type: string, pos: number, wrong: string|null, right: string|null, wrongLabel: string|null,
 *            rightLabel: string|null, rule: string|null, reason: string, grammar: string[], title?: string}} Issue
 * @typedef {{ok: boolean, title: string, issues: Issue[], hint: string, solution: string, prompt: string}} Explanation
 */

export const BACK_VOWELS = 'аоұыуяё';
export const FRONT_VOWELS = 'әеіөүиэ';

const VOWELS = BACK_VOWELS + FRONT_VOWELS;
const LETTER = /[а-яёәғқңөұүһі]/i;
const VOICELESS = 'пфкқсштхцчщ';
const VOICING = ['дт', 'ғқ', 'бп', 'зс', 'жш', 'гк'];
const SOFT_TO_HARD = { г: 'ғ', к: 'қ', х: 'һ' };

/** @param {string} ch */
const isVowel = (ch) => VOWELS.includes(ch);
/** @param {string} ch */
const isLetter = (ch) => LETTER.test(ch);
/** Согласный скелет: гласные убраны, мягкие пары (г, к, х) приведены к твёрдым (ғ, қ, һ). */
const hardSkeleton = (s) => Array.from(s, (c) => (isVowel(c) ? '' : SOFT_TO_HARD[c] || c)).join('');
const vowelCount = (s) => Array.from(s, (c) => (isVowel(c) ? 1 : 0)).reduce((a, b) => a + b, 0);
const firstVowel = (s) => Array.from(s).find((c) => isVowel(c)) || null;
const lastVowel = (s) => {
  const a = Array.from(s);
  for (let i = a.length - 1; i >= 0; i--) if (isVowel(a[i])) return a[i];
  return null;
};
const lastChar = (s) => (s ? Array.from(s).pop() || '' : '');
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const body = (b) => (b.startsWith('-') ? b.slice(1) : b);

/** Озвончение конечных п, к, қ основы перед гласной: кітап + -ым → кітабым. */
const STEM_VOICING = { п: 'б', к: 'г', қ: 'ғ' };

/**
 * Собирает предложение из блоков: окончания примыкают к основе без пробела и дефиса,
 * а конечные п, к, қ основы озвончаются перед гласной.
 */
export function assemble(blocks) {
  let out = '';
  for (const p of blocks) {
    if (p.startsWith('-') && out) {
      const form = p.slice(1);
      const end = lastChar(out);
      if (form && isVowel(form[0]) && STEM_VOICING[end]) out = out.slice(0, -1) + STEM_VOICING[end];
      out += form;
    } else out += (out ? ' ' : '') + p;
  }
  return out;
}

/** Знак в конце предложения берём из перевода: «.», «!» или «?». */
export function finalMark(prompt) {
  const m = /([.!?])[»")]*\s*$/.exec(prompt || '');
  return m ? m[1] : '.';
}

/** Добавляет знак в конце, если собранный текст сам не кончается знаком. */
function withFinalMark(text, prompt) {
  return /[.!?]$/.test(text) ? text : text + finalMark(prompt);
}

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

const sameSeq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Элементы a, которых не хватает в b (с учётом повторов), в порядке появления. */
function multisetDiff(a, b) {
  const counts = new Map();
  for (const x of b) counts.set(x, (counts.get(x) || 0) + 1);
  const out = [];
  for (const x of a) {
    const n = counts.get(x) || 0;
    if (n > 0) counts.set(x, n - 1);
    else out.push(x);
  }
  return out;
}

/** Позиции блоков correct, которых не хватает в answer: по одной на каждое недостающее вхождение. */
function missingSlots(correct, answer) {
  const counts = new Map();
  for (const x of answer) counts.set(x, (counts.get(x) || 0) + 1);
  const out = [];
  correct.forEach((x, pos) => {
    const n = counts.get(x) || 0;
    if (n > 0) counts.set(x, n - 1);
    else out.push({ m: x, pos, taken: false });
  });
  return out;
}

const T = {
  ru: {
    title: 'Почему это неверно',
    typeEnding: 'Не то окончание',
    typeParticle: 'Не та частица',
    typeWord: 'Не то слово',
    typeMixed: 'Не тот блок',
    typeOrder: 'Блоки стоят не на своём месте',
    typeMissing: 'Не хватает блока',
    typeExtra: 'Лишний блок',
    ruleNote: 'Особый случай',
    ruleGroup: 'Другая форма',
    ruleIncomplete: 'Неполная форма',
    ruleExtraPart: 'Лишняя часть',
    ruleHarmony: 'Гармония гласных',
    ruleStemEnd: 'Выбор по концу основы',
    ruleAssimilation: 'Ассимиляция согласных',
    ruleWord: 'Не то слово',
    ruleOrder: 'Порядок слов',
    group: (w, wl, r, rl) => `«${w}» — это ${wl}. А здесь нужно «${r}»${rl ? ' — ' + rl : ''}.`,
    groupNote: (wl, r, rl, note) => `«${r}» — это ${rl}. «${wl}» — тоже ${rl}. ${cap(note)}`,
    groupUnknown: (w, r, rl) => `«${w}» сюда не подходит. Здесь нужно «${r}»${rl ? ' — ' + rl : ''}.`,
    note: (text, r, rl) => `${cap(text)}. Здесь нужно «${r}»${rl ? ' — ' + rl : ''}.`,
    incomplete: (w, part, r) => `В форме «${w}» не хватает части «${part}»: после этой основы нужно «${r}».`,
    extraPart: (w, part, r) => `В форме «${w}» лишняя часть «${part}»: после этой основы достаточно «${r}».`,
    harmony: (stem, v, hard, r, w) => `Последняя гласная основы «${stem}» — ${hard ? 'твёрдая' : 'мягкая'} «${v}», поэтому форма берёт ${hard ? 'твёрдый' : 'мягкий'} вариант: «${r}», а не «${w}».`,
    harmonyNoStem: (r, w) => `Вариант формы выбирается по последней гласной основы. Здесь нужен «${r}», а не «${w}».`,
    harmonyExtra: (hard, r) => `Кроме того, по гармонии гласных нужен ${hard ? 'твёрдый' : 'мягкий'} вариант: «${r}».`,
    vowelNeeded: (stem, c, r, w) => `Основа «${stem}» заканчивается на согласную «${c}», поэтому добавляется соединительная гласная: «${r}», а не «${w}».`,
    vowelNotNeeded: (stem, c, r, w) => `Основа «${stem}» заканчивается на гласную «${c}», поэтому соединительная гласная не нужна: «${r}», а не «${w}».`,
    consNeeded: (stem, c, ins, r, w) => `Основа «${stem}» заканчивается на гласную «${c}», поэтому добавляется «${ins}»: «${r}», а не «${w}».`,
    consNotNeeded: (stem, c, ins, r, w) => `Основа «${stem}» заканчивается на согласную «${c}», поэтому «${ins}» не вставляется: «${r}», а не «${w}».`,
    stemEnd: (stem, c, r, w) => `Основа «${stem}» заканчивается на «${c}». После такого конца основы берётся «${r}», а не «${w}».`,
    stemEndAfter: (stem, c, r, ar, w, aw) => `Основа «${stem}» заканчивается на «${c}». «${r}» ставится ${ar}, а «${w}» — ${aw}.`,
    afterOnly: (ar, aw, r, w) => `«${r}» ставится ${ar}, а «${w}» — ${aw}.`,
    stemEndNoStem: (r, w) => `Выбор зависит от конца основы. Здесь нужен «${r}», а не «${w}».`,
    assimVoiceless: (stem, c, r, w) => `Основа «${stem}» заканчивается на глухую согласную «${c}», поэтому после неё пишется глухой вариант: «${r}», а не «${w}».`,
    assimVoiced: (stem, c, r, w) => `Основа «${stem}» заканчивается на «${c}» — это не глухая согласная, поэтому пишется звонкий вариант: «${r}», а не «${w}».`,
    assimNoStem: (r, w) => `Согласная в начале формы выбирается по последней согласной основы. Здесь нужен «${r}», а не «${w}».`,
    word: (w, wt, r, rt) => `Вы поставили «${w}»${wt ? ' — «' + wt + '»' : ''}, а нужно «${r}»${rt ? ' — «' + rt + '»' : ''}.`,
    mixed: (w, wl, r, rl) => `Вы поставили «${w}»${wl ? ' — ' + wl : ''}, а на это место нужно «${r}»${rl ? ' — ' + rl : ''}.`,
    missing: (b, l) => `В ответе не хватает блока «${b}»${l ? ' — ' + l : ''}.`,
    extra: (b, l) => `В ответе лишний блок «${b}»${l ? ' — ' + l : ''}. В этом предложении он не нужен.`,
    order: (a, b) => `Блоки «${a}» и «${b}» стоят не на своих местах.`,
    orderMany: () => 'Несколько блоков стоят не на своих местах.',
    orderAffix: (stem, end) => `Окончание «${end}» относится к основе «${stem}» и ставится сразу после неё.`,
    orderParticle: (stem, end) => `Частица «${end}» относится к слову «${stem}» и ставится сразу после него.`,
    orderRule: (p) => `Сверьте порядок с переводом: «${p}»${/[.!?]$/.test(p) ? '' : '.'} В казахском предложении обычно сначала идёт подлежащее, потом дополнение, а глагол — в конце.`,
  },
  en: {
    title: 'Why this is wrong',
    typeEnding: 'Wrong ending',
    typeParticle: 'Wrong particle',
    typeWord: 'Wrong word',
    typeMixed: 'Wrong block',
    typeOrder: 'Blocks are in the wrong order',
    typeMissing: 'A block is missing',
    typeExtra: 'Extra block',
    ruleNote: 'Special case',
    ruleGroup: 'Different form',
    ruleIncomplete: 'Incomplete form',
    ruleExtraPart: 'Extra part',
    ruleHarmony: 'Vowel harmony',
    ruleStemEnd: 'Choice by the end of the stem',
    ruleAssimilation: 'Consonant assimilation',
    ruleWord: 'Wrong word',
    ruleOrder: 'Word order',
    group: (w, wl, r, rl) => `“${w}” is ${wl}. Here “${r}” is needed${rl ? ' — ' + rl : ''}.`,
    groupNote: (wl, r, rl, note) => `“${r}” is ${rl}. “${wl}” is ${rl} too. ${cap(note)}`,
    groupUnknown: (w, r, rl) => `“${w}” does not fit here. “${r}” is needed${rl ? ' — ' + rl : ''}.`,
    note: (text, r, rl) => `${cap(text)}. Here “${r}” is needed${rl ? ' — ' + rl : ''}.`,
    incomplete: (w, part, r) => `The form “${w}” is missing the part “${part}”: after this stem you need “${r}”.`,
    extraPart: (w, part, r) => `The form “${w}” has an extra part “${part}”: after this stem “${r}” is enough.`,
    harmony: (stem, v, hard, r, w) => `The last vowel of the stem “${stem}” is the ${hard ? 'back' : 'front'} vowel “${v}”, so the form takes the ${hard ? 'back' : 'front'} variant: “${r}”, not “${w}”.`,
    harmonyNoStem: (r, w) => `The variant of the form is chosen by the last vowel of the stem. Here “${r}” is needed, not “${w}”.`,
    harmonyExtra: (hard, r) => `Also, vowel harmony requires the ${hard ? 'back' : 'front'} variant: “${r}”.`,
    vowelNeeded: (stem, c, r, w) => `The stem “${stem}” ends in the consonant “${c}”, so a connecting vowel is added: “${r}”, not “${w}”.`,
    vowelNotNeeded: (stem, c, r, w) => `The stem “${stem}” ends in the vowel “${c}”, so no connecting vowel is needed: “${r}”, not “${w}”.`,
    consNeeded: (stem, c, ins, r, w) => `The stem “${stem}” ends in the vowel “${c}”, so “${ins}” is added: “${r}”, not “${w}”.`,
    consNotNeeded: (stem, c, ins, r, w) => `The stem “${stem}” ends in the consonant “${c}”, so “${ins}” is not inserted: “${r}”, not “${w}”.`,
    stemEnd: (stem, c, r, w) => `The stem “${stem}” ends in “${c}”. After this stem ending “${r}” is used, not “${w}”.`,
    stemEndAfter: (stem, c, r, ar, w, aw) => `The stem “${stem}” ends in “${c}”. “${r}” is used ${ar}, while “${w}” is used ${aw}.`,
    afterOnly: (ar, aw, r, w) => `“${r}” is used ${ar}, while “${w}” is used ${aw}.`,
    stemEndNoStem: (r, w) => `The choice depends on the end of the stem. Here “${r}” is needed, not “${w}”.`,
    assimVoiceless: (stem, c, r, w) => `The stem “${stem}” ends in the voiceless consonant “${c}”, so the voiceless variant follows it: “${r}”, not “${w}”.`,
    assimVoiced: (stem, c, r, w) => `The stem “${stem}” ends in “${c}”, which is not voiceless, so the voiced variant is used: “${r}”, not “${w}”.`,
    assimNoStem: (r, w) => `The first consonant of the form is chosen by the last consonant of the stem. Here “${r}” is needed, not “${w}”.`,
    word: (w, wt, r, rt) => `You placed “${w}”${wt ? ' (“' + wt + '”)' : ''}, but “${r}”${rt ? ' (“' + rt + '”)' : ''} is needed.`,
    mixed: (w, wl, r, rl) => `You placed “${w}”${wl ? ' — ' + wl : ''}, but “${r}”${rl ? ' — ' + rl : ''} is needed here.`,
    missing: (b, l) => `The answer is missing the block “${b}”${l ? ' — ' + l : ''}.`,
    extra: (b, l) => `The answer has an extra block “${b}”${l ? ' — ' + l : ''}. It is not used in this sentence.`,
    order: (a, b) => `The blocks “${a}” and “${b}” are in the wrong places.`,
    orderMany: () => 'Several blocks are in the wrong places.',
    orderAffix: (stem, end) => `The ending “${end}” belongs to the stem “${stem}” and goes right after it.`,
    orderParticle: (stem, end) => `The particle “${end}” refers to the word “${stem}” and goes right after it.`,
    orderRule: (p) => `Compare the order with the translation: “${p}”${/[.!?]$/.test(p) ? '' : '.'} A Kazakh sentence usually goes: subject, then object, with the verb at the end.`,
  },
};

const TYPE_TITLE = { ending: 'typeEnding', particle: 'typeParticle', word: 'typeWord', mixed: 'typeMixed', order: 'typeOrder', missing: 'typeMissing', extra: 'typeExtra' };

/**
 * @param {{endings: Endings, stems?: Stems, grammar?: GrammarSection[]}} dicts
 */
export function createExplainer({ endings, stems, grammar }) {
  const groups = (endings && endings.groups) || [];
  const notes = (endings && endings.notes) || {};
  /** @type {Map<string, EndingGroup[]>} */
  const byForm = new Map();
  /** @type {Map<string, {ru: string, en: string}>} */
  const after = new Map();
  for (const g of groups) {
    for (const f of g.forms || []) {
      if (!byForm.has(f)) byForm.set(f, []);
      byForm.get(f).push(g);
    }
    for (const [f, text] of Object.entries(g.after || {})) after.set(f, text);
  }
  const stemMap = new Map((((stems && stems.stems) || [])).map((s) => [s.kk, s]));

  const isForm = (b) => b.startsWith('-') || byForm.has(b);
  const groupsOf = (b) => byForm.get(b) || [];
  const formLabel = (b, lang) => {
    const gs = groupsOf(b);
    if (!gs.length) return null;
    if (lang === 'en') return gs.map((g) => 'the ' + g.en).join(' or ');
    return gs.map((g) => g.ru).join(' или ');
  };
  const wordLabel = (b, lang) => {
    const s = stemMap.get(b);
    return (s && s[lang]) || null;
  };
  const label = (b, lang) => (isForm(b) ? formLabel(b, lang) : wordLabel(b, lang));
  const grammarOf = (...blocks) => {
    const ids = [];
    for (const b of blocks) for (const g of groupsOf(b)) if (g.grammar && !ids.includes(g.grammar)) ids.push(g.grammar);
    return ids;
  };
  const stemBefore = (blocks, pos) => {
    for (let i = pos - 1; i >= 0; i--) if (!isForm(blocks[i])) return blocks[i];
    return null;
  };

  /**
   * Потеряна ли пара «основа + форма»: форма стоит в ответе не сразу после своей основы.
   * Возвращает пару или null, если формы стоят на своих местах и дело только в порядке слов.
   */
  const lostPair = (correct, answer) => {
    for (let i = 0; i < correct.length; i++) {
      if (answer[i] === correct[i]) continue;
      const end = isForm(correct[i]) ? correct[i] : isForm(answer[i]) ? answer[i] : null;
      if (end === null) continue;
      const stem = stemBefore(correct, correct.indexOf(end));
      if (stem && stemBefore(answer, answer.indexOf(end)) !== stem) return { stem, end };
    }
    return null;
  };

  /** Подпись блока для подсказок и экранных дикторов. */
  const describe = (b, lang) => ({
    kind: b.startsWith('-') ? 'ending' : byForm.has(b) ? 'particle' : 'word',
    label: label(b, lang === 'en' ? 'en' : 'ru'),
    grammar: grammarOf(b),
  });

  /** Почему выбрана не та форма и какая нужна. */
  function explainForms(wrong, right, stem, lang) {
    const t = T[lang];
    const wf = body(wrong);
    const rf = body(right);
    const gW = groupsOf(wrong);
    const gR = groupsOf(right);
    const wl = formLabel(wrong, lang);
    const rl = formLabel(right, lang);
    const end = stem ? lastChar(stem) : '';
    const vowelEnd = stem ? isVowel(end) : false;
    const base = { wrong, right, wrongLabel: wl, rightLabel: rl };

    if (notes[wrong]) {
      return { ...base, rule: t.ruleNote, reason: t.note(notes[wrong][lang], right, rl), grammar: grammarOf(right) };
    }
    if (gW.length && gR.length && !gW.some((g) => gR.includes(g))) {
      return { ...base, rule: t.ruleGroup, reason: t.group(wrong, wl, right, rl), grammar: grammarOf(right, wrong) };
    }
    // Одна форма — начало или конец другой: не хватает части или, наоборот, лишняя.
    if (rf.endsWith(wf)) return { ...base, rule: t.ruleIncomplete, reason: t.incomplete(wrong, rf.slice(0, rf.length - wf.length), right), grammar: grammarOf(right) };
    if (wf.endsWith(rf)) return { ...base, rule: t.ruleExtraPart, reason: t.extraPart(wrong, wf.slice(0, wf.length - rf.length), right), grammar: grammarOf(right) };
    if (rf.startsWith(wf)) return { ...base, rule: t.ruleIncomplete, reason: t.incomplete(wrong, rf.slice(wf.length), right), grammar: grammarOf(right) };
    if (wf.startsWith(rf)) return { ...base, rule: t.ruleExtraPart, reason: t.extraPart(wrong, wf.slice(rf.length), right), grammar: grammarOf(right) };

    const hsW = hardSkeleton(wf);
    const hsR = hardSkeleton(rf);
    const vW = vowelCount(wf);
    const vR = vowelCount(rf);

    if (hsW === hsR && vW === vR) {
      const v = stem ? lastVowel(stem) : null;
      const rv = firstVowel(rf);
      const hard = rv ? BACK_VOWELS.includes(rv) : null;
      if (v && hard !== null && BACK_VOWELS.includes(v) === hard) {
        return { ...base, rule: t.ruleHarmony, reason: t.harmony(stem, v, hard, right, wrong), grammar: grammarOf(right) };
      }
      return { ...base, rule: t.ruleHarmony, reason: t.harmonyNoStem(right, wrong), grammar: grammarOf(right) };
    }

    // Формы одной группы, которые различаются не звучанием, а самим суффиксом.
    const gNote = gR.length === 1 && gR[0].note && gW.includes(gR[0]) ? gR[0].note[lang] : null;
    if (gNote) return { ...base, rule: t.ruleGroup, reason: t.groupNote(wl, right, rl, gNote), grammar: grammarOf(right) };

    if (vW !== vR || hsW.length !== hsR.length) {
      const aR = after.get(right);
      const aW = after.get(wrong);
      if (stem) {
        if (vowelEnd && rf.startsWith('й') && !wf.startsWith('й')) return { ...base, rule: t.ruleStemEnd, reason: t.consNeeded(stem, end, 'й', right, wrong), grammar: grammarOf(right) };
        if (vR > vW && !vowelEnd) return { ...base, rule: t.ruleStemEnd, reason: t.vowelNeeded(stem, end, right, wrong), grammar: grammarOf(right) };
        if (vR < vW && vowelEnd) return { ...base, rule: t.ruleStemEnd, reason: t.vowelNotNeeded(stem, end, right, wrong), grammar: grammarOf(right) };
        if (hsR.length > hsW.length && hsR.endsWith(hsW) && vowelEnd) {
          const ins = hsR.slice(0, hsR.length - hsW.length);
          return { ...base, rule: t.ruleStemEnd, reason: t.consNeeded(stem, end, ins, right, wrong), grammar: grammarOf(right) };
        }
        if (hsW.length > hsR.length && hsW.endsWith(hsR) && !vowelEnd) {
          const ins = hsW.slice(0, hsW.length - hsR.length);
          return { ...base, rule: t.ruleStemEnd, reason: t.consNotNeeded(stem, end, ins, right, wrong), grammar: grammarOf(right) };
        }
        if (aR && aW) return { ...base, rule: t.ruleStemEnd, reason: t.stemEndAfter(stem, end, right, aR[lang], wrong, aW[lang]), grammar: grammarOf(right) };
        return { ...base, rule: t.ruleStemEnd, reason: t.stemEnd(stem, end, right, wrong), grammar: grammarOf(right) };
      }
      if (aR && aW) return { ...base, rule: t.ruleStemEnd, reason: t.afterOnly(aR[lang], aW[lang], right, wrong), grammar: grammarOf(right) };
      return { ...base, rule: t.ruleStemEnd, reason: t.stemEndNoStem(right, wrong), grammar: grammarOf(right) };
    }

    if (hsW.length === hsR.length) {
      const pair = VOICING.find((p) => (p[0] === hsR[0] && p[1] === hsW[0]) || (p[1] === hsR[0] && p[0] === hsW[0]));
      if (pair) {
        let reason;
        if (stem && !vowelEnd) reason = VOICELESS.includes(end) ? t.assimVoiceless(stem, end, right, wrong) : t.assimVoiced(stem, end, right, wrong);
        else reason = t.assimNoStem(right, wrong);
        const rv = firstVowel(rf);
        const wv = firstVowel(wf);
        if (rv && wv && BACK_VOWELS.includes(rv) !== BACK_VOWELS.includes(wv)) {
          reason += ' ' + t.harmonyExtra(BACK_VOWELS.includes(rv), right);
        }
        return { ...base, rule: t.ruleAssimilation, reason, grammar: grammarOf(right) };
      }
    }

    const aR = after.get(right);
    const aW = after.get(wrong);
    if (stem && aR && aW) return { ...base, rule: t.ruleStemEnd, reason: t.stemEndAfter(stem, end, right, aR[lang], wrong, aW[lang]), grammar: grammarOf(right) };
    if (aR && aW) return { ...base, rule: t.ruleStemEnd, reason: t.afterOnly(aR[lang], aW[lang], right, wrong), grammar: grammarOf(right) };
    if (stem) return { ...base, rule: t.ruleStemEnd, reason: t.stemEnd(stem, end, right, wrong), grammar: grammarOf(right) };
    return { ...base, rule: t.ruleGroup, reason: t.groupUnknown(wrong, right, rl), grammar: grammarOf(right, wrong) };
  }

  /**
   * Разбирает ответ ученика.
   * @param {MorphItem} item
   * @param {string[]} answer
   * @param {string} [lang]
   * @returns {Explanation}
   */
  function explain(item, answer, lang) {
    const L = lang === 'en' ? 'en' : 'ru';
    const t = T[L];
    const correct = (item && item.blocks) || [];
    const prompt = (item[L] && item[L].prompt) || '';
    const hint = (item[L] && item[L].hint) || '';
    const solution = item.solution || withFinalMark(assemble(correct), prompt);
    if (sameSeq(answer, correct)) return { ok: true, title: '', issues: [], hint, solution, prompt };

    /** @type {Issue[]} */
    const issues = [];
    const slots = missingSlots(correct, answer);
    const extras = multisetDiff(answer, correct);

    extras.forEach((w, wi) => {
      const wPos = answer.indexOf(w);
      let best = null;
      let bestScore = -Infinity;
      for (const s of slots) {
        if (s.taken) continue;
        let score = isForm(w) === isForm(s.m) ? 10 : 0;
        if (isForm(w) && groupsOf(w).some((g) => groupsOf(s.m).includes(g))) score += 5;
        score -= Math.abs(s.pos - wPos) * 0.01;
        if (score > bestScore) {
          bestScore = score;
          best = s;
        }
      }
      /** @type {Issue} */
      const issue = { type: 'extra', pos: 1000 + wi, wrong: w, right: null, wrongLabel: label(w, L), rightLabel: null, rule: null, reason: '', grammar: [] };
      if (!best) {
        issue.reason = t.extra(w, issue.wrongLabel);
        issue.grammar = grammarOf(w);
      } else {
        best.taken = true;
        issue.pos = best.pos;
        issue.right = best.m;
        issue.rightLabel = label(best.m, L);
        if (isForm(w) && isForm(best.m)) {
          Object.assign(issue, explainForms(w, best.m, stemBefore(correct, best.pos), L));
          issue.type = w.startsWith('-') ? 'ending' : 'particle';
          issue.pos = best.pos;
        } else if (!isForm(w) && !isForm(best.m)) {
          issue.type = 'word';
          issue.rule = t.ruleWord;
          issue.reason = t.word(w, wordLabel(w, L), best.m, wordLabel(best.m, L));
        } else {
          issue.type = 'mixed';
          issue.reason = t.mixed(w, issue.wrongLabel, best.m, issue.rightLabel);
          issue.grammar = grammarOf(best.m, w);
        }
      }
      issues.push(issue);
    });

    slots.filter((s) => !s.taken).forEach((s) => {
      const l = label(s.m, L);
      issues.push({ type: 'missing', pos: s.pos, wrong: null, right: s.m, wrongLabel: null, rightLabel: l, rule: null, reason: t.missing(s.m, l), grammar: grammarOf(s.m) });
    });

    if (!extras.length && !slots.length) {
      const diff = [];
      for (let i = 0; i < correct.length; i++) if (answer[i] !== correct[i]) diff.push(i);
      const i = diff[0];
      const pair = lostPair(correct, answer);
      if (pair) {
        issues.push({
          type: 'order', pos: answer.indexOf(pair.end), wrong: null, right: pair.end,
          wrongLabel: null, rightLabel: label(pair.end, L), rule: t.ruleOrder,
          reason: pair.end.startsWith('-') ? t.orderAffix(pair.stem, pair.end) : t.orderParticle(pair.stem, pair.end), grammar: ['wordorder'],
        });
      } else {
        const head = diff.length > 2 ? t.orderMany() : t.order(answer[i], correct[i]);
        issues.push({
          type: 'order', pos: i, wrong: answer[i], right: correct[i],
          wrongLabel: label(answer[i], L), rightLabel: label(correct[i], L), rule: t.ruleOrder,
          reason: head + ' ' + t.orderRule(prompt), grammar: ['wordorder'],
        });
      }
    }

    issues.sort((a, b) => a.pos - b.pos);
    for (const is of issues) is.title = t[TYPE_TITLE[is.type]] || t.title;
    return { ok: false, title: t.title, issues, hint, solution, prompt };
  }

  return { explain, describe, isForm, label };
}