import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildSession, isOrderCorrect } from '../js/quiz.js';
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

// 単語5・文3（sentences で文の数を変えられる）のレッスン
function makeLesson(name, sentences = 3) {
  const items = [];
  for (let i = 0; i < 8 - sentences; i++) items.push({ text: `${name}w${i}`, ja: `${name}のことば${i}` });
  for (let i = 0; i < sentences; i++) {
    items.push({ text: `I see ${name}s${i}.`, ja: `${name}の文${i}です。`, tokens: ['I', 'see', `${name}s${i}`] });
  }
  return { id: name, title: name, items };
}

const lesson = makeLesson('a');
const levelItems = [lesson, makeLesson('b'), makeLesson('c')].flatMap((l) => l.items);
const SEEDS = [1, 2, 3, 4, 5];
const build = (seed, hasVoice = true, l = lesson, lv = levelItems) =>
  buildSession(l, lv, { hasVoice, random: seeded(seed) });

// 総当たりでも使う、どのレッスンでも崩れてはいけない条件
function checkSession(qs, l, hasVoice) {
  assert.equal(qs.length, 10);
  assert.deepEqual(new Set(qs.slice(0, 8).map((q) => q.item)), new Set(l.items), '先頭8問で全項目が1回ずつ');
  for (const q of qs) {
    if (q.type === 'order') {
      assert.ok(q.item.tokens, 'order は文だけ');
      assert.deepEqual([...q.tiles].sort(), [...q.item.tokens].sort());
    } else {
      assert.ok(['choice', 'listen'].includes(q.type));
      assert.equal(q.choices.length, 4);
      assert.equal(new Set(q.choices).size, 4, '選択肢に重複なし');
      assert.equal(q.answer, q.item.ja);
      assert.equal(q.choices.filter((c) => c === q.answer).length, 1);
    }
  }
  if (!hasVoice) assert.equal(qs.filter((q) => q.type === 'listen').length, 0);
}

test('10問で、先頭8問に全項目が1回ずつ。選択肢は4つで重複なし', () => {
  for (const seed of SEEDS) checkSession(build(seed), lesson, true);
});

test('並べ替えは先頭8問のうち3問。札は tokens と同じ中身で、順番はちがう', () => {
  for (const seed of SEEDS) {
    const orders = build(seed).slice(0, 8).filter((q) => q.type === 'order');
    assert.equal(orders.length, 3);
    for (const q of orders) assert.notDeepEqual(q.tiles, q.item.tokens);
  }
});

test('文が4つでも並べ替えは3問', () => {
  const l4 = makeLesson('d', 4);
  for (const seed of SEEDS) {
    const qs = build(seed, true, l4, l4.items);
    checkSession(qs, l4, true);
    assert.equal(qs.slice(0, 8).filter((q) => q.type === 'order').length, 3);
  }
});

test('残りの5項目は 選ぶ3・聞く2', () => {
  const first8 = build(1).slice(0, 8);
  assert.equal(first8.filter((q) => q.type === 'choice').length, 3);
  assert.equal(first8.filter((q) => q.type === 'listen').length, 2);
});

test('末尾2問は、同じ項目の1回目と形式がちがう', () => {
  for (const seed of SEEDS) {
    const qs = build(seed);
    assert.notEqual(qs[8].item, qs[9].item);
    for (const q of qs.slice(8)) {
      const first = qs.slice(0, 8).find((f) => f.item === q.item);
      assert.notEqual(q.type, first.type);
    }
  }
});

test('声がないときは「聞く」が0問', () => {
  for (const seed of SEEDS) checkSession(build(seed, false), lesson, false);
});

test('誤答は、同じレッスンの同じ種類に3つ以上あればそこから取る', () => {
  for (const seed of SEEDS) {
    for (const q of build(seed)) {
      if (q.type === 'order' || q.item.tokens) continue; // 単語は同じレッスンにほかに4つある
      const words = lesson.items.filter((it) => !it.tokens).map((it) => it.ja);
      for (const c of q.choices) assert.ok(words.includes(c), `${c} は同じレッスンの単語ではない`);
    }
  }
});

test('同じ種類が足りないときは、同じレッスンの別種類、同じレベルの順に足す', () => {
  // 文は同じレッスンにほかに2つだけ → 3つ目は同じレッスンの単語から
  const ownJa = lesson.items.map((it) => it.ja);
  for (const seed of SEEDS) {
    for (const q of build(seed, false)) {
      if (q.type !== 'choice' || !q.item.tokens) continue;
      for (const c of q.choices) assert.ok(ownJa.includes(c));
      assert.equal(q.choices.filter((c) => c.includes('の文')).length, 3);
    }
  }
});

test('同じレベルに正解と同じ訳があっても、選択肢に同じ訳が2つ入らない', () => {
  const small = { id: 's', title: 's', items: lesson.items.slice(0, 2).concat(lesson.items.slice(5)) };
  const others = [0, 1, 2, 3].map((i) => ({ text: `x${i}`, ja: i < 2 ? small.items[0].ja : 'おなじ' }));
  for (const seed of SEEDS) {
    const qs = buildSession(small, [...small.items, ...others], { hasVoice: false, random: seeded(seed) });
    for (const q of qs) {
      if (q.type === 'order') continue;
      assert.equal(new Set(q.choices).size, q.choices.length);
      assert.equal(q.choices.filter((c) => c === q.answer).length, 1);
    }
  }
});

test('札がすべて同じ文字でも止まらない', { timeout: 2000 }, () => {
  const same = makeLesson('e');
  same.items[5] = { text: 'no no no', ja: 'だめです。', tokens: ['no', 'no', 'no'] };
  assert.equal(build(1, true, same, same.items).length, 10);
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
  let count = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const data = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const level of data.levels) {
      const items = level.lessons.flatMap((l) => l.items);
      for (const l of level.lessons) {
        for (const seed of SEEDS) {
          for (const hasVoice of [true, false]) {
            checkSession(buildSession(l, items, { hasVoice, random: seeded(seed) }), l, hasVoice);
          }
        }
        count++;
      }
    }
  }
  assert.equal(count, LANGS.length * 25);
});
