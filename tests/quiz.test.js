import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SESSION_LENGTH, buildSession, blankParts, isOrderCorrect } from '../js/quiz.js';
import { LANGS } from '../js/langs.js';

// 種つきの乱数（mulberry32）
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 単語5・文3のレッスン。sentences：文の数、blanks：穴埋めを付ける文の数、reading：読み方を付けるか
function makeLesson(name, { sentences = 3, blanks = 0, reading = false } = {}) {
  const items = [];
  for (let i = 0; i < 8 - sentences; i++) items.push({ text: `${name}w${i}`, ja: `${name}のことば${i}` });
  for (let i = 0; i < sentences; i++) {
    const item = { text: `I see ${name}s${i}.`, ja: `${name}の文${i}です。`, tokens: ['I', 'see', `${name}s${i}`] };
    if (i < blanks) item.blank = { index: 1, wrong: ['saw', 'sees', 'seeing'] };
    items.push(item);
  }
  if (reading) for (const item of items) item.reading = `r-${item.text}`;
  return { id: name, title: name, items };
}

const lesson = makeLesson('a');
const blankLesson = makeLesson('a', { blanks: 2 });
const others = [makeLesson('b'), makeLesson('c')].flatMap((l) => l.items);
const SEEDS = [1, 2, 3, 4, 5];
const build = (seed, hasVoice = true, l = lesson) =>
  buildSession(l, [...l.items, ...others], { hasVoice, random: seeded(seed) });
const count = (qs, type) => qs.filter((q) => q.type === type).length;
const counts = (qs) => ['blank', 'order', 'reverse', 'hear', 'choice', 'listen'].map((t) => count(qs, t));

// 総当たりでも使う、どのレッスンでも崩れてはいけない条件。words：選択肢になってよい外国語（同じレベルの単語）
function checkSession(qs, l, hasVoice, words) {
  assert.equal(qs.length, SESSION_LENGTH);
  const first = qs.slice(0, 8);
  const again = qs.slice(8);
  assert.deepEqual(new Set(first.map((q) => q.item)), new Set(l.items), '先頭8問で全項目が1回ずつ');
  for (const q of qs) {
    if (q.type === 'order') {
      assert.ok(q.item.tokens, 'order は文だけ');
      assert.deepEqual([...q.tiles].sort(), [...q.item.tokens].sort());
      continue;
    }
    assert.equal(q.choices.length, 4, `${q.type} の選択肢は4つ`);
    assert.equal(new Set(q.choices).size, 4, '選択肢に重複なし');
    assert.equal(q.choices.filter((c) => c === q.answer).length, 1, '正解はちょうど1つ');
    if (q.type === 'choice' || q.type === 'listen') {
      assert.equal(q.answer, q.item.ja);
    } else if (q.type === 'reverse' || q.type === 'hear') {
      assert.equal(q.item.tokens, undefined, `${q.type} は単語だけ`);
      assert.equal(q.answer, q.item.text);
      for (const c of q.choices) assert.ok(words.has(c), `${c} は単語の text ではない`);
    } else {
      assert.equal(q.type, 'blank');
      assert.equal(q.answer, q.item.tokens[q.item.blank.index]);
      assert.deepEqual([...q.choices].sort(), [q.answer, ...q.item.blank.wrong].sort());
    }
  }
  if (!hasVoice) assert.equal(count(qs, 'listen') + count(qs, 'hear'), 0, '声がないのに聞く問題がある');

  // 出し直しの4問：たがいに別の項目、文2・単語2、1回目と形がちがい、1回目は1〜5問目
  assert.equal(new Set(again.map((q) => q.item)).size, 4);
  assert.equal(again.filter((q) => q.item.tokens).length, 2);
  for (const q of again) {
    const at = first.findIndex((f) => f.item === q.item);
    assert.notEqual(q.type, first[at].type, '出し直しの形が1回目と同じ');
    assert.ok(at <= 4, `1回目が${at + 1}問目（間が3問あかない）`);
  }
  const blanks = qs.filter((q) => q.type === 'blank');
  assert.equal(new Set(blanks.map((q) => q.item)).size, blanks.length, '同じ文の穴埋めが2回');
}
const wordsOf = (items) => new Set(items.filter((it) => !it.tokens).map((it) => it.text));
const check = (qs, l, hasVoice) => checkSession(qs, l, hasVoice, wordsOf([...l.items, ...others]));

test('12問で、先頭8問に全項目が1回ずつ。出し直し4問は形がちがい、間が3問以上あく（4通り × 種20）', () => {
  assert.equal(SESSION_LENGTH, 12);
  for (let seed = 1; seed <= 20; seed++) {
    for (const l of [lesson, blankLesson]) for (const hasVoice of [true, false]) check(build(seed, hasVoice, l), l, hasVoice);
  }
});

