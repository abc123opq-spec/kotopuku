// 画面の切り替えと表示、マスコットの出し分け。
import { LANGS, LEVELS, getLang } from './langs.js';
import { SESSION_LENGTH, buildSession, blankParts, isOrderCorrect } from './quiz.js';
import { load, save, latest, completeLesson, currentStreak, localDate, reset } from './store.js';
import { initVoices, hasVoice, speak, stop } from './speech.js';

// マスコット画像の拡張子。PNG などに差し替えるときは、ここだけ直す
const PUKU_EXT = 'webp';
const MOODS = ['normal', 'happy', 'oops', 'sleep', 'blink'];
const BLINK_MS = 120;
const LESSONS_PER_LANG = LEVELS.length * 5;
const GOOD_SCORE = 10; // 12問中。これ以上なら「よくできたね」
const APP_NAME = 'ことぷく';

const app = document.getElementById('app');
const live = document.getElementById('live');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let storage;
try {
  storage = window.localStorage;
} catch { /* 保存できない環境。load が saved: false を返す */ }
let { state, saved } = load(storage);

// ---------- 小さな道具 ----------

// 要素を作る。文字は必ずテキストとして入る（データを HTML として解釈しない）
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value == null) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const ICONS = {
  play: '<svg width="22" height="22" viewBox="0 0 20 20" fill="currentColor"><path d="M3 7.5h3.5L11 4v12l-4.5-3.5H3zM13.5 6.5a5 5 0 0 1 0 7l-1-1a3.6 3.6 0 0 0 0-5z"/></svg>',
  check: '<svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11.5l4 4 8-9"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 4l10 10M14 4L4 14"/></svg>',
  back: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.5L5.5 9l5.5 5.5"/></svg>',
};
function icon(name) {
  const span = h('span', { class: 'icon', 'aria-hidden': 'true' });
  span.innerHTML = ICONS[name]; // 上の決まった絵だけ
  return span;
}

// 句読点のあとでだけ折れるよう、文を句ごとのかたまりにする（語の途中で改行させない）
const phrases = (text) => text.split(/(?<=[、。！？])/).map((t) => h('span', { class: 'ph' }, t));
// 文節で折ると1〜3文字だけの行ができるとき（長い文節が行に入らないとき）は、
// その要素だけ字を少し小さくし、それでもだめなら、ふつうの折り方に戻す
function tidyBreaks(root) {
  for (const el of root.querySelectorAll('.opt > span:first-child:not(.opt__main), .word--ja strong, .bubble, .foot__msg, .w__ja, .blank__ja')) {
    el.style.wordBreak = el.style.fontSize = '';
    const base = parseFloat(getComputedStyle(el).fontSize);
    const range = document.createRange();
    range.selectNodeContents(el);
    const hasShortLine = () => {
      // 四角は文字のかたまりごとに返るので、行にまとめてから幅を見る。
      // 数字や外国語など字の大きさがちがう文字は上端がずれるので、「縦の中心が行の中にあるか」で同じ行とみなす
      const lines = [];
      for (const r of range.getClientRects()) {
        if (!r.width) continue;
        const middle = (r.top + r.bottom) / 2;
        const line = lines.find((l) => middle > l.top && middle < l.bottom);
        if (line) Object.assign(line, { left: Math.min(line.left, r.left), right: Math.max(line.right, r.right) });
        else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
      }
      const size = parseFloat(getComputedStyle(el).fontSize);
      return lines.length > 1 && lines.some((l) => l.right - l.left < size * 3.1);
    };
    for (const scale of [0.9, 0.8]) {
      if (!hasShortLine()) break;
      el.style.fontSize = `${base * scale}px`;
    }
    if (hasShortLine()) {
      el.style.fontSize = '';
      el.style.wordBreak = 'normal';
    }
  }
}
const num = (n) => h('span', { class: 'num' }, n.toLocaleString('ja-JP'));
const foreign = (tag, lang, text, cls) => h(tag, { lang: lang.htmlLang, class: cls }, text);
// 文の中身。中国語は語の切れ目に空白がないので、札（tokens）ごとに「折らないかたまり」にする（語の途中で改行させない）。
// gapAt 番目の札は、文字の代わりに gap（空欄の枠）を置く。札のあとの句読点は、その札のかたまりに入れる
function sentence(item, lang, gapAt = -1, gap = null) {
  const starts = [];
  let from = 0;
  for (const token of lang.joiner ? [] : item.tokens ?? []) {
    const at = item.text.indexOf(token, from);
    if (at < 0) return [item.text];
    starts.push(at);
    from = at + token.length;
  }
  if (!starts.length) return [item.text];
  return item.tokens.map((token, i) => {
    const from = i === 0 ? 0 : starts[i];
    const to = starts[i + 1] ?? item.text.length;
    return h('span', { class: 'nowrap' }, i === gapAt ? [item.text.slice(from, starts[i]), gap, item.text.slice(starts[i] + token.length, to)] : item.text.slice(from, to));
  });
}
// 読み方（ピンイン・ローマ字）。ない言語では何も出さない
const reading = (item, lang) => item.reading && h('span', { class: 'reading', lang: `${lang.id}-Latn` }, item.reading);

