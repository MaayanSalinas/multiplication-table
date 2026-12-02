// נתוני דוגמה למסך הניהול (רק עם ‎?demo בכתובת, לצילומי תצוגה מקדימה). שמות ונתונים מומצאים.

import { allFacts } from '../logic.js';

const DAY = 86_400_000;
const now = Date.now();
const ago = (days, hours = 0) => new Date(now - days * DAY - hours * 3_600_000).toISOString();

export const ME = { is_admin: true, linked: true, profile: { id: 'p-me', display_name: 'אבא', is_admin_profile: true } };

const PEOPLE = [
  { id: 'p-noa', name: 'נועה', avatar: '🦊', color: 'coral', skill: 0.72, streak: 5, last: ago(0, 2), week: 164, devices: 1, total: 612, tests: 9 },
  { id: 'p-itay', name: 'איתי', avatar: '🐢', color: 'teal', skill: 0.38, streak: 0, last: ago(3, 5), week: 22, devices: 1, total: 241, tests: 2 },
  { id: 'p-michal', name: 'מיכל', avatar: '🌟', color: 'amber', skill: 0, streak: 0, last: null, week: 0, devices: 0, total: 0, tests: 0, code: ago(-6) },
  { id: 'p-me', name: 'אבא', avatar: '🦉', color: 'indigo', skill: 1, streak: 2, last: ago(1, 1), week: 40, devices: 1, total: 180, tests: 3, admin: true },
];

export const OVERVIEW = PEOPLE.map((p) => ({
  profile_id: p.id,
  display_name: p.name,
  avatar: p.avatar,
  color: p.color,
  is_admin_profile: Boolean(p.admin),
  progress_reset_at: null,
  total_answers: p.total,
  mastered_facts: Math.round(p.skill * 100),
  mastery_percent: Math.round(p.skill * 100),
  current_streak: p.streak,
  last_answered_at: p.last,
  test_count: p.tests,
  device_count: p.devices,
  week_answers: p.week,
  active_code_expires_at: p.code || null,
}));

// תשובות מומצאות שנותנות מפת שליטה אמינה לפי "רמת" האדם
function fakeAnswers(skill) {
  const out = [];
  let seed = Math.round(skill * 1000) + 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (const { a, b } of allFacts()) {
    const ease = 1 - (Math.min(a, b) - 1) / 9 * 0.8 - (a === 10 || b === 10 || a === 1 || b === 1 ? -0.5 : 0);
    const p = Math.min(0.97, skill * 0.7 + ease * 0.5);
    if (skill > 0 && rnd() < 0.08 + skill * 0.9) {
      const n = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) out.push({ a, b, correct: rnd() < p, at: ago(Math.floor(rnd() * 14), rnd() * 10) });
    }
  }
  // הדגשה: כמה תרגילים "קשים" קבועים לנועה
  if (skill > 0.5 && skill < 1) {
    for (const [a, b] of [[7, 8], [6, 7], [8, 7], [6, 9]]) for (const ok of [false, true, false, false]) out.push({ a, b, correct: ok, at: ago(0, 3) });
  }
  return out.sort((x, y) => (x.at < y.at ? -1 : 1));
}

function fakeDaily(person) {
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const base = person.skill > 0 ? Math.round((person.week / 7) * (0.4 + ((i * 37) % 10) / 8)) : 0;
    const n = person.id === 'p-itay' && i < 3 ? 0 : base;
    if (n) days.push({ day: ago(i).slice(0, 10), answers: n, correct: Math.round(n * (0.6 + person.skill * 0.35)), minutes: Math.round(n * 0.12 * 10) / 10 });
  }
  return days;
}

function fakeTests(person) {
  const scores = [12, 14, 13, 16, 15, 17, 16, 18, 19].slice(-person.tests);
  return scores.map((s, i) => ({ at: ago(person.tests - i), durationMs: 140_000 - i * 9_000, total: 20, correct: Math.min(20, s + Math.round(person.skill * 2)) }));
}

export function detail(id) {
  const person = PEOPLE.find((p) => p.id === id) || PEOPLE[0];
  return {
    profile: OVERVIEW.find((r) => r.profile_id === person.id),
    answers: fakeAnswers(person.skill),
    tests: fakeTests(person),
    daily: fakeDaily(person),
    devices: person.devices ? [{ user_id: 'dev-1', linked_at: ago(20), last_seen_at: person.last || ago(1) }] : [],
  };
}

export const CODE = { code: 'K7MD42PX', code_display: 'K7MD-42PX', expires_at: ago(-7) };