test('内訳は設計書 12.3 の表のとおり（単語5・文3）', () => {
  //                                           穴 並 逆 聞字 意味 聞意
  for (const seed of SEEDS) {
    assert.deepEqual(counts(build(seed, true, blankLesson)), [2, 3, 3, 1, 1, 2]);
    assert.deepEqual(counts(build(seed, false, blankLesson)), [2, 3, 4, 0, 3, 0]);
    assert.deepEqual(counts(build(seed, true, lesson)), [0, 3, 3, 1, 1, 4]);
    assert.deepEqual(counts(build(seed, false, lesson)), [0, 3, 4, 0, 5, 0]);
  }
});

test('単語4・文4でも、穴埋め2・並べ替え3・逆向き3・聞いて文字1・意味を選ぶ1・聞いて意味2', () => {
  const l4 = makeLesson('d', { sentences: 4, blanks: 2 });
  for (const seed of SEEDS) {
    const qs = build(seed, true, l4);
    check(qs, l4, true);
    assert.deepEqual(counts(qs), [2, 3, 3, 1, 1, 2]);
  }
});

test('先頭8問：穴埋めなしは並べ替え3。穴埋め2文なら 穴埋め1・並べ替え2', () => {
  for (const seed of SEEDS) {
    assert.deepEqual(counts(build(seed).slice(0, 8)).slice(0, 2), [0, 3]);
    assert.deepEqual(counts(build(seed, true, blankLesson).slice(0, 8)).slice(0, 2), [1, 2]);
  }
});

test('穴埋めの2問は別の文で、1つは先頭8問、もう1つは出し直し', () => {
  for (const seed of SEEDS) {
    const qs = build(seed, true, blankLesson);
    assert.equal(count(qs.slice(0, 8), 'blank'), 1);
    assert.equal(count(qs.slice(8), 'blank'), 1);
    assert.equal(new Set(qs.filter((q) => q.type === 'blank').map((q) => q.item)).size, 2);
  }
});

test('並べ替えの札は tokens と同じ中身で、順番はちがう', () => {
  for (const seed of SEEDS) {
    for (const q of build(seed).filter((x) => x.type === 'order')) assert.notDeepEqual(q.tiles, q.item.tokens);
  }
});

test('訳を選ぶ形：誤答は、同じレッスンの同じ種類に3つ以上あればそこから取る', () => {
  const ja = lesson.items.filter((it) => !it.tokens).map((it) => it.ja);
  for (const seed of SEEDS) {
    for (const q of build(seed)) {
      if (!['choice', 'listen'].includes(q.type) || q.item.tokens) continue;
      for (const c of q.choices) assert.ok(ja.includes(c), `${c} は同じレッスンの単語ではない`);
    }
  }
});

test('訳を選ぶ形：同じ種類が足りないときは、同じレッスンの別種類から足す', () => {
  // 文は同じレッスンにほかに2つだけ → 3つ目は同じレッスンの単語から
  const ownJa = lesson.items.map((it) => it.ja);
  let seen = 0;
  for (const seed of SEEDS) {
    for (const q of build(seed)) {
      if (q.type !== 'listen' || !q.item.tokens) continue;
      seen++;
      for (const c of q.choices) assert.ok(ownJa.includes(c));
      assert.equal(q.choices.filter((c) => c.includes('の文')).length, 3);
    }
  }
  assert.ok(seen > 0);
});

test('外国語を選ぶ形：同じレッスンに単語が3つ以上あれば、誤答はすべて同じレッスンの単語', () => {
  const own = wordsOf(lesson.items);
  let seen = 0;
  for (const seed of SEEDS) {
    for (const q of build(seed).filter((x) => x.type === 'reverse' || x.type === 'hear')) {
      seen++;
      for (const c of q.choices) assert.ok(own.has(c), `${c} は同じレッスンの単語ではない`);
    }
  }
  assert.ok(seen > 0);
});

test('外国語を選ぶ形：正解と同じ訳・同じ読み方（大文字小文字ちがい）の単語は、選択肢に入らない', () => {
  // w0 と同じ訳の語、同じ読み方の語を、同じレッスンと同じレベルの両方に置く
  const l = makeLesson('a', { reading: true });
  const [w0, w1, w2] = l.items;
  w1.ja = w0.ja;
  w2.reading = w0.reading.toUpperCase();
  const level = [
    ...l.items,
    { text: 'same-ja', ja: w0.ja, reading: 'r-x' },
    { text: 'same-reading', ja: 'べつの訳', reading: w0.reading.toUpperCase() },
    ...makeLesson('b', { reading: true }).items,
  ];
  let seen = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const q of buildSession(l, level, { hasVoice: true, random: seeded(seed) })) {
      if ((q.type !== 'reverse' && q.type !== 'hear') || q.item !== w0) continue;
      seen++;
      assert.equal(q.choices.length, 4);
      for (const bad of [w1.text, w2.text, 'same-ja', 'same-reading']) assert.ok(!q.choices.includes(bad), `${bad} が選択肢にある`);
    }
  }
  assert.ok(seen > 0, 'w0 の逆向き・聞いて文字が1回も出ていない');
});

