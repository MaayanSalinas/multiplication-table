// בדיקות ללוגיקה (js/logic.js), בלי ספריות: node tools/test-logic.mjs
// כלי פיתוח בלבד.

import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (err) { console.log(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}

const T0 = Date.parse('2026-12-01T10:00:00Z');
let clock = T0;
const ans = (a, b, correct, at) => ({ a, b, correct, at: new Date(at ?? (clock += 1000)).toISOString() });
const many = (n, at) => Array.from({ length: n }, (_, i) => ans(1 + (i % 10), 1, true, at + i * 1000));

console.log('שליטה וקושי');
test('תרגיל שלא נענה: עוד לא', () => assert.equal(L.levelOf([]), 'none'));
test('3 נכונות אחרונות ברצף: שליטה', () => assert.equal(L.levelOf([true, true, true]), 'mastered'));
test('2 נכונות בלבד: בדרך', () => assert.equal(L.levelOf([true, true]), 'learning'));
test('טעויות ואז 3 נכונות: שליטה', () => assert.equal(L.levelOf([false, false, true, true, true]), 'mastered'));
test('טעות אחרי שליטה: בדרך, לא קשה', () => assert.equal(L.levelOf([true, true, true, false]), 'learning'));
test('טעות יחידה: קשה', () => assert.equal(L.levelOf([false]), 'hard'));
test('2 טעויות מתוך 5 אחרונות: קשה', () => assert.equal(L.levelOf([true, false, true, false, true]), 'hard'));
test('6x7 ו-7x6 נספרים בנפרד', () => {
  const stats = L.buildStats([ans(6, 7, true), ans(6, 7, true), ans(6, 7, true), ans(7, 6, false)]);
  assert.equal(stats.get('6x7').level, 'mastered');
  assert.equal(stats.get('7x6').level, 'hard');
  assert.equal(stats.get('6x7').run, 3);
});
test('רק 5 התשובות האחרונות נחשבות לקושי', () => {
  const stats = L.buildStats([ans(3, 4, false), ans(3, 4, false), ans(3, 4, true), ans(3, 4, true), ans(3, 4, false), ans(3, 4, true), ans(3, 4, true)]);
  assert.deepEqual(stats.get('3x4').recent, [true, true, false, true, true]);
  assert.equal(stats.get('3x4').level, 'learning');
});
test('סיכום: 100 תרגילים ואחוז שליטה', () => {
  const answers = [];
  for (let b = 1; b <= 10; b++) for (let k = 0; k < 3; k++) answers.push(ans(7, b, true));
  const stats = L.buildStats(answers);
  const sum = L.summarize(stats);
  assert.equal(sum.mastered, 10);
  assert.equal(sum.none, 90);
  assert.equal(sum.percent, 10);
  assert.equal(L.tableMastered(stats, 7), true);
  assert.equal(L.tableMastered(stats, 8), false);
});
test('התרגיל שהכי כדאי לחזק', () => {
  const stats = L.buildStats([ans(6, 7, false), ans(7, 8, false), ans(7, 8, false)]);
  assert.equal(L.hardestFact(stats).key, '7x8');
  assert.equal(L.hardestFact(L.buildStats([])), null);
});

console.log('בחירה משוקללת');
test('תרגיל קשה עולה בערך פי 6 מתרגיל בשליטה', () => {
  const stats = L.buildStats([ans(2, 1, true), ans(2, 1, true), ans(2, 1, true), ans(2, 2, false)]);
  const pool = [{ a: 2, b: 1, key: '2x1' }, { a: 2, b: 2, key: '2x2' }];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let hard = 0;
  for (let i = 0; i < 7000; i++) if (L.pickFact(pool, stats, [], rnd).key === '2x2') hard++;
  assert.ok(Math.abs(hard / 7000 - 6 / 7) < 0.02, `קיבלנו ${hard / 7000}`);
});
test('תרגילים אחרונים לא חוזרים מיד', () => {
  const stats = L.buildStats([]);
  const pool = L.poolForTables([7]);
  for (let i = 0; i < 200; i++) assert.notEqual(L.pickFact(pool, stats, ['7x3', '7x4']).key, '7x3');
});
test('לוח ה-7 הוא 7x1 עד 7x10', () => {
  const pool = L.poolForTables([7]);
  assert.equal(pool.length, 10);
  assert.ok(pool.every((f) => f.a === 7));
  assert.equal(L.poolForTables([6, 7, 8]).length, 30);
});

console.log('מבחן');
test('20 תרגילים שונים', () => {
  const facts = L.makeTest();
  assert.equal(facts.length, 20);
  assert.equal(new Set(facts.map((f) => f.key)).size, 20);
});
test('השיא: הכי הרבה נכונות, ובשוויון הזמן הקצר', () => {
  const tests = [{ correct: 18, durationMs: 90_000 }, { correct: 19, durationMs: 200_000 }, { correct: 19, durationMs: 150_000 }];
  assert.equal(L.bestTest(tests), tests[2]);
  assert.equal(L.bestTest([]), null);
});

console.log('רצף ימים (שעון ישראל)');
test('תאריך לפי ישראל ולא לפי UTC', () => {
  assert.equal(L.israelDay('2026-12-01T21:59:00Z'), '2026-12-01');   // 23:59 בישראל
  assert.equal(L.israelDay('2026-12-01T22:01:00Z'), '2026-12-02');   // 00:01 בישראל
  assert.equal(L.israelDay('2026-07-01T20:59:00Z'), '2026-07-01');   // שעון קיץ: 23:59
  assert.equal(L.israelDay('2026-07-01T21:01:00Z'), '2026-07-02');   // שעון קיץ: 00:01
});
test('יום נספר רק מ-10 תרגילים', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(L.streakInfo(many(9, now - 3_600_000), now).current, 0);
  assert.equal(L.streakInfo(many(10, now - 3_600_000), now).current, 1);
  assert.equal(L.streakInfo(many(10, now - 3_600_000), now).todayCount, 10);
});
test('רצף של 3 ימים, והיום עוד לא הושלם', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');
  const day = 86_400_000;
  const answers = [...many(10, now - 3 * day), ...many(12, now - 2 * day), ...many(10, now - day), ...many(4, now - 60_000)];
  const s = L.streakInfo(answers, now);
  assert.equal(s.current, 3);      // אתמול ושני הימים שלפניו. היום עדיין פתוח
  assert.equal(s.todayCount, 4);
  assert.equal(s.best, 3);
});
test('יום חסר שובר את הרצף, והשיא נשמר', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  const day = 86_400_000;
  const answers = [...many(10, now - 6 * day), ...many(10, now - 5 * day), ...many(10, now - 4 * day), ...many(10, now - 60_000)];
  const s = L.streakInfo(answers, now);
  assert.equal(s.current, 1);
  assert.equal(s.best, 3);
});
test('תרגילים סביב חצות נספרים ליום הנכון', () => {
  const beforeMidnight = Date.parse('2026-12-01T21:50:00Z');   // 23:50 בישראל
  const answers = [...many(5, beforeMidnight), ...many(5, beforeMidnight + 15 * 60_000)];   // 5 לפני חצות, 5 אחרי
  const s = L.streakInfo(answers, Date.parse('2026-12-01T22:30:00Z'));
  assert.equal(s.todayCount, 5);
  assert.equal(s.current, 0);
});

