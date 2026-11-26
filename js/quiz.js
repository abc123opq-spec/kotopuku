// 問題を作る・判定する（画面に触らない）。作り方は設計書 5 章。

const ORDER_MAX = 3;
const REVIEW = 2;
const CHOICES = 4;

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

function makeChoices(item, lesson, levelItems, random) {
  const sameKind = (it) => Boolean(it.tokens) === Boolean(item.tokens);
  const inLesson = lesson.items.filter((it) => it !== item);
  const tiers = [
    inLesson.filter(sameKind),
    inLesson.filter((it) => !sameKind(it)),
    levelItems.filter((it) => !lesson.items.includes(it)),
  ];
  const choices = [item.ja];
  for (const tier of tiers) {
    for (const it of shuffle(tier, random)) {
      if (choices.length < CHOICES && !choices.includes(it.ja)) choices.push(it.ja);
    }
  }
  return shuffle(choices, random);
}

export function buildSession(lesson, levelItems, { hasVoice, random = Math.random }) {
  const question = (type, item) => {
    if (type === 'listen' && !hasVoice) type = 'choice';
    return type === 'order'
      ? { type, item, tiles: mixTiles(item.tokens, random) }
      : { type, item, choices: makeChoices(item, lesson, levelItems, random), answer: item.ja };
  };

  const ordered = shuffle(lesson.items.filter((it) => it.tokens), random).slice(0, ORDER_MAX);
  const rest = lesson.items.filter((it) => !ordered.includes(it));
  const first = shuffle([
    ...ordered.map((it) => question('order', it)),
    ...rest.map((it, i) => question(i % 2 ? 'listen' : 'choice', it)),
  ], random);

  // 残り2問は、1回目とちがう形式で（聞く → 選ぶ、それ以外 → 聞く）
  const again = shuffle(first, random).slice(0, REVIEW)
    .map((q) => question(q.type === 'listen' ? 'choice' : 'listen', q.item));
  return [...first, ...again];
}

export function isOrderCorrect(item, picked, joiner) {
  return picked.join(joiner) === item.tokens.join(joiner);
}