test('訳を選ぶ形：同じレベルに正解と同じ訳があっても、選択肢に同じ訳が2つ入らない', () => {
  const l = makeLesson('a');
  l.items[1].ja = l.items[0].ja;
  for (const seed of SEEDS) {
    for (const q of buildSession(l, [...l.items, { text: 'x', ja: l.items[0].ja }, ...others], { hasVoice: true, random: seeded(seed) })) {
      if (q.type !== 'choice' && q.type !== 'listen') continue;
      assert.equal(new Set(q.choices).size, 4);
    }
  }
});

test('札がすべて同じ文字でも止まらない', { timeout: 2000 }, () => {
  const same = makeLesson('e');
  same.items[5] = { text: 'no no no', ja: 'だめです。', tokens: ['no', 'no', 'no'] };
  assert.equal(build(1, true, same).length, SESSION_LENGTH);
});

test('blankParts：空欄の前・その語・後ろに切る', () => {
  const parts = (text, tokens, index) => blankParts({ text, tokens, blank: { index } });
  assert.deepEqual(parts('I watched a movie.', ['I', 'watched', 'a', 'movie'], 1), { before: 'I ', word: 'watched', after: ' a movie.' });
  assert.deepEqual(parts('What did you do?', ['what', 'did', 'you', 'do'], 0), { before: '', word: 'What', after: ' did you do?' });
  assert.deepEqual(parts('Comment ça va ?', ['comment', 'ça', 'va'], 2), { before: 'Comment ça ', word: 'va', after: ' ?' });
  assert.deepEqual(parts('我没去学校。', ['我', '没', '去', '学校'], 1), { before: '我', word: '没', after: '去学校。' });
  assert.deepEqual(parts('The cat likes the dog.', ['the', 'cat', 'likes', 'the', 'dog'], 3), { before: 'The cat likes ', word: 'the', after: ' dog.' });
  assert.deepEqual(parts('Yes, I am.', ['yes', 'I', 'am'], 2), { before: 'Yes, I ', word: 'am', after: '.' });
});

test('blankParts：位置を決められなければ null', () => {
  assert.equal(blankParts({ text: 'I watched a movie.', tokens: ['I', 'saw', 'a', 'movie'], blank: { index: 1 } }), null);
  assert.equal(blankParts({ text: 'I watched a movie.', tokens: ['I', 'watched', 'a', 'movie'], blank: { index: 4 } }), null);
  assert.equal(blankParts({ text: 'I watched a movie.', tokens: ['I', 'watched', 'a', 'movie'] }), null);
  assert.equal(blankParts({ text: 'Hello', blank: { index: 0 } }), null);
});

test('isOrderCorrect：同じ単語が2回出る文', () => {
  const item = { tokens: ['the', 'cat', 'likes', 'the', 'dog'] };
  assert.equal(isOrderCorrect(item, ['the', 'cat', 'likes', 'the', 'dog'], ' '), true);
  assert.equal(isOrderCorrect(item, ['the', 'dog', 'likes', 'the', 'cat'], ' '), false);
  assert.equal(isOrderCorrect(item, ['the', 'cat', 'likes', 'the'], ' '), false);
});

test('isOrderCorrect：中国語（つなぎ文字なし）', () => {
  const item = { tokens: ['我', '是', '学生'] };
  assert.equal(isOrderCorrect(item, ['我', '是', '学生'], ''), true);
  assert.equal(isOrderCorrect(item, ['学生', '是', '我'], ''), false);
});

test('総当たり：data/*.json の全レッスン × 種5つ × 声あり・なし', () => {
  const dir = new URL('../data/', import.meta.url);
  let lessons = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const data = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const level of data.levels) {
      const items = level.lessons.flatMap((l) => l.items);
      for (const l of level.lessons) {
        for (const seed of SEEDS) {
          for (const hasVoice of [true, false]) {
            const qs = buildSession(l, items, { hasVoice, random: seeded(seed) });
            checkSession(qs, l, hasVoice, wordsOf(items));
            assert.equal(count(qs, 'blank'), 2, `${l.id}: 穴埋めが2問でない`);
            assert.equal(count(qs, 'order'), 3, `${l.id}: 並べ替えが3問でない`);
            // 外国語を選ぶ形で、答えが2つにならない（同じ訳・同じ読み方の語が並ばない）
            for (const q of qs.filter((x) => x.type === 'reverse' || x.type === 'hear')) {
              for (const c of q.choices.filter((x) => x !== q.answer)) {
                const other = items.find((it) => it.text === c);
                assert.notEqual(other.ja, q.item.ja, `${l.id}: ${c} と ${q.answer} が同じ訳`);
                if (other.reading) assert.notEqual(other.reading.toLowerCase(), q.item.reading.toLowerCase(), `${l.id}: ${c} と ${q.answer} が同じ読み方`);
              }
            }
          }
        }
        lessons++;
      }
    }
  }
  assert.equal(lessons, LANGS.length * 25);
});
