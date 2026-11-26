import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice, hasVoice } from '../js/speech.js';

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
