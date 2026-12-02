// לוגיקה טהורה: בלי DOM ובלי אחסון. מקבלת רשימות (תשובות, מבחנים) ומחזירה חישובים.
// כך אפשר לבדוק אותה לבד, ולהשתמש בה גם במסך הניהול בשלב 5.

export const MAX = 10;                 // הלוח הוא עד 10x10
export const STREAK_MIN_ANSWERS = 10;  // יום נספר ברצף מ-10 תרגילים
export const TEST_SIZE = 20;
export const MASTERY_RUN = 3;          // שליטה = 3 תשובות נכונות אחרונות ברצף
const RECENT = 5;                      // "התשובות האחרונות" לחישוב קושי
const HARD_RATIO = 0.4;                // 40% טעויות ומעלה בתשובות האחרונות = קשה
export const FAST_TEST_MS = 60_000;
export const FAST_TEST_MIN_CORRECT = 18;

export const LEVELS = ['mastered', 'learning', 'hard', 'none'];

export const factKey = (a, b) => `${a}x${b}`;

const FACTS = [];
for (let a = 1; a <= MAX; a++) for (let b = 1; b <= MAX; b++) FACTS.push({ a, b, key: factKey(a, b) });
export const allFacts = () => FACTS;

/* ---------- שליטה וקושי ---------- */

// recent: עד 5 התשובות האחרונות לתרגיל, מהישנה לחדשה (true = נכונה)
export function levelOf(recent) {
  if (recent.length === 0) return 'none';
  if (recent.length >= MASTERY_RUN && recent.slice(-MASTERY_RUN).every(Boolean)) return 'mastered';
  const wrong = recent.filter((ok) => !ok).length;
  if (wrong / recent.length >= HARD_RATIO) return 'hard';
  return 'learning';
}

// answers חייבות להיות מסודרות מהישנה לחדשה. 6x7 ו-7x6 נספרים בנפרד.
export function buildStats(answers) {
  const stats = new Map();
  for (const f of FACTS) {
    stats.set(f.key, { a: f.a, b: f.b, key: f.key, total: 0, wrong: 0, recent: [], run: 0, level: 'none', lastAt: null });
  }
  for (const ans of answers) {
    const s = stats.get(factKey(ans.a, ans.b));
    if (!s) continue;
    s.total++;
    if (!ans.correct) s.wrong++;
    s.recent.push(Boolean(ans.correct));
    if (s.recent.length > RECENT) s.recent.shift();
    s.run = ans.correct ? s.run + 1 : 0;   // רצף תשובות נכונות בסוף
    s.lastAt = ans.at;
  }
  for (const s of stats.values()) s.level = levelOf(s.recent);
  return stats;
}

export function summarize(stats) {
  const counts = { mastered: 0, learning: 0, hard: 0, none: 0 };
  for (const s of stats.values()) counts[s.level]++;
  return { ...counts, percent: Math.round((counts.mastered / stats.size) * 100) };
}

// התרגיל שהכי כדאי לחזק: הכי הרבה טעויות אחרונות, ובשוויון האחרון שתורגל
export function hardestFact(stats) {
  let best = null;
  for (const s of stats.values()) {
    if (s.level !== 'hard') continue;
    const wrong = s.recent.filter((ok) => !ok).length;
    if (!best || wrong > best.wrong || (wrong === best.wrong && s.lastAt > best.s.lastAt)) best = { s, wrong };
  }
  return best ? best.s : null;
}

// "לוח ה-7" = עשרת התרגילים 7x1 עד 7x10
export const tableFacts = (t) => FACTS.filter((f) => f.a === t);
export const tableMastered = (stats, t) => tableFacts(t).every((f) => stats.get(f.key).level === 'mastered');
export const poolForTables = (tables) => FACTS.filter((f) => tables.includes(f.a));

/* ---------- בחירת התרגיל הבא בתרגול ---------- */

const WEIGHTS = { hard: 6, none: 3, learning: 3, mastered: 1 };

// בחירה אקראית משוקללת: תרגיל קשה עולה פי 6 מתרגיל שכבר בשליטה.
// avoid: מפתחות של התרגילים האחרונים, כדי שלא יחזרו מיד.
export function pickFact(pool, stats, avoid = [], rnd = Math.random) {
  let candidates = pool.filter((f) => !avoid.includes(f.key));
  if (candidates.length === 0) candidates = pool;
  const weights = candidates.map((f) => WEIGHTS[stats.get(f.key).level]);
  let r = rnd() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

export function shuffle(list, rnd = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ---------- מבחן ---------- */

export const makeTest = (rnd = Math.random) => shuffle(FACTS, rnd).slice(0, TEST_SIZE);

// השיא: הכי הרבה נכונות, ובשוויון הזמן הקצר ביותר
export function bestTest(tests) {
  let best = null;
  for (const t of tests) {
    if (!best || t.correct > best.correct || (t.correct === best.correct && t.durationMs < best.durationMs)) best = t;
  }
  return best;
}

/* ---------- רצף ימים (לפי שעון ישראל) ---------- */

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });

// מחזיר את התאריך בישראל בצורה 2026-12-02
export const israelDay = (t) => dayFmt.format(new Date(t));

function shiftDay(day, delta) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function streakInfo(answers, now = Date.now()) {
  const counts = new Map();
  for (const ans of answers) {
    const day = israelDay(ans.at);
    counts.set(day, (counts.get(day) || 0) + 1);
  }
  const counted = (day) => (counts.get(day) || 0) >= STREAK_MIN_ANSWERS;
  const today = israelDay(now);

  // אם היום עוד לא הושלם, הרצף של אתמול עדיין בתוקף עד סוף היום
  let current = 0;
  for (let day = counted(today) ? today : shiftDay(today, -1); counted(day); day = shiftDay(day, -1)) current++;

  let best = 0;
  for (const day of counts.keys()) {
    if (!counted(day) || counted(shiftDay(day, 1))) continue;   // רק סופי רצפים
    let n = 0;
    for (let d = day; counted(d); d = shiftDay(d, -1)) n++;
    best = Math.max(best, n);
  }

  return { current, best, today, todayCount: counts.get(today) || 0 };
}

/* ---------- תגים ---------- */

const TABLE_BADGES = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) => ({
  key: `table${t}`, group: 'mastery', table: t, title: `לוח ה־${t}`, desc: `שליטה בכל התרגילים של ${t}`,
}));

export const BADGES = [
  { key: 'first', group: 'start', title: 'התחלה', desc: 'תרגיל ראשון' },
  { key: 'count100', group: 'count', need: 100, title: '100 תרגילים', desc: '100 תרגילים שנפתרו' },
  { key: 'count500', group: 'count', need: 500, title: '500 תרגילים', desc: '500 תרגילים שנפתרו' },
  { key: 'count1000', group: 'count', need: 1000, title: '1,000 תרגילים', desc: '1,000 תרגילים שנפתרו' },
  ...TABLE_BADGES,
  { key: 'tableAll', group: 'mastery', title: 'כל הלוח', desc: 'שליטה בכל 100 התרגילים' },
  { key: 'testPerfect', group: 'test', title: 'מבחן מושלם', desc: 'מבחן בלי אף טעות' },
  { key: 'testFast', group: 'test', title: 'מהיר כברק', desc: 'מבחן בפחות מדקה, 18 נכונות ומעלה' },
  { key: 'streak3', group: 'streak', need: 3, title: '3 ימים ברצף', desc: 'תרגול 3 ימים ברצף' },
  { key: 'streak7', group: 'streak', need: 7, title: 'שבוע ברצף', desc: 'תרגול 7 ימים ברצף' },
  { key: 'streak30', group: 'streak', need: 30, title: '30 ימים ברצף', desc: 'תרגול 30 ימים ברצף' },
];

export const BADGE_GROUPS = [
  { key: 'start', title: 'התחלה' },
  { key: 'count', title: 'כמות' },
  { key: 'mastery', title: 'שליטה' },
  { key: 'test', title: 'מבחנים' },
  { key: 'streak', title: 'רצף' },
];

// כמה הושג מתוך כמה נדרש לכל תג: { have, need }. התג מושג כש-have >= need.
export function badgeProgress(badge, { answers, tests, stats, streak }) {
  switch (badge.group) {
    case 'start': return { have: Math.min(answers.length, 1), need: 1 };
    case 'count': return { have: Math.min(answers.length, badge.need), need: badge.need };
    case 'streak': return { have: Math.min(Math.max(streak.current, streak.best), badge.need), need: badge.need };
    case 'mastery': {
      const facts = badge.table ? tableFacts(badge.table) : FACTS;
      return { have: facts.filter((f) => stats.get(f.key).level === 'mastered').length, need: facts.length };
    }
    case 'test': {
      const ok = badge.key === 'testPerfect'
        ? tests.some((t) => t.correct === t.total)
        : tests.some((t) => t.durationMs < FAST_TEST_MS && t.correct >= FAST_TEST_MIN_CORRECT);
      return { have: ok ? 1 : 0, need: 1 };
    }
    default: return { have: 0, need: 1 };
  }
}

export function earnedBadgeKeys(ctx) {
  return BADGES.filter((badge) => {
    const { have, need } = badgeProgress(badge, ctx);
    return have >= need;
  }).map((badge) => badge.key);
}