// named：どの語の音かを名前に入れる。答える前の問題の札では、訳が答えになるので入れない
function playButton(item, lang, small, named = true) {
  return h('button', {
    class: `play${small ? ' play--s' : ''}`, type: 'button', 'aria-label': named ? `「${item.ja}」の音を聞く` : '音を聞く',
    onclick: () => speak(item.text, lang.id),
  }, icon('play'));
}

// 台つきのマスコット。5枚を重ねて置き、表情は CSS の opacity で切り替える
function pukuImg(mood, motion, size = '') {
  const el = h('div', { class: 'puku' }, h('div', { class: 'puku__face' },
    MOODS.map((m) => h('img', { src: `img/puku-${m}.${PUKU_EXT}`, alt: '', 'data-m': m }))));
  el.dataset.size = size;
  setMood(el, mood, motion);
  return el;
}
function setMood(el, mood, motion) {
  el.dataset.mood = mood;
  el.className = `puku ${el.dataset.size}${motion ? ` puku--${motion}` : ''}`;
}
// まばたき：「ふつう」の顔で待っている間だけ、数秒おきに
function blinkLater() {
  setTimeout(() => {
    if (!reducedMotion.matches) {
      for (const el of document.querySelectorAll('.puku[data-mood="normal"]')) {
        el.classList.add('is-blink');
        setTimeout(() => el.classList.remove('is-blink'), BLINK_MS);
      }
    }
    blinkLater();
  }, 2400 + Math.random() * 3600);
}

const cache = new Map();
function loadLang(langId) {
  if (!cache.has(langId)) {
    const loading = fetch(`data/${langId}.json`).then((res) => {
      if (!res.ok) throw new Error(`data/${langId}.json: ${res.status}`);
      return res.json();
    });
    loading.catch(() => cache.delete(langId)); // 失敗は覚えない（「もう一度」で読み直す）
    cache.set(langId, loading);
  }
  return cache.get(langId);
}

function show(title, node) {
  app.replaceChildren(node);
  tidyBreaks(app);
  document.title = title ? `${title} | ${APP_NAME}` : APP_NAME;
  live.textContent = '';
  window.scrollTo(0, 0);
  app.querySelector('h1')?.focus();
}

// ---------- 画面の切り替え ----------

let inQuiz = false;
let routeNo = 0;

async function route() {
  stop();
  inQuiz = false;
  const no = ++routeNo;
  const [langId, lessonId, extra] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!langId) return showHome();
  const lang = getLang(langId);
  if (!lang || extra) return location.replace('#/');

  let data;
  try {
    data = await loadLang(langId);
  } catch {
    if (no === routeNo) showLoadError();
    return;
  }
  if (no !== routeNo) return; // 読んでいる間に別の画面へ移った
  if (!lessonId) return showLessons(lang, data);
  for (const level of data.levels) {
    const lesson = level.lessons.find((l) => l.id === lessonId);
    if (lesson) return showWords(lang, data, level, lesson);
  }
  location.replace(`#/${langId}`);
}

