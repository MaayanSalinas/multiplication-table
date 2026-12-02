// סנכרון עם הענן: שליחת התור (מה שעוד לא נשלח) ומשיכת היסטוריה בטלפון חדש.
//
// איך זה עובד:
// - כל תשובה, מבחן ותג נשמרים קודם בטלפון (store) עם synced: false.
// - כאן שולחים אותם ל-Supabase: מבחנים קודם (תשובה של מבחן מצביעה עליו), אחר כך תשובות ותגים.
// - שליחה חוזרת בטוחה: המזהה נוצר בטלפון, והשרת מתעלם מרשומה שכבר יש לו (ignoreDuplicates).
// - את profile_id ואת is_correct השרת ממלא ומחשב בעצמו, ולכן לא שולחים אותם.
// - מנסים לשלוח: רגע אחרי כל שינוי, כשהאינטרנט חוזר, כשיוצאים מהאפליקציה, ופעם בדקה.

import { store } from './store.js';
import { getClient } from './supabase.js';

const BATCH = 500;
const iso = (value) => new Date(value).toISOString();
const clampMs = (ms) => Math.max(0, Math.min(86_400_000, Math.round(Number(ms) || 0)));

// מפתחות התגים באפליקציה הם camelCase (tableAll), והשרת מקבל רק אותיות קטנות, ספרות ו-_ (table_all)
export const badgeToServer = (key) => key.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
export const badgeFromServer = (key) => key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());

const TO_SERVER = {
  tests: (r) => ({ id: r.id, started_at: r.at, duration_ms: clampMs(r.durationMs), question_count: r.total, correct_count: r.correct }),
  answers: (r) => ({
    id: r.id, a: r.a, b: r.b,
    given_answer: Number.isInteger(r.given) ? r.given : null,
    duration_ms: clampMs(r.ms), mode: r.mode, test_id: r.testId || null, answered_at: r.at,
  }),
  badges: (r) => ({ id: r.id, badge_key: badgeToServer(r.key), earned_at: r.at }),
};

const FROM_SERVER = {
  tests: (r) => ({ id: r.id, durationMs: r.duration_ms, total: r.question_count, correct: r.correct_count, at: iso(r.started_at) }),
  answers: (r) => ({
    id: r.id, a: r.a, b: r.b, given: r.given_answer, correct: r.is_correct, ms: r.duration_ms,
    mode: r.mode, testId: r.test_id, at: iso(r.answered_at),
  }),
  badges: (r) => ({ id: r.id, key: badgeFromServer(r.badge_key), at: iso(r.earned_at) }),
};

const TABLES = { tests: 'tests', answers: 'answers', badges: 'badges' };
const VIEWS = { tests: 'current_tests', answers: 'current_answers', badges: 'current_badges' };
const TIME = { tests: 'started_at', answers: 'answered_at', badges: 'earned_at' };

let running = null;
let again = false;
let onRejected = () => {};

// שולח את כל מה שממתין. מחזיר true אם הכול נשלח.
export function pushNow() {
  if (running) { again = true; return running; }
  const run = (async () => {
    try {
      do {
        again = false;
        if (!navigator.onLine || !store.getMeta('account')) return false;
        const pending = store.pending();
        for (const kind of ['tests', 'answers', 'badges']) {
          const rows = pending[kind];
          for (let i = 0; i < rows.length; i += BATCH) {
            const chunk = rows.slice(i, i + BATCH);
            const { error } = await getClient().from(TABLES[kind])
              .upsert(chunk.map(TO_SERVER[kind]), { onConflict: 'id', ignoreDuplicates: true });
            if (error) {
              console.warn(`sync: ${kind} failed`, error);
              // 42501 = אין הרשאה: הטלפון נותק מהפרופיל, או שהזהות לא תקפה
              if (error.code === '42501') onRejected(error);
              return false;
            }
            store.markSynced(kind, chunk.map((r) => r.id));
          }
        }
      } while (again);
      return true;
    } catch (err) {
      console.warn('sync: push failed', err);
      return false;
    }
  })();
  // מסמנים "באמצע שליחה" רק אחרי שההבטחה נוצרה, ומנקים כשהיא נגמרת.
  // (ניקוי בתוך הפונקציה עצמה נכשל כשהיא חוזרת מיד בלי לחכות לכלום: הניקוי קורה לפני הסימון)
  running = run;
  run.finally(() => { if (running === run) running = null; });
  return run;
}

// משיכת כל ההיסטוריה של הפרופיל מהענן (בטלפון חדש או אחרי איפוס)
export async function pullHistory(profileId) {
  const out = {};
  for (const kind of ['tests', 'answers', 'badges']) {
    out[kind] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await getClient().from(VIEWS[kind]).select('*')
        .eq('profile_id', profileId).order(TIME[kind]).range(from, from + 999);
      if (error) throw error;
      out[kind].push(...data.map(FROM_SERVER[kind]));
      if (data.length < 1000) break;
    }
  }
  store.mergeRemote(out);
  return out;
}

// מפעיל שליחה אוטומטית. rejected: נקרא כשהשרת מסרב (למשל הטלפון נותק)
export function startAutoSync({ rejected } = {}) {
  if (rejected) onRejected = rejected;
  let timer = null;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(pushNow, 1500);
  };
  store.subscribe(soon);
  addEventListener('online', () => pushNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pushNow(); });
  setInterval(() => { if (store.pending().answers.length || store.pending().tests.length || store.pending().badges.length) pushNow(); }, 60_000);
  pushNow();
}

