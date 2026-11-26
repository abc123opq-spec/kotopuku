import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, save, completeLesson, currentStreak, localDate, reset, latest } from '../js/store.js';

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
const brokenStorage = {
  getItem() { throw new Error('no'); },
  setItem() { throw new Error('no'); },
  removeItem() { throw new Error('no'); },
};
const FIRST = { v: 1, done: {}, points: 0, streak: { count: 0, last: null } };

test('空の storage は最初の形', () => {
  assert.deepEqual(load(fakeStorage()), { state: FIRST, saved: true });
});

test('レッスンを終えるとポイント・最高点・続けた日数が入る', () => {
  const before = load(fakeStorage()).state;
  const s = completeLesson(before, 'en-l1-01', 9, '2026-11-26');
  assert.equal(s.points, 90);
  assert.equal(s.done['en-l1-01'].best, 9);
  assert.deepEqual(s.streak, { count: 1, last: '2026-11-26' });
  assert.deepEqual(before, FIRST, '元の state は変えない');
});

test('同じ日にもう一度：ポイントは足し、最高点と日数はそのまま', () => {
  let s = completeLesson(FIRST, 'en-l1-01', 9, '2026-11-26');
  s = completeLesson(s, 'en-l1-01', 7, '2026-11-26');
  assert.equal(s.points, 160);
  assert.equal(s.done['en-l1-01'].best, 9);
  assert.equal(s.streak.count, 1);
});

test('翌日は +1、2日あくと 1 に戻る', () => {
  let s = completeLesson(FIRST, 'en-l1-01', 9, '2026-11-26');
  s = completeLesson(s, 'en-l1-01', 9, '2026-11-27');
  assert.equal(s.streak.count, 2);
  s = completeLesson(s, 'en-l1-01', 9, '2026-11-30');
  assert.deepEqual(s.streak, { count: 1, last: '2026-11-30' });
});

test('月と年をまたいでも +1', () => {
  const s = { ...FIRST, streak: { count: 4, last: '2026-12-31' } };
  assert.equal(completeLesson(s, 'en-l1-01', 5, '2027-01-01').streak.count, 5);
  const feb = { ...FIRST, streak: { count: 2, last: '2028-02-29' } };
  assert.equal(completeLesson(feb, 'en-l1-01', 5, '2028-03-01').streak.count, 3);
});

test('currentStreak：今日・きのうは count、それより前は 0', () => {
  const s = { ...FIRST, streak: { count: 3, last: '2026-11-26' } };
  assert.equal(currentStreak(s, '2026-11-26'), 3);
  assert.equal(currentStreak(s, '2026-11-27'), 3);
  assert.equal(currentStreak(s, '2026-11-28'), 0);
  assert.equal(currentStreak(FIRST, '2026-11-26'), 0);
});

test('save したものを load すると同じ中身', () => {
  const storage = fakeStorage();
  const s = completeLesson(FIRST, 'zh-l1-01', 8, '2026-11-26');
  assert.equal(save(s, storage), true);
  assert.deepEqual(load(storage), { state: s, saved: true });
});

test('こわれた文字列は kotopuku.bak に退避して、最初の形で始める', () => {
  const storage = fakeStorage({ kotopuku: '{oops' });
  assert.deepEqual(load(storage).state, FIRST);
  assert.equal(storage.map.get('kotopuku.bak'), '{oops');
});

test('v が 1 でないものも退避する', () => {
  const storage = fakeStorage({ kotopuku: '{"v":2}' });
  assert.deepEqual(load(storage).state, FIRST);
  assert.equal(storage.map.get('kotopuku.bak'), '{"v":2}');
});

test('形がこわれている（done がない、null）ものも退避する', () => {
  for (const raw of ['{"v":1}', 'null', '{"v":1,"done":{},"points":"x","streak":{}}']) {
    const storage = fakeStorage({ kotopuku: raw });
    assert.deepEqual(load(storage).state, FIRST);
    assert.equal(storage.map.get('kotopuku.bak'), raw);
  }
});

test('完了の記録に点数（best）がないものも退避する', () => {
  const rest = ',"points":10,"streak":{"count":1,"last":"2026-11-26"}}';
  for (const done of ['{"en-l1-01":true}', '{"en-l1-01":{}}', '{"en-l1-01":{"best":"9"}}', '{"en-l1-01":null}']) {
    const raw = `{"v":1,"done":${done}${rest}`;
    const storage = fakeStorage({ kotopuku: raw });
    assert.deepEqual(load(storage).state, FIRST);
    assert.equal(storage.map.get('kotopuku.bak'), raw);
  }
});

test('例外を投げる storage でも落ちない', () => {
  assert.deepEqual(load(brokenStorage), { state: FIRST, saved: false });
  assert.equal(save(FIRST, brokenStorage), false);
  assert.doesNotThrow(() => reset(brokenStorage));
});

test('storage がない（undefined）ときも落ちない', () => {
  assert.equal(load(undefined).saved, false);
  assert.equal(save(FIRST, undefined), false);
});

test('reset は kotopuku を消す', () => {
  const storage = fakeStorage({ kotopuku: '{"v":1}' });
  reset(storage);
  assert.equal(storage.map.has('kotopuku'), false);
});

test('localDate は端末の現地日付', () => {
  assert.equal(localDate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(localDate(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});

// 結果画面と同じ手順：読み直す → 積む → 保存する
function finish(app, lessonId, correct, storage) {
  app.state = completeLesson(latest(app.state, app.saved, storage), lessonId, correct, '2026-11-26');
  app.saved = save(app.state, storage);
}

test('latest：書き込みだけ失敗する端末でも、2レッスン続けて積み上がる', () => {
  const old = '{"v":1,"done":{"fr-l1-01":{"best":5}},"points":50,"streak":{"count":1,"last":"2026-11-25"}}';
  const storage = { getItem: () => old, setItem() { throw new Error('full'); }, removeItem() {} };
  const app = load(storage);
  finish(app, 'en-l1-01', 9, storage);
  finish(app, 'en-l1-02', 8, storage);
  assert.deepEqual(Object.keys(app.state.done), ['fr-l1-01', 'en-l1-01', 'en-l1-02']);
  assert.equal(app.state.points, 50 + 90 + 80);
  assert.equal(app.saved, false);
});

test('latest：ふつうの端末では、別のタブで進めた分を読み直して残す', () => {
  const storage = fakeStorage();
  const app = load(storage);
  finish(app, 'en-l1-01', 9, storage);
  save(completeLesson(load(storage).state, 'zh-l1-01', 7, '2026-11-26'), storage); // 別のタブ
  finish(app, 'en-l1-02', 8, storage);
  assert.deepEqual(Object.keys(load(storage).state.done), ['en-l1-01', 'zh-l1-01', 'en-l1-02']);
  assert.equal(load(storage).state.points, 240);
});

test('latest：localStorage が使えない端末でも積み上がる', () => {
  for (const storage of [brokenStorage, undefined]) {
    const app = load(storage);
    finish(app, 'en-l1-01', 9, storage);
    finish(app, 'en-l1-02', 8, storage);
    assert.deepEqual(Object.keys(app.state.done), ['en-l1-01', 'en-l1-02']);
    assert.equal(app.state.points, 170);
  }
});
