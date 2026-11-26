// 声の判定と読み上げ。読み込んだだけでは speechSynthesis に触らない（Node のテストから読むため）。
import { getLang } from './langs.js';

const RATE = 0.9;
const RATE_SLOW = 0.6;

let voices = [];
let current; // 読み上げ中のもの。持っておかないと、Chrome が片付けて onerror が来なくなることがある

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
  const want = getLang(langId)?.speech;
  if (!synth || !voice) {
    onError?.();
    return;
  }
  try {
    // 何も読んでいないときの cancel は、Safari で次の音まで消すことがある
    if (synth.speaking || synth.pending) synth.cancel();
    synth.resume(); // 止まったままになっていることがあるので、読む前に起こす
    const u = new SpeechSynthesisUtterance(text);
    // ぴったり合う声があるときは声を指定せず、端末の標準の声に任せる
    // （Apple の端末は、一覧の先頭に機械的な声が並ぶことがある）
    if (norm(voice.lang) === norm(want)) u.lang = want;
    else {
      u.voice = voice;
      u.lang = voice.lang.replace(/_/g, '-');
    }
    u.rate = slow ? RATE_SLOW : RATE;
    // 次の再生や画面の移動で止めたときの通知は、エラーとして扱わない
    u.onerror = (e) => {
      if (e.error !== 'interrupted' && e.error !== 'canceled') onError?.();
    };
    current = u;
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
