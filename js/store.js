// 保存と続けた日数。形は設計書 7 章。
const KEY = 'kotopuku';
const BACKUP_KEY = 'kotopuku.bak';
const POINTS_PER_CORRECT = 10;

const first = () => ({ v: 1, done: {}, points: 0, streak: { count: 0, last: null } });
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function isValid(s) {
  return isObject(s) && s.v === 1 && isObject(s.done) && Number.isFinite(s.points)
    && isObject(s.streak) && Number.isFinite(s.streak.count)
    && Object.values(s.done).every((d) => isObject(d) && Number.isFinite(d.best));
}

export function load(storage) {
  let raw;
  try {
    raw = storage.getItem(KEY);
  } catch {
    return { state: first(), saved: false };
  }
  if (raw === null) return { state: first(), saved: true };
  try {
    const state = JSON.parse(raw);
    if (isValid(state)) return { state, saved: true };
  } catch { /* 下で退避する */ }
  try {
    storage.setItem(BACKUP_KEY, raw);
  } catch { /* 退避できなくても始める */ }
  return { state: first(), saved: true };
}

export function save(state, storage) {
  try {
    storage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// 積む前に使う state。前の保存に成功していれば読み直す（別のタブで進めた分を消さないため）。
// 失敗していたら読み直さない（保存し損ねた分が、古い保存データで消えるため）
export function latest(state, saved, storage) {
  if (!saved) return state;
  const fresh = load(storage);
  return fresh.saved ? fresh.state : state;
}

export function reset(storage) {
  try {
    storage.removeItem(KEY);
  } catch { /* 保存できない環境では消すものもない */ }
}

export function localDate(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function dayBefore(day) {
  const [y, m, d] = day.split('-').map(Number);
  return localDate(new Date(y, m - 1, d - 1));
}

export function completeLesson(state, lessonId, correct, today) {
  const { count, last } = state.streak;
  const nextCount = last === today ? count : last === dayBefore(today) ? count + 1 : 1;
  return {
    ...state,
    done: { ...state.done, [lessonId]: { best: Math.max(correct, state.done[lessonId]?.best ?? 0) } },
    points: state.points + correct * POINTS_PER_CORRECT,
    streak: { count: nextCount, last: today },
  };
}

export function currentStreak(state, today) {
  const { count, last } = state.streak;
  return last === today || last === dayBefore(today) ? count : 0;
}