console.log('תגים');
const ctx = (answers, tests = []) => ({ answers, tests, stats: L.buildStats(answers), streak: L.streakInfo(answers, T0 + 86_400_000) });
test('19 תגים', () => assert.equal(L.BADGES.length, 19));
test('בלי נתונים: אין תגים', () => assert.deepEqual(L.earnedBadgeKeys(ctx([])), []));
test('תרגיל ראשון, גם אם שגוי', () => assert.deepEqual(L.earnedBadgeKeys(ctx([ans(2, 2, false)])), ['first']));
test('100 תרגילים סופר כל תשובה', () => {
  const answers = Array.from({ length: 100 }, (_, i) => ans(9, 9, i % 2 === 0, T0 + i));
  assert.ok(L.earnedBadgeKeys(ctx(answers)).includes('count100'));
  assert.ok(!L.earnedBadgeKeys(ctx(answers.slice(1))).includes('count100'));
});
test('שליטה בלוח ה-7', () => {
  const answers = [];
  for (let b = 1; b <= 10; b++) for (let k = 0; k < 3; k++) answers.push(ans(7, b, true));
  const keys = L.earnedBadgeKeys(ctx(answers));
  assert.ok(keys.includes('table7'));
  assert.ok(!keys.includes('table8') && !keys.includes('tableAll'));
});
test('שליטה בכל הלוח', () => {
  const answers = [];
  for (const f of L.allFacts()) for (let k = 0; k < 3; k++) answers.push(ans(f.a, f.b, true));
  const keys = L.earnedBadgeKeys(ctx(answers));
  assert.ok(keys.includes('tableAll') && keys.includes('table2') && keys.includes('table10'));
});
test('מבחן מושלם', () => {
  assert.ok(L.earnedBadgeKeys(ctx([ans(1, 1, true)], [{ correct: 20, total: 20, durationMs: 120_000 }])).includes('testPerfect'));
  assert.ok(!L.earnedBadgeKeys(ctx([ans(1, 1, true)], [{ correct: 19, total: 20, durationMs: 120_000 }])).includes('testPerfect'));
});
test('מבחן בפחות מדקה דורש 18 נכונות', () => {
  assert.ok(L.earnedBadgeKeys(ctx([ans(1, 1, true)], [{ correct: 18, total: 20, durationMs: 59_000 }])).includes('testFast'));
  assert.ok(!L.earnedBadgeKeys(ctx([ans(1, 1, true)], [{ correct: 17, total: 20, durationMs: 30_000 }])).includes('testFast'));
  assert.ok(!L.earnedBadgeKeys(ctx([ans(1, 1, true)], [{ correct: 20, total: 20, durationMs: 60_000 }])).includes('testFast'));
});
test('תג רצף לפי הרצף הטוב ביותר', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  const day = 86_400_000;
  const answers = [...many(10, now - 6 * day), ...many(10, now - 5 * day), ...many(10, now - 4 * day)];
  const c = { answers, tests: [], stats: L.buildStats(answers), streak: L.streakInfo(answers, now) };
  assert.equal(c.streak.current, 0);
  assert.ok(L.earnedBadgeKeys(c).includes('streak3'));
  assert.ok(!L.earnedBadgeKeys(c).includes('streak7'));
});

console.log(`\n${passed} בדיקות עברו${process.exitCode ? ', ויש כישלונות' : ''}`);
