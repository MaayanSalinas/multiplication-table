// מחבר בין הנתונים (store) לחישובים (logic).
// החישוב נשמר בזיכרון ומתבצע מחדש רק כשהנתונים השתנו (לפי store.version).

import { store } from './store.js';
import { buildStats, summarize, hardestFact, bestTest, streakInfo, earnedBadgeKeys, israelDay } from './logic.js';

let cache = null;

export function getProgress() {
  const today = israelDay(Date.now());
  if (cache && cache.version === store.version && cache.today === today) return cache;

  const answers = store.answers;
  const tests = store.tests;
  const stats = buildStats(answers);
  const streak = streakInfo(answers);

  cache = {
    version: store.version,
    today,
    answers,
    tests,
    stats,                          // Map: '6x7' -> { level, run, recent, ... }
    summary: summarize(stats),      // { mastered, learning, hard, none, percent }
    streak,                         // { current, best, todayCount }
    hardest: hardestFact(stats),
    bestTest: bestTest(tests),
    earned: new Set(store.badges.map((badge) => badge.key)),
  };
  return cache;
}

// בודק אם הושגו תגים חדשים, שומר אותם ומחזיר את רשימת המפתחות החדשים.
// תג שהושג נשאר לתמיד, גם אם השליטה ירדה אחר כך.
export function awardNewBadges() {
  const p = getProgress();
  const fresh = earnedBadgeKeys(p).filter((key) => !p.earned.has(key));
  for (const key of fresh) store.awardBadge(key);
  return fresh;
}