function showLoadError() {
  show('読み込めませんでした', h('div', { class: 'center' },
    pukuImg('oops', null, 'puku--l'),
    h('h1', { tabindex: -1 }, '読み込めませんでした'),
    h('p', {}, phrases('通信の状態を確かめて、もう一度試してください。')),
    h('button', { class: 'btn', type: 'button', onclick: route }, 'もう一度'),
    h('a', { class: 'btn btn--sub', href: '#/' }, 'ホームへ')));
}

// ---------- ホーム ----------

function showHome() {
  const today = localDate();
  const streak = currentStreak(state, today);
  const [mood, motion, line] = state.streak.last === today
    ? ['happy', null, '今日もできたね。また明日！']
    : streak === 0
      ? ['sleep', null, 'ぷくはお昼寝中。始めると起きるよ。']
      : ['normal', 'sway', '今日も一緒にやってみよう。'];
  // 実在するレッスン ID（<言語>-l1〜l5-01〜05）だけ数える
  const doneCount = (lang) => LEVELS.reduce((n, level) => n
    + [1, 2, 3, 4, 5].filter((no) => state.done[`${lang.id}-${level.id}-0${no}`]).length, 0);

  show('', h('div', { class: 'home stack' },
    h('div', { class: 'home__side stack' },
      h('p', { class: 'logo head' }, APP_NAME),
      h('div', { class: 'hero hero--home' },
        pukuImg(mood, motion),
        h('div', {},
          h('h1', { tabindex: -1 }, '今日は、', h('br'), 'どの言葉にする？'),
          h('p', {}, phrases(line)))),
      h('dl', { class: 'stats' },
        h('div', {}, h('dt', {}, '続けた日数'), h('dd', {}, num(streak), '日')),
        h('div', {}, h('dt', {}, 'ポイント'), h('dd', {}, h('span', { class: 'dot' }), num(state.points), 'pt')))),
    h('div', { class: 'stack' },
      h('ul', { class: 'cards' }, LANGS.map((lang) => h('li', {},
        h('a', { class: 'card', href: `#/${lang.id}` },
          foreign('span', lang, lang.badge, 'badge'),
          h('span', { class: 'card__name' }, lang.name, foreign('span', lang, lang.native)),
          h('span', { class: 'card__count' },
            h('span', { class: 'sr-only' }, '終わったレッスン '),
            num(doneCount(lang)), ` / ${LESSONS_PER_LANG}`))))),
      !saved && h('p', { class: 'notice' }, 'この端末では進み具合を保存できません。'),
      h('button', {
        class: 'link', type: 'button', style: 'justify-self:start',
        onclick: () => {
          if (!confirm('ポイント・続けた日数・完了の印をすべて消します。よろしいですか？')) return;
          reset(storage);
          ({ state, saved } = load(storage));
          showHome();
        },
      }, '進み具合を消す'))));
}

// ---------- レッスン一覧 ----------

