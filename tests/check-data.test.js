import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { normalizeText, validateLang } from '../tools/check-data.js';
import { LANGS } from '../js/langs.js';

// 実データ：公開するファイルがそのまま検査を通ること
const dataDir = new URL('../data/', import.meta.url);

test('data/ の .json と言語表（LANGS）が1対1で合っている', () => {
  const files = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(files, LANGS.map((l) => `${l.id}.json`).sort());
});

for (const { id } of LANGS) {
  test(`実データ data/${id}.json はエラーなし`, () => {
    const data = JSON.parse(readFileSync(new URL(`${id}.json`, dataDir), 'utf8'));
    assert.deepEqual(validateLang(data, id).errors, []);
  });
}

// 正しいデータ：5レベル × 5レッスン × 8項目（単語5・文3）
function make(lang) {
  const zh = lang === 'zh';
  let k = 0;
  const levels = [1, 2, 3, 4, 5].map((lv) => ({
    id: `l${lv}`,
    lessons: [1, 2, 3, 4, 5].map((n) => {
      k++;
      const items = [];
      for (let i = 0; i < 5; i++) {
        items.push(zh
          ? { text: `词${k}x${i}`, reading: `cí${k}x${i}`, ja: `ことば${k}-${i}` }
          : { text: `word${k}x${i}`, ja: `ことば${k}-${i}` });
      }
      for (let i = 5; i < 8; i++) {
        items.push(zh
          ? { text: `我是学${k}x${i}。`, reading: `wǒ shì xué${k}x${i}`, ja: `文${k}-${i}です。`, tokens: ['我', '是', `学${k}x${i}`] }
          : { text: `This is n${k}x${i}.`, ja: `文${k}-${i}です。`, tokens: ['this', 'is', `n${k}x${i}`] });
      }
      return { id: `${lang}-l${lv}-0${n}`, title: 'あいさつ', items };
    }),
  }));
  return { lang, levels };
}

const lesson = (d, lv = 0, n = 0) => d.levels[lv].lessons[n];
const items = (d, lv = 0, n = 0) => lesson(d, lv, n).items;

test('正しいデータはエラーなし（en・zh）', () => {
  for (const lang of ['en', 'zh']) {
    assert.deepEqual(validateLang(make(lang), lang), { errors: [], warnings: [] });
  }
});

test('normalizeText は句読点を除き、空白をまとめ、小文字にする', () => {
  assert.equal(normalizeText('Comment ça va ?'), 'comment ça va');
  assert.equal(normalizeText('我是学生。'), '我是学生');
  assert.equal(normalizeText('  Hello,   World!  '), 'hello world');
});

const broken = [
  ['lang がファイル名とちがう', 'en', (d) => { d.lang = 'fr'; }],
  ['レベルが4つ', 'en', (d) => { d.levels.pop(); }],
  ['レッスンが4つ', 'en', (d) => { d.levels[2].lessons.pop(); }],
  ['ID の言語ちがい', 'en', (d) => { lesson(d).id = 'fr-l1-01'; }],
  ['ID の順番ちがい', 'en', (d) => { lesson(d, 0, 1).id = 'en-l1-03'; }],
  ['項目が7つ', 'en', (d) => { items(d).shift(); }],
  ['文が2つ', 'en', (d) => { delete items(d)[7].tokens; }],
  ['title に漢字', 'en', (d) => { lesson(d).title = '挨拶'; }],
  ['title がない', 'en', (d) => { delete lesson(d).title; }],
  ['知らないキー reeding', 'en', (d) => { items(d)[0].reeding = 'x'; }],
  ['text の末尾に空白', 'en', (d) => { items(d)[0].text += ' '; }],
  ['ja に全角スペース', 'en', (d) => { items(d)[0].ja = 'こと　ば'; }],
  ['ja が空', 'en', (d) => { items(d)[0].ja = ''; }],
  ['en に reading がある', 'en', (d) => { items(d)[0].reading = 'x'; }],
  ['zh に reading がない', 'zh', (d) => { delete items(d)[0].reading; }],
  ['tokens が2個', 'en', (d) => { items(d)[5].text = 'This is.'; items(d)[5].tokens = ['this', 'is']; }],
  ['tokens の要素に空白', 'en', (d) => { items(d)[5].tokens = ['this is', 'n1x5', 'x']; }],
  ['tokens と text が合わない', 'en', (d) => { items(d)[5].tokens = ['this', 'was', 'n1x5']; }],
  ['zh の reading の区切りが tokens と数ちがい', 'zh', (d) => { items(d)[5].reading = 'wǒshì xué1x5'; }],
  ['同じレッスンに同じ ja', 'en', (d) => { items(d)[1].ja = items(d)[0].ja; }],
  ['ファイル内に同じ text', 'en', (d) => { items(d, 3, 2)[0].text = items(d)[0].text; }],
  ['曲がったアポストロフィ', 'en', (d) => { items(d)[0].text = 'it’s'; }],
  ['zh の text に半角 ?', 'zh', (d) => { items(d)[5].text = '我是学1x5?'; }],
  ['en の text に全角 ？', 'en', (d) => { items(d)[5].text = 'This is n1x5？'; }],
];

for (const [name, lang, breakIt] of broken) {
  test(`エラーになる：${name}`, () => {
    const d = make(lang);
    breakIt(d);
    const { errors } = validateLang(d, lang);
    assert.ok(errors.length >= 1, 'エラーが出ていない');
  });
}

test('エラーの先頭にレッスン ID と項目の text が入る', () => {
  const d = make('en');
  items(d)[0].reeding = 'x';
  const { errors } = validateLang(d, 'en');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^en-l1-01 「word1x0」/);
});

test('同じレベルの別レッスンに同じ ja は警告1件（エラーなし）', () => {
  const d = make('en');
  items(d, 0, 1)[0].ja = items(d)[0].ja;
  const { errors, warnings } = validateLang(d, 'en');
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
});
