// נתוני דוגמה לצילומי מסך (נטען רק כשיש ‎?demo בכתובת, ורק לזיכרון).
// יוצר היסטוריה של 5 ימים: חלק מהלוח בשליטה, חלק בדרך, כמה תרגילים קשים.

import { store } from './store.js';
import { allFacts } from './logic.js';
import { awardNewBadges } from './progress.js';
import { demoInstallState } from './install.js';

const DAY = 86_400_000;

function targetLevel(a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (lo === 1 || hi === 10 || (a === 2 && b === 2)) return 'mastered';
  if (['6x7', '6x8', '7x8', '7x9'].includes(`${lo}x${hi}`)) return 'hard';
  if (lo <= 3 || lo === 5 || hi === 5 || (lo === 4 && hi <= 6)) return 'learning';
  return 'none';
}

const SEQUENCES = {
  mastered: [[1, 1, 1], [0, 1, 1, 1]],
  learning: [[1], [1, 1], [0, 1, 1]],
  hard: [[0, 1, 0]],
};

export function seedDemo() {
  const now = Date.now();
  const answers = [];
  let n = 0;

  const add = (a, b, ok, at) => answers.push({
    id: `demo-${n++}`, a, b, given: ok ? a * b : a * b + 1, correct: Boolean(ok), ms: 2500, mode: 'practice', testId: null,
    at: new Date(at).toISOString(),
  });

  let i = 0;
  for (const { a, b } of allFacts()) {
    const level = targetLevel(a, b);
    if (level === 'none') continue;
    const options = SEQUENCES[level];
    const seq = a === 7 && b === 8 ? [0, 0, 1, 0] : options[i % options.length];
    const daysAgo = 1 + (i % 5);
    seq.forEach((ok, k) => add(a, b, ok, now - daysAgo * DAY - 60_000 + i * 50 + k));
    i++;
  }

  // ארבע תשובות מהיום (על תרגילים קשים, כדי שהרמות לא ישתנו)
  [[6, 7, 0], [7, 8, 0], [6, 8, 1], [7, 9, 0]].forEach(([a, b, ok], k) => add(a, b, ok, now - 30_000 + k * 1000));

  // התשובות של המבחן האחרון (אתמול): 18 נכונות ושתי טעויות, על תרגילים שהרמה שלהם לא תשתנה
  const testAt = now - DAY;
  const testFacts = [[1, 3], [10, 4], [1, 7], [10, 9], [6, 8, 46], [1, 5], [10, 2], [1, 9], [10, 6], [1, 2],
    [7, 9, 56], [10, 8], [1, 6], [10, 3], [1, 8], [10, 7], [1, 4], [10, 5], [1, 10], [10, 10]];
  testFacts.forEach(([a, b, wrongGiven], k) => answers.push({
    id: `demo-ta${k}`, a, b, given: wrongGiven || a * b, correct: !wrongGiven, ms: 5000, mode: 'test', testId: 'demo-t2',
    at: new Date(testAt - 102_000 + k * 5000).toISOString(),
  }));

  store.mergeRemote({
    answers,
    tests: [
      { id: 'demo-t1', durationMs: 131_000, total: 20, correct: 16, at: new Date(now - 3 * DAY).toISOString() },
      { id: 'demo-t2', durationMs: 102_000, total: 20, correct: 18, at: new Date(now - DAY).toISOString() },
    ],
    profile: { name: 'נועה' },
  });
  store.setMeta('practiceTables', [6, 7, 8]);
  awardNewBadges();
}

// עזרים לצילומי מסך של מצבי ביניים:
//   ?keys=5,6,ok   לוחץ על מקשי המקלדת שלנו לפי הסדר ("auto" מקליד את התשובה הנכונה)
//   ?freeze=1      עוצר מעבר אוטומטי לתרגיל הבא, כדי שהמשוב יישאר על המסך
const query = new URLSearchParams(location.search);

//   ?install=prompt|manual|done   מצב מסך ההתקנה. בלי הפרמטר: כאילו האפליקציה כבר מותקנת
demoInstallState(query.get('install') || 'standalone');

if (query.has('freeze')) {
  const realTimeout = window.setTimeout;
  window.setTimeout = (fn, ms, ...args) => (ms >= 500 ? 0 : realTimeout(fn, ms, ...args));
}

let played = false;

export function afterRender() {
  if (played || !query.has('keys')) return;
  played = true;
  for (const key of query.get('keys').split(',')) {
    const card = document.querySelector('.q-card[data-a][data-b]');
    const sequence = key === 'auto' && card ? String(card.dataset.a * card.dataset.b).split('') : [key];
    for (const k of sequence) {
      const btn = document.querySelector(`.key[data-key="${k}"]`);
      if (btn) btn.click();
    }
  }
}
