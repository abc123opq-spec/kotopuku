// 問題データの検査。使い方：node tools/check-data.js [--lang <id>]
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { LANGS, LEVELS, getLang } from '../js/langs.js';

const LESSONS_PER_LEVEL = 5;
const ITEMS_PER_LESSON = 8;
const SENTENCES_MIN = 3;
const SENTENCES_MAX = 4;
const TOKENS_MIN = 3;
const TOKENS_MAX = 8;

const ITEM_KEYS = ['text', 'ja', 'reading', 'tokens'];
const PUNCT = /[.,!?;:¿¡。，、？！；：…"“”«»]/g;
const BAD_SPACE = /^\s|\s$|\s\s|[\t\n\r　]/;
const HAN = /\p{Script=Han}/u;
const CURLY = /[’‘]/;
const HALF_PUNCT = /[.,?!]/;
const FULL_PUNCT = /[。，、？！；：]/;

export function normalizeText(text) {
  return text.replace(PUNCT, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const isText = (v) => typeof v === 'string' && v !== '';

export function validateLang(data, langId) {
  const errors = [];
  const warnings = [];
  const lang = getLang(langId);
  if (!lang) return { errors: [`${langId}: 言語表（js/langs.js）にない言語です`], warnings };
  if (!data || typeof data !== 'object' || !Array.isArray(data.levels)) {
    return { errors: [`${langId}: levels がありません`], warnings };
  }
  if (data.lang !== langId) errors.push(`${langId}: lang が「${data.lang}」です（ファイル名と同じ「${langId}」にする）`);
  if (data.levels.length !== LEVELS.length) {
    errors.push(`${langId}: レベルは${LEVELS.length}つ必要です（いま${data.levels.length}つ）`);
  }

  const seenText = new Map(); // text → 最初に出たレッスン ID
  data.levels.forEach((level, li) => {
    const levelId = LEVELS[li]?.id;
    if (!level || level.id !== levelId) errors.push(`${langId}: ${li + 1}番目のレベルの id が「${level?.id}」です（「${levelId}」にする）`);
    const lessons = Array.isArray(level?.lessons) ? level.lessons : [];
    if (lessons.length !== LESSONS_PER_LEVEL) {
      errors.push(`${langId} ${levelId}: レッスンは${LESSONS_PER_LEVEL}つ必要です（いま${lessons.length}つ）`);
    }
    const seenJaInLevel = new Map(); // ja → 最初に出たレッスン ID

    lessons.forEach((lesson, ni) => {
      const wantId = `${langId}-${levelId}-0${ni + 1}`;
      const id = lesson?.id ?? wantId;
      if (lesson?.id !== wantId) errors.push(`${id}: レッスン ID が形・順番どおりではありません（ここは「${wantId}」）`);
      if (!isText(lesson?.title)) errors.push(`${id}: title がありません`);
      else if (HAN.test(lesson.title)) errors.push(`${id}: title「${lesson.title}」に漢字があります（ひらがな・カタカナで書く）`);

      const items = Array.isArray(lesson?.items) ? lesson.items : [];
      if (items.length !== ITEMS_PER_LESSON) errors.push(`${id}: 項目は${ITEMS_PER_LESSON}つ必要です（いま${items.length}つ）`);
      const sentences = items.filter((it) => it && it.tokens !== undefined).length;
      if (sentences < SENTENCES_MIN || sentences > SENTENCES_MAX) {
        errors.push(`${id}: 文（tokens のある項目）は${SENTENCES_MIN}〜${SENTENCES_MAX}つ必要です（いま${sentences}つ）`);
      }

      const seenInLesson = { text: new Set(), ja: new Set() };
      items.forEach((item, ii) => {
        if (!item || typeof item !== 'object') {
          errors.push(`${id} ${ii + 1}番目: 項目の形が正しくありません`);
          return;
        }
        const at = `${id} 「${item.text}」`;
        const err = (msg) => errors.push(`${at}: ${msg}`);

        for (const key of Object.keys(item)) {
          if (!ITEM_KEYS.includes(key)) err(`知らないキー「${key}」があります`);
        }
        for (const key of ['text', 'ja']) {
          if (!isText(item[key])) err(`${key} が空です`);
          else if (BAD_SPACE.test(item[key])) err(`${key} に余分な空白（前後・連続・タブ・改行・全角スペース）があります`);
        }
        if (lang.reading && !isText(item.reading)) err('reading がありません');
        if (!lang.reading && item.reading !== undefined) err(`reading は${lang.name}には付けません`);

        if (isText(item.text)) {
          if (CURLY.test(item.text)) err("曲がったアポストロフィがあります（まっすぐな ' を使う）");
          if (langId === 'zh' && HALF_PUNCT.test(item.text)) err('半角の句読点があります（全角 。，？！ を使う）');
          if (langId !== 'zh' && FULL_PUNCT.test(item.text)) err('全角の句読点があります（半角を使う）');
          if (seenInLesson.text.has(item.text)) err('同じレッスンに同じ text があります');
          else if (seenText.has(item.text)) err(`同じ text が ${seenText.get(item.text)} にもあります`);
          seenInLesson.text.add(item.text);
          if (!seenText.has(item.text)) seenText.set(item.text, id);
        }
        if (isText(item.ja)) {
          if (seenInLesson.ja.has(item.ja)) err(`同じレッスンに同じ ja「${item.ja}」があります`);
          else if (seenJaInLevel.has(item.ja)) {
            warnings.push(`${at}: 同じ ja「${item.ja}」が同じレベルの ${seenJaInLevel.get(item.ja)} にもあります`);
          }
          seenInLesson.ja.add(item.ja);
          if (!seenJaInLevel.has(item.ja)) seenJaInLevel.set(item.ja, id);
        }

        if (item.tokens !== undefined) {
          const t = item.tokens;
          if (!Array.isArray(t) || t.length < TOKENS_MIN || t.length > TOKENS_MAX) {
            err(`tokens は${TOKENS_MIN}〜${TOKENS_MAX}個必要です`);
          } else if (t.some((s) => !isText(s) || /\s/.test(s))) {
            err('tokens に、空の札か空白をふくむ札があります');
          } else {
            if (isText(item.text) && t.join(lang.joiner).toLowerCase() !== normalizeText(item.text)) {
              err(`tokens をつないだ「${t.join(lang.joiner)}」が text と合いません`);
            }
            if (lang.reading && isText(item.reading) && item.reading.split(/\s+/).length !== t.length) {
              err(`reading の区切りの数（${item.reading.split(/\s+/).length}）が tokens の数（${t.length}）と合いません`);
            }
          }
        }
      });
    });
  });
  return { errors, warnings };
}

function main() {
  const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const i = process.argv.indexOf('--lang');
  const only = i === -1 ? null : process.argv[i + 1];
  const files = readdirSync(dataDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  // 言語表にあるのにファイルがない言語も、エラーとして数える
  const ids = only ? [only] : [...new Set([...LANGS.map((l) => l.id), ...files])];
  let errorCount = 0;
  let warningCount = 0;
  for (const id of ids) {
    let result;
    try {
      result = validateLang(JSON.parse(readFileSync(join(dataDir, `${id}.json`), 'utf8')), id);
    } catch (e) {
      result = { errors: [`${id}: data/${id}.json を読めません（${e.message}）`], warnings: [] };
    }
    for (const w of result.warnings) console.log(`警告 ${w}`);
    for (const e of result.errors) console.log(`エラー ${e}`);
    console.log(`${id}: エラー ${result.errors.length}件、警告 ${result.warnings.length}件`);
    errorCount += result.errors.length;
    warningCount += result.warnings.length;
  }
  console.log(`合計: エラー ${errorCount}件、警告 ${warningCount}件`);
  if (errorCount > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
