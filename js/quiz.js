// 問題を作る・判定する（画面に触らない）。組み方は設計書 12.3、選択肢は 12.4。

// 1回の問題数。全8項目を1回ずつ＋形を替えた出し直し4問
export const SESSION_LENGTH = 12;
const CHOICES = 4;
// 単語に割り当てる形の順（混ぜた単語に、先頭から当てる）
const WORD_TYPES = ['reverse', 'hear', 'choice', 'reverse', 'listen'];

function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function mixTiles(tokens, random) {
  // 札がすべて同じ文字だと、ちがう順にできないので混ぜ直さない
  if (new Set(tokens).size < 2) return [...tokens];
  let tiles;
  do tiles = shuffle(tokens, random);
  while (tiles.every((t, i) => t === tokens[i]));
  return tiles;
}

const sameReading = (a, b) => Boolean(a.reading) && a.reading.toLowerCase() === b.reading?.toLowerCase();

// foreign：外国語（単語の text）を選ばせるか。false なら日本語訳を選ばせる
function makeChoices(item, lesson, levelItems, random, foreign) {
  const sameKind = (it) => Boolean(it.tokens) === Boolean(item.tokens);
  const inLesson = lesson.items.filter((it) => it !== item);
  const outside = levelItems.filter((it) => !lesson.items.includes(it));
  const tiers = foreign
    ? [inLesson.filter(sameKind), outside.filter(sameKind)] // 文は候補にしない
    : [inLesson.filter(sameKind), inLesson.filter((it) => !sameKind(it)), outside];
  const key = foreign ? 'text' : 'ja';
  const choices = [item[key]];
  for (const tier of tiers) {
    for (const it of shuffle(tier, random)) {
      if (choices.length >= CHOICES || choices.includes(it[key])) continue;
      // 外国語を選ぶ形では、訳が同じ語（どちらも正解）と読み方が同じ語（聞き分けられない）を外す
      if (foreign && (it.ja === item.ja || sameReading(it, item))) continue;
      choices.push(it[key]);
    }
  }
  return shuffle(choices, random);
}

// 穴埋めの文を、空欄の前・空欄の語・後ろに切る。位置を決められなければ null
export function blankParts(item) {
  const index = item.blank?.index;
  if (!item.tokens || !Number.isInteger(index) || index < 0 || index >= item.tokens.length) return null;
  const lower = item.text.toLowerCase();
  let from = 0;
  for (let i = 0; i <= index; i++) {
    const at = lower.indexOf(item.tokens[i].toLowerCase(), from);
    if (at < 0) return null;
    from = at + item.tokens[i].length;
    if (i === index) return { before: item.text.slice(0, at), word: item.text.slice(at, from), after: item.text.slice(from) };
  }
  return null;
}

export function buildSession(lesson, levelItems, { hasVoice, random = Math.random }) {
  const question = (type, item) => {
    // 声がないときは、聞く形を文字の形に替える
    if (!hasVoice) type = { listen: 'choice', hear: 'reverse' }[type] ?? type;
    if (type === 'order') return { type, item, tiles: mixTiles(item.tokens, random) };
    if (type === 'blank') {
      const answer = item.tokens[item.blank.index];
      return { type, item, choices: shuffle([answer, ...item.blank.wrong], random), answer };
    }
    const foreign = type === 'reverse' || type === 'hear';
    return { type, item, choices: makeChoices(item, lesson, levelItems, random, foreign), answer: foreign ? item.text : item.ja };
  };

  // 文：穴埋めのある文を先に並べる。先頭が文A、次が文B
  const sentences = shuffle(lesson.items.filter((it) => it.tokens), random)
    .sort((a, b) => Boolean(b.blank) - Boolean(a.blank));
  const words = shuffle(lesson.items.filter((it) => !it.tokens), random);
  const [a, b] = sentences;
  const first = [
    question(a.blank ? 'blank' : 'order', a),
    question('order', b),
    // 3つ目の文は並べ替え（文Aが穴埋めなら、並べ替えは先頭8問で2つになる）。4つ目があれば聞いて意味
    ...sentences.slice(2).map((it, i) => question(i === 0 ? 'order' : 'listen', it)),
    ...words.map((it, i) => question(WORD_TYPES[i], it)),
  ];

  // 出し直し：必ず1回目とちがう形で（文A・文B・「意味を選ぶ」の単語・「逆向き」の単語）
  const again = [
    question(a.blank ? 'order' : 'listen', a),
    question(b.blank ? 'blank' : 'listen', b),
    question('reverse', words[2]),
    question('listen', words[0]),
  ];

  // 出し直す4項目の1回目とほかの1問を1〜5問目に置く（同じ項目の間が3問以上あく）
  const early = first.filter((q) => again.some((r) => r.item === q.item));
  const late = shuffle(first.filter((q) => !early.includes(q)), random);
  return [...shuffle([...early, late[0]], random), ...shuffle(late.slice(1), random), ...shuffle(again, random)];
}

export function isOrderCorrect(item, picked, joiner) {
  return picked.join(joiner) === item.tokens.join(joiner);
}