function showLessons(lang, data) {
  const isDone = (lesson) => Boolean(state.done[lesson.id]);
  const openLevel = data.levels.find((lv) => !lv.lessons.every(isDone)) ?? data.levels[0];

  show(lang.name, h('div', { class: 'stack' },
    h('a', { class: 'back', href: '#/', style: 'justify-self:start' }, icon('back'), '言葉を選ぶ'),
    h('p', { class: 'langline' }, foreign('span', lang, lang.badge, 'badge'), h('span', {}, lang.name), foreign('span', lang, lang.native)),
    h('div', { class: 'hero' },
      pukuImg('normal', 'sway'),
      h('div', {}, h('h1', { tabindex: -1 }, 'レッスンを選ぼう'), h('p', {}, '好きなところからどうぞ。'))),
    !hasVoice(lang.id) && h('p', { class: 'notice' },
      `この端末には${lang.name}の声がないので、聞き取りは文字の問題に替わります。`),
    data.levels.map((level, i) => h('details', { class: 'level', open: level === openLevel },
      h('summary', {},
        h('span', { class: 'head' }, `レベル${i + 1}`),
        h('span', { class: 'level__name' }, LEVELS.find((l) => l.id === level.id)?.name ?? ''),
        h('span', { class: 'card__count' },
          h('span', { class: 'sr-only' }, '終わったレッスン '),
          num(level.lessons.filter(isDone).length), ` / ${level.lessons.length}`)),
      h('ol', { class: 'lessons' }, level.lessons.map((lesson, n) => {
        const done = state.done[lesson.id];
        return h('li', {}, h('a', { class: `lesson${done ? ' is-done' : ''}`, href: `#/${lang.id}/${lesson.id}` },
          h('span', { class: 'lesson__no num' }, done ? icon('check') : String(n + 1)),
          h('span', { class: 'lesson__body' },
            h('span', { class: 'lesson__title head' }, lesson.title),
            h('span', { class: 'lesson__state' }, done
              ? ['完了・最高 ', num(done.best), ` / ${SESSION_LENGTH}`]
              : 'まだ'))));
      }))))));
}

// ---------- ことば一覧 ----------

function showWords(lang, data, level, lesson) {
  const voice = hasVoice(lang.id);
  const levelNo = LEVELS.findIndex((l) => l.id === level.id) + 1;
  show(lesson.title, h('div', { class: 'stack' },
    h('a', { class: 'back', href: `#/${lang.id}`, style: 'justify-self:start' }, icon('back'), 'レッスン一覧'),
    h('div', { class: 'hero' },
      pukuImg('normal', 'sway'),
      h('div', {},
        h('h1', { tabindex: -1 }, lesson.title),
        h('p', {}, `${lang.name}・レベル${levelNo} ${LEVELS[levelNo - 1]?.name ?? ''}`),
        h('p', { class: 'bubble' }, 'まずは言葉をながめてみよう。'))),
    h('ul', { class: 'words' }, lesson.items.map((item) => h('li', {},
      h('div', { class: 'w' },
        foreign('span', lang, sentence(item, lang), 'w__text'),
        reading(item, lang),
        h('span', { class: 'w__ja' }, item.ja)),
      voice && playButton(item, lang, true)))),
    h('div', { class: 'startbar' },
      h('button', { class: 'btn', type: 'button', onclick: () => startQuiz(lang, data, level, lesson) }, '始める'))));
}

// ---------- 問題 ----------

const PROMPTS = {
  choice: '意味を選んでね',
  listen: '聞いて、意味を選んでね',
  order: '並べて文を作ってね',
  reverse: '{lang}で言うと、どれかな',
  hear: '聞こえた言葉を選んでね',
  blank: '空いているところに入る言葉を選んでね',
};

