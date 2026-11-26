// 声の判定と読み上げ。読み込んだだけでは speechSynthesis に触らない（Node のテストから読むため）。
import { getLang } from './langs.js';

const RATE = 0.9;
const RATE_SLOW = 0.6;

let voices = [];

const norm = (code) => String(code).replace(/_/g, '-').toLowerCase();

export function pickVoice(list, speechLang) {
  const want = norm(speechLang);
  const base = want.split('-')[0];
  return list.find((v) => norm(v.lang) === want)
    // 中国語は広東語（zh-HK）を使わない。yue は言語がちがうのでここで外れる
    ?? list.find((v) => norm(v.lang).split('-')[0] === base && norm(v.lang) !== 'zh-hk')
    ?? null;
}

// onChange：声の一覧が変わったとき（Chrome は一覧があとから届く）
export function initVoices(onChange) {
  const synth = globalThis.speechSynthesis;
  if (!synth) return;
  voices = synth.getVoices();
  synth.addEventListener?.('voiceschanged', () => {
    voices = synth.getVoices();
    onChange?.();
  });
}

function voiceFor(langId) {
  const lang = getLang(langId);
  return lang ? pickVoice(voices, lang.speech) : null;
}

export function hasVoice(langId) {
  return voiceFor(langId) !== null;
}

export function speak(text, langId, { slow = false, onError } = {}) {
  const synth = globalThis.speechSynthesis;
  const voice = voiceFor(langId);
  if (!synth || !voice) {
    onError?.();
    return;
  }
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang.replace(/_/g, '-');
    u.rate = slow ? RATE_SLOW : RATE;
    // 次の再生や画面の移動で止めたときの通知は、エラーとして扱わない
    u.onerror = (e) => {
      if (e.error !== 'interrupted' && e.error !== 'canceled') onError?.();
    };
    synth.speak(u);
  } catch {
    onError?.();
  }
}

export function stop() {
  try {
    globalThis.speechSynthesis?.cancel();
  } catch { /* 止めるものがないだけ */ }
}
