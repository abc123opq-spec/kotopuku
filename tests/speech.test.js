import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice, hasVoice, initVoices, speak } from '../js/speech.js';

test('声の一覧が空なら null', () => {
  assert.equal(pickVoice([], 'en-US'), null);
});

test('完全一致を優先する', () => {
  const voices = [{ lang: 'en-GB' }, { lang: 'en-US' }];
  assert.equal(pickVoice(voices, 'en-US'), voices[1]);
});

test('下線つきの言語コード（en_US）も一致とみなす', () => {
  const voices = [{ lang: 'en_US' }];
  assert.equal(pickVoice(voices, 'en-US'), voices[0]);
});

test('完全一致がなければ同じ言語の声', () => {
  const voices = [{ lang: 'fr-CA' }];
  assert.equal(pickVoice(voices, 'fr-FR'), voices[0]);
});

test('中国語は zh-HK と yue を使わない', () => {
  assert.equal(pickVoice([{ lang: 'zh-HK' }, { lang: 'yue-HK' }], 'zh-CN'), null);
  const voices = [{ lang: 'zh-HK' }, { lang: 'zh-TW' }];
  assert.equal(pickVoice(voices, 'zh-CN'), voices[1]);
});

test('ちがう言語の声は使わない', () => {
  assert.equal(pickVoice([{ lang: 'ja-JP' }], 'ko-KR'), null);
});

test('speechSynthesis がない環境では声なし', () => {
  assert.equal(hasVoice('en'), false);
});

// ここから下は、偽の speechSynthesis を置いて speak() を確かめる
function fakeSynth({ speaking = false, pending = false } = {}) {
  const synth = {
    speaking, pending, calls: [], spoken: [],
    getVoices: () => [{ lang: 'en-US', name: 'en' }],
    cancel() { synth.calls.push('cancel'); },
    resume() { synth.calls.push('resume'); },
    speak(u) { synth.calls.push('speak'); synth.spoken.push(u); },
  };
  globalThis.speechSynthesis = synth;
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  initVoices();
  return synth;
}

test('speak：何も読んでいないときは cancel を呼ばない（Safari で音が消えるため）', () => {
  const synth = fakeSynth();
  speak('Hello', 'en');
  assert.deepEqual(synth.calls, ['resume', 'speak']);
  assert.equal(synth.spoken[0].text, 'Hello');
  assert.equal(synth.spoken[0].rate, 0.9);
});

test('speak：読んでいるとき・待っているときは、cancel してから読む', () => {
  for (const busy of [{ speaking: true }, { pending: true }]) {
    const synth = fakeSynth(busy);
    speak('Hello', 'en', { slow: true });
    assert.deepEqual(synth.calls, ['cancel', 'resume', 'speak']);
    assert.equal(synth.spoken[0].rate, 0.6);
  }
});

test('speak：止められたときの error（interrupted・canceled）では onError を呼ばない', () => {
  const synth = fakeSynth();
  let errors = 0;
  speak('Hello', 'en', { onError: () => errors++ });
  synth.spoken[0].onerror({ error: 'interrupted' });
  synth.spoken[0].onerror({ error: 'canceled' });
  assert.equal(errors, 0);
});

test('speak：それ以外の error では onError を呼ぶ', () => {
  const synth = fakeSynth();
  let errors = 0;
  speak('Hello', 'en', { onError: () => errors++ });
  synth.spoken[0].onerror({ error: 'synthesis-failed' });
  assert.equal(errors, 1);
});

test('speak：声のない言語と、speak が例外を出すときは onError を呼ぶ', () => {
  const synth = fakeSynth();
  let errors = 0;
  speak('안녕하세요', 'ko', { onError: () => errors++ });
  assert.deepEqual(synth.calls, []);
  synth.speak = () => { throw new Error('x'); };
  speak('Hello', 'en', { onError: () => errors++ });
  assert.equal(errors, 2);
});