function startQuiz(lang, data, level, lesson) {
  inQuiz = true;
  const voice = hasVoice(lang.id);
  const levelItems = level.lessons.flatMap((l) => l.items);
  const byText = new Map(levelItems.map((it) => [it.text, it])); // 外国語の選択肢から読み方を引く
  const session = buildSession(lesson, levelItems, { hasVoice: voice });
  let queue = session;
  let index = 0;
  let correct = 0; // 初回で正解した数
  let retry = false; // まちがえた問題の出し直し中
  const wrong = [];

  const puku = pukuImg('normal', null, 'puku--s');
  const fill = h('i');
  const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-label': '進み具合', 'aria-valuemin': 0, 'aria-valuemax': session.length }, fill);
  const count = h('p', { class: 'count' });
  const say = h('p', { class: 'bubble', tabindex: -1 });
  const body = h('div', { class: 'qbody' });
  const foot = h('div', { class: 'foot' });

  show(lesson.title, h('div', { class: 'quiz' },
    h('h1', { class: 'sr-only', tabindex: -1 }, `${lesson.title}の問題`),
    h('div', { class: 'top' },
      h('a', {
        class: 'x', href: `#/${lang.id}`, 'aria-label': 'やめる',
        // 途中でやめると成績が残らないので、確かめてから抜ける
        onclick: (e) => {
          if (!confirm('今やめると、このレッスンの成績は残りません。やめますか？')) e.preventDefault();
        },
      }, icon('close')),
      bar, count),
    h('div', { class: 'say' }, puku, say),
    body, foot));
  showQuestion(false);

  function showQuestion(moveFocus = true) {
    stop();
    const q = queue[index];
    let answered = false;
    setMood(puku, 'normal');
    live.textContent = '';
    const at = retry ? session.length : index + 1;
    bar.setAttribute('aria-valuenow', at);
    bar.setAttribute('aria-valuetext', retry ? 'もう一度' : `${session.length}問中 ${at}問目`);
    fill.style.width = `${(at / session.length) * 100}%`;
    count.replaceChildren(retry ? 'もう一度' : h('span', { class: 'num' }, `${index + 1} / ${session.length}`));
    say.replaceChildren(...phrases(PROMPTS[q.type].replace('{lang}', lang.name)));
    foot.className = 'foot';
    foot.replaceChildren();

    // 答えが決まったら1回だけ呼ばれる
    // keep：答え合わせの枠に隠れてはいけない要素（正解と自分の答え）
    const done = (isCorrect, keep) => {
      if (answered) return;
      answered = true;
      if (!retry) {
        if (isCorrect) correct++;
        else wrong.push(q);
      }
      showFeedback(q, isCorrect, keep);
    };
    if (q.type === 'order') orderQuestion(q, done);
    else choiceQuestion(q, done);
    if (moveFocus) say.focus({ preventScroll: true });
    tidyBreaks(app);
    window.scrollTo(0, 0); // 前の問題で下に送っていても、× と進み具合の棒が見える所へ戻す
  }

  // 選ぶ問題（意味を選ぶ・聞いて意味・逆向き・聞いて文字・穴埋め）。
  // 答える前は、答えになる文字（聞いて文字の原文と読み方、穴埋めの語）を DOM に置かない
  function choiceQuestion(q, done) {
    const { item, type } = q;
    const hear = type === 'hear';
    const foreignChoices = type === 'reverse' || hear || type === 'blank';
    let card;
    let afterAnswer = () => {};
    if (type === 'listen' || hear) {
      // 音が出ないときに出す文字：聞いて意味は原文、聞いて文字は日本語訳（原文は答えなので出さない）
      const note = h('p', { class: 'listen__note', hidden: true });
      const textButton = h('button', { class: 'link', type: 'button', onclick: () => reveal('button') },
        hear ? '音が出ないときは、日本語を見る' : '音が出ないときは、文字を見る');
      let shown;
      // by：'button'＝ボタンで出した（ボタンが消えるので、出した文字にフォーカスを移す）、
      //     'error'＝再生の失敗で自動で出した（フォーカスは動かさず、aria-live で知らせる）、'answer'＝答えたあと
      const reveal = (by) => {
        if (!shown) {
          shown = hear ? h('strong', { class: 'listen__ja' }, item.ja) : foreign('strong', lang, sentence(item, lang));
          shown.tabIndex = -1;
          note.before(shown);
        }
        textButton.hidden = true;
        if (by === 'button') shown.focus();
        if (by === 'error' && note.hidden) {
          note.textContent = hear ? '音が出なかったので、日本語を出しました。' : '音が出なかったので、文字を出しました。';
          note.hidden = false;
          live.replaceChildren(note.textContent, ' ', hear ? item.ja : foreign('span', lang, item.text));
        }
      };
      // 答えたあと：聞いて意味は原文と読み方をこの札に、聞いて文字は訳をこの札に・読み方を選択肢に出す
      afterAnswer = () => {
        reveal('answer');
        if (!hear) return note.before(...[reading(item, lang)].filter(Boolean));
        // 読み方は、先に取っておいた1行（空の枠）に入れる。答えた瞬間に画面がずれないように
        for (const button of buttons) {
          const read = button.querySelector('.reading');
          if (read) read.textContent = byText.get(button.dataset.choice)?.reading ?? '';
        }
      };
      const listenButton = (label, slow) => h('button', {
        class: `btn${slow ? ' btn--sub' : ''}`, type: 'button',
        onclick: () => speak(item.text, lang.id, { slow, onError: () => reveal('error') }),
      }, !slow && icon('play'), label);
      card = h('div', { class: 'word' }, h('div', { class: 'listen' },
        listenButton('音を聞く', false), listenButton('ゆっくり', true), note, textButton));
    } else if (type === 'blank') {
      // 空欄のある文と訳。読み上げると答えになるので、答える前は音声ボタンを出さない
      const parts = blankParts(item);
      const blankBox = (cls) => h('span', { class: cls }, h('span', { class: 'sr-only', lang: 'ja' }, '空欄'));
      // 空欄のすぐ後ろの句読点（「.」「？」、フランス語の「 ?」）は、空欄と同じ行に置く。
      // 句読点が空白なしで続くとき（フランス語の「 ?」以外）は、枠と句読点の間をあけない
      const [, mark = '', rest] = parts.after.match(/^(\s?[^\s\p{L}\p{N}]+)?(.*)$/su);
      const gap = blankBox(`gap${/^\S/.test(parts.after) || !lang.joiner ? ' gap--tight' : ''}`);
      // 読み方も、空欄の所は小さな枠にする（前の語と同じ行に置く）
      const at = item.blank.index;
      const words = item.reading?.split(/\s+/) ?? [];
      const read = item.reading && h('span', { class: 'reading', lang: `${lang.id}-Latn` },
        words.flatMap((w, i) => {
          if (i === at) return at === 0 ? [blankBox('gap gap--s'), ' '] : [];
          return i === at - 1 ? [h('span', { class: 'nowrap' }, w, ' ', blankBox('gap gap--s')), ' '] : [w, ' '];
        }));
      card = h('div', { class: 'word word--blank' }, h('div', {},
        foreign('strong', lang, lang.joiner ? [parts.before, h('span', { class: 'nowrap' }, gap, mark), rest] : sentence(item, lang, at, gap)),
        read,
        h('span', { class: 'blank__ja' }, item.ja)));
      afterAnswer = () => {
        gap.replaceChildren(parts.word);
        gap.classList.add('gap--filled');
        if (read) read.textContent = item.reading;
      };
    } else if (type === 'reverse') {
      card = h('div', { class: 'word word--ja' }, h('div', {}, h('strong', {}, item.ja)));
    } else {
      card = h('div', { class: 'word' },
        voice && playButton(item, lang, false, false),
        h('div', {}, foreign('strong', lang, sentence(item, lang)), reading(item, lang)));
    }

    // 外国語の選択肢：lang は中の文字にだけ付ける（「正解」「あなたの答え」が外国語として読まれないように）。
    // 読み方は、逆向きでは最初から全部の選択肢に出す。聞いて文字では、空の1行だけ置いておき、答えたあとに入れる
    const label = (choice) => (foreignChoices
      ? h('span', { class: 'opt__main' }, foreign('span', lang, choice, 'opt__word'),
        type === 'reverse' && reading(byText.get(choice) ?? {}, lang),
        hear && lang.reading && h('span', { class: 'reading', lang: `${lang.id}-Latn` }))
      : h('span', {}, choice));
    const buttons = q.choices.map((choice) => h('button', {
      class: 'opt', type: 'button',
      onclick: (e) => {
        if (buttons[0].disabled) return;
        const chosen = e.currentTarget;
        for (const b of buttons) {
          b.disabled = true;
          if (b.dataset.choice === q.answer) {
            b.classList.add('is-correct');
            b.append(h('span', { class: 'opt__tag' }, '正解', icon('check')));
          } else if (b === chosen) {
            b.classList.add('is-wrong');
            b.append(h('span', { class: 'opt__tag' }, 'あなたの答え'));
          }
        }
        afterAnswer();
        done(choice === q.answer, buttons.filter((b) => b.classList.contains('is-correct') || b === chosen));
      },
      'data-choice': choice,
    }, label(choice)));
    body.replaceChildren(card, h('div', { class: 'opts' }, buttons));
  }

  function orderQuestion(q, done) {
    const picked = []; // 選んだ札の番号（同じ文字の札が2枚あっても区別する）
    let locked = false;
    const answer = h('div', { class: 'answer', role: 'group', 'aria-label': '答えの並び' });
    const pool = h('div', { class: 'tiles', role: 'group', 'aria-label': '札' });
    const check = h('button', {
      class: 'btn', type: 'button',
      onclick: () => {
        if (locked || picked.length < q.tiles.length) return;
        locked = true;
        const ok = isOrderCorrect(q.item, picked.map((i) => q.tiles[i]), lang.joiner);
        render();
        if (!ok) answer.classList.add('is-wrong');
        done(ok, [answer]);
      },
    }, '答え合わせ');

    function render(focusTile) {
      answer.replaceChildren(...(picked.length
        ? picked.map((i) => h('button', {
          // lang は中の文字にだけ付ける（ボタンに付けると「を取り除く」まで外国語として読まれる）
          class: 'tile', type: 'button', disabled: locked,
          'aria-label': `${q.tiles[i]} を取り除く`,
          onclick: () => {
            picked.splice(picked.indexOf(i), 1);
            render(i);
          },
        }, foreign('span', lang, q.tiles[i])))
        : [h('span', { class: 'answer__empty' }, 'ここに並ぶよ')]));
      pool.replaceChildren(...q.tiles.map((tile, i) => h('button', {
        class: 'tile', type: 'button', lang: lang.htmlLang, disabled: locked || picked.includes(i),
        onclick: () => {
          picked.push(i);
          render(-1);
        },
      }, tile)));
      check.disabled = locked || picked.length < q.tiles.length;
      // 押した札は消えるので、フォーカスを次に押すものへ移す
      if (focusTile >= 0) pool.children[focusTile].focus();
      else if (focusTile === -1) (pool.querySelector('.tile:not(:disabled)') ?? check).focus();
    }

    body.replaceChildren(h('div', { class: 'word word--ja' }, h('div', {}, h('strong', {}, q.item.ja))), answer, pool);
    foot.replaceChildren(check);
    render();
  }

  function showFeedback(q, isCorrect, keep) {
    const { item } = q;
    setMood(puku, isCorrect ? 'happy' : 'oops', isCorrect ? 'bounce' : 'wobble');
    say.replaceChildren(...phrases(isCorrect ? 'やったね！' : (retry ? 'だいじょうぶ、次があるよ。' : 'だいじょうぶ、あとでもう一度出るよ。')));
    // 選ぶ・聞く問題の原文と訳は、上の問題の札と選択肢に出ている。並べ替えで間違えたときだけ、正しい文をここに出す
    const showAnswer = q.type === 'order' && !isCorrect;
    // 訳を選ぶ形は「正解は「訳」」、外国語を選ぶ形と穴埋めは「正解は「外国語」」
    const answer = q.answer === item.ja ? item.ja.replace(/。$/, '') : foreign('span', lang, q.answer); // 「…ました。」だよ。 と句点が重ならないように
    const message = isCorrect
      ? (retry ? ['今度はできたね。'] : ['ぷくもうれしい。', h('span', { class: 'num' }, '+10'), ' ポイント'])
      : showAnswer ? ['正解はこれだよ。'] : ['正解は「', answer, '」だよ。'];
    const next = h('button', { class: 'btn', type: 'button', onclick: goNext }, '次へ');
    foot.className = `foot ${isCorrect ? 'foot--ok' : 'foot--ng'}`;
    foot.replaceChildren(...[
      h('div', { class: 'foot__head' },
        h('div', {},
          h('h2', {}, isCorrect ? '正解！' : 'おしい！'),
          h('p', { class: 'foot__msg' }, message)),
        voice && playButton(item, lang, true)),
      showAnswer && h('div', { class: 'ans' }, foreign('strong', lang, sentence(item, lang)), reading(item, lang)),
      next].filter(Boolean));
    live.replaceChildren(isCorrect ? '正解！ ' : 'おしい。正解は ', foreign('span', lang, item.text), `、${item.ja}`);
    tidyBreaks(app);
    next.focus({ preventScroll: true });

    // 小さい画面では枠が下に貼りつくので、正解と自分の答えが枠の上に見える所まで送る
    if (getComputedStyle(foot).position !== 'sticky') return next.scrollIntoView({ block: 'nearest' });
    const limit = foot.getBoundingClientRect().top - 12;
    const over = Math.max(...keep.map((el) => el.getBoundingClientRect().bottom)) - limit;
    if (over > 0) window.scrollBy({ top: over, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }

  function goNext(e) {
    if (e.currentTarget.disabled) return;
    e.currentTarget.disabled = true; // 二度押しで2問進まないように
    index++;
    if (index < queue.length) return showQuestion();
    if (!retry && wrong.length) {
      retry = true;
      queue = [...wrong];
      index = 0;
      return showQuestion();
    }
    showResult();
  }

  function showResult() {
    stop();
    state = completeLesson(latest(state, saved, storage), lesson.id, correct, localDate());
    saved = save(state, storage);
    const good = correct >= GOOD_SCORE;
    const all = data.levels.flatMap((lv) => lv.lessons);
    const nextLesson = all[all.indexOf(lesson) + 1]; // 同じ言語の次のレッスン（レベルをまたぐ）
    const again = h('button', { class: 'btn btn--sub', type: 'button', onclick: () => startQuiz(lang, data, level, lesson) }, 'もう一度');
    const toList = h('a', { class: `btn${nextLesson ? ' btn--sub' : ''}`, href: `#/${lang.id}` }, 'レッスン一覧へ');
    show(`${lesson.title}の結果`, h('div', { class: 'center' },
      pukuImg(good ? 'happy' : 'normal', good ? 'bounce' : null, 'puku--l'),
      h('h1', { tabindex: -1 }, good ? 'よくできたね！' : 'おつかれさま！'),
      h('p', { class: 'score' }, num(session.length), '問中', num(correct), '問正解'),
      h('dl', { class: 'stats' },
        h('div', {}, h('dt', {}, 'もらったポイント'), h('dd', {}, h('span', { class: 'dot' }), h('span', { class: 'num' }, `+${correct * 10}`), 'pt')),
        h('div', {}, h('dt', {}, '続けた日数'), h('dd', {}, num(currentStreak(state, localDate())), '日'))),
      !saved && h('p', { class: 'notice' }, 'この端末では進み具合を保存できません。'),
      nextLesson && h('a', { class: 'btn', href: `#/${lang.id}/${nextLesson.id}` }, '次のレッスンへ'),
      // 主ボタンを上に：次のレッスンがなければ「レッスン一覧へ」が主
      nextLesson ? [again, toList] : [toList, again]));
  }
}

// ---------- はじまり ----------

const voiceKey = () => LANGS.map((l) => hasVoice(l.id)).join();
let voicesNow;
initVoices(() => {
  // 声の一覧があとから届いたら、問題の途中でなければ描き直す（音声ボタンとお知らせのため）
  const key = voiceKey();
  if (key !== voicesNow && !inQuiz) route();
  voicesNow = key;
});
voicesNow = voiceKey();
window.addEventListener('hashchange', route);
window.addEventListener('pagehide', stop);
blinkLater();
route();
