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

// 正しいデータ：5レベル × 5レッスン × 8項目（単語5・文3）。各レッスンの2文に穴埋めが付く（blanks: false で付けない）
function make(lang, { blanks = true } = {}) {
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
      if (blanks) {
        for (const item of items.slice(5, 7)) item.blank = { index: 1, wrong: zh ? ['不', '没', '很'] : ['are', 'am', 'was'] };
      }
      return { id: `${lang}-l${lv}-0${n}`, title: '自己紹介', items };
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
  ['title が空', 'en', (d) => { lesson(d).title = ''; }],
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

// ---- 穴埋め（blank）
const withBlanks = make;

test('穴埋めを2文ずつ付けた正しいデータはエラーなし（en・zh）', () => {
  for (const lang of ['en', 'zh']) {
    assert.deepEqual(validateLang(withBlanks(lang), lang), { errors: [], warnings: [] });
  }
});

test('穴埋めがどのレッスンにもないデータは、レッスンごとにエラー（1レッスンにちょうど2文）', () => {
  const { errors } = validateLang(make('en', { blanks: false }), 'en');
  assert.equal(errors.length, 25);
  assert.match(errors[0], /^en-l1-01: 穴埋め/);
});

test('穴埋めが1レッスンだけ足りないデータは、そのレッスンの1件だけエラー', () => {
  const d = make('en');
  for (const item of items(d, 4, 4)) delete item.blank;
  const { errors } = validateLang(d, 'en');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^en-l5-05: 穴埋め/);
});

const brokenBlank = [
  ['単語（tokens なし）に blank', (d) => { items(d)[0].blank = { index: 0, wrong: ['a', 'b', 'c'] }; delete items(d)[5].blank; }],
  ['blank に知らないキー wrng', (d) => { items(d)[5].blank.wrng = []; }],
  ['blank がオブジェクトでない', (d) => { items(d)[5].blank = 1; }],
  ['index が -1', (d) => { items(d)[5].blank.index = -1; }],
  ['index が札の数と同じ', (d) => { items(d)[5].blank.index = 3; }],
  ['index が 1.5', (d) => { items(d)[5].blank.index = 1.5; }],
  ['index が文字列', (d) => { items(d)[5].blank.index = '1'; }],
  ['wrong が2つ', (d) => { items(d)[5].blank.wrong = ['are', 'am']; }],
  ['wrong が4つ', (d) => { items(d)[5].blank.wrong = ['are', 'am', 'was', 'were']; }],
  ['wrong が配列でない', (d) => { items(d)[5].blank.wrong = 'are'; }],
  ['wrong に空文字', (d) => { items(d)[5].blank.wrong[0] = ''; }],
  ['wrong に空白入り', (d) => { items(d)[5].blank.wrong[0] = 'to watch'; }],
  ['wrong に句読点入り', (d) => { items(d)[5].blank.wrong[0] = 'watch.'; }],
  ['wrong に曲がったアポストロフィ', (d) => { items(d)[5].blank.wrong[0] = 'isn’t'; }],
  ['wrong に同じ語が2つ', (d) => { items(d)[5].blank.wrong = ['are', 'Are', 'am']; }],
  ['wrong に正解と同じ語（大文字小文字ちがい）', (d) => { items(d)[5].blank.wrong[0] = 'IS'; }],
  ['誤答を入れると、同じファイルの別の文と同じになる', (d) => {
    Object.assign(items(d, 3, 2)[7], { text: 'This WAS n1x5!', tokens: ['this', 'was', 'n1x5'] });
  }],
  ['1レッスンに blank が1つ', (d) => { delete items(d)[5].blank; }],
  ['1レッスンに blank が3つ', (d) => { items(d)[7].blank = { index: 1, wrong: ['are', 'am', 'was'] }; }],
];

for (const [name, breakIt] of brokenBlank) {
  test(`エラーになる：${name}`, () => {
    const d = withBlanks('en');
    breakIt(d);
    assert.ok(validateLang(d, 'en').errors.length >= 1, 'エラーが出ていない');
  });
}

test('穴埋めのエラーは1件ずつ出る（1か所こわすと1件）', () => {
  const d = withBlanks('en');
  items(d)[5].blank.wrong[0] = 'to watch';
  const { errors } = validateLang(d, 'en');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^en-l1-01 「This is n1x5\.」/);
});

test('警告：zh で、同じレベルの単語2つが同じ読み方・別の text', () => {
  const d = withBlanks('zh');
  items(d, 0, 1)[0].reading = items(d)[0].reading.toUpperCase();
  const { errors, warnings } = validateLang(d, 'zh');
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
});

test('警告：fr で、同じレッスンの単語に ou と où', () => {
  const d = withBlanks('fr');
  items(d)[0].text = 'ou';
  items(d)[1].text = 'Où';
  const { errors, warnings } = validateLang(d, 'fr');
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
});

test('警告にならない：同じつづりでも別のレッスン、同じ読み方でも別のレベル', () => {
  const fr = withBlanks('fr');
  items(fr)[0].text = 'ou';
  items(fr, 0, 1)[0].text = 'où';
  assert.deepEqual(validateLang(fr, 'fr').warnings, []);
  const zh = withBlanks('zh');
  items(zh, 1, 0)[0].reading = items(zh)[0].reading;
  assert.deepEqual(validateLang(zh, 'zh').warnings, []);
});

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
