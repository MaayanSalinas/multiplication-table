// שכבת הנתונים של מסך הניהול: כל הקריאות לשרת במקום אחד.
// כל קריאה כאן עוברת את כללי ה-RLS במסד: רק מי שרשום בטבלת המנהלים מקבל נתונים.
// במצב דוגמה (‎?demo) מוחזרים נתוני דוגמה מהזיכרון, בלי שרת.

import { getClient, getMe } from '../supabase.js';

export const isDemo = new URLSearchParams(location.search).has('demo');
let demo = null;
const demoData = async () => (demo ||= await import(`./demo.js${new URL(import.meta.url).search}`));

const iso = (value) => new Date(value).toISOString();
const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// מי מחובר: { is_admin, linked, profile }
export async function whoAmI() {
  if (isDemo) return (await demoData()).ME;
  return getMe({ refresh: true });
}

export async function sendMagicLink(email) {
  if (isDemo) return;
  const { error } = await getClient().auth.signInWithOtp({
    email,
    // shouldCreateUser: false = האפליקציה לא יוצרת חשבונות. רק המשתמש שנוצר ידנית ב-Supabase יכול להיכנס
    options: { shouldCreateUser: false, emailRedirectTo: `${location.origin}${location.pathname}` },
  });
  if (error) throw error;
}

export async function signOut() {
  if (isDemo) return;
  await getClient().auth.signOut();
}

// שורה לכל פרופיל: שם, שליטה, רצף, תרגול אחרון, טלפונים, קוד פעיל
export async function overview() {
  if (isDemo) return (await demoData()).OVERVIEW;
  const c = getClient();
  const since = new Date(Date.now() - 6 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const [rows, week] = await Promise.all([
    c.from('stats_overview').select('*').order('created_at').then(check),
    c.from('stats_daily').select('profile_id,answers').gte('day', since).then(check),
  ]);
  // כמה תרגילים כל אחד פתר ב-7 הימים האחרונים
  const perProfile = new Map();
  for (const d of week) perProfile.set(d.profile_id, (perProfile.get(d.profile_id) || 0) + d.answers);
  return rows.map((r) => ({ ...r, week_answers: perProfile.get(r.profile_id) || 0 }));
}

// כל מה שצריך למסך של פרופיל אחד
export async function profileDetail(id) {
  if (isDemo) return (await demoData()).detail(id);
  const c = getClient();
  const [row, answers, tests, daily, devices] = await Promise.all([
    c.from('stats_overview').select('*').eq('profile_id', id).maybeSingle().then(check),
    fetchAll(c.from('current_answers').select('a,b,is_correct,answered_at').eq('profile_id', id).order('answered_at')),
    c.from('current_tests').select('started_at,duration_ms,question_count,correct_count').eq('profile_id', id).order('started_at').then(check),
    c.from('stats_daily').select('day,answers,correct,minutes').eq('profile_id', id).order('day').then(check),
    c.from('profile_devices').select('user_id,linked_at,last_seen_at').eq('profile_id', id).order('linked_at').then(check),
  ]);
  return {
    profile: row,
    answers: answers.map((r) => ({ a: r.a, b: r.b, correct: r.is_correct, at: iso(r.answered_at) })),
    tests: tests.map((t) => ({ at: iso(t.started_at), durationMs: t.duration_ms, total: t.question_count, correct: t.correct_count })),
    daily,
    devices,
  };
}

async function fetchAll(query) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(await query.range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function createProfile({ name, avatar, color, forMe = false }) {
  if (isDemo) return 'demo-new';
  return check(await getClient().rpc('create_profile', { p_display_name: name, p_avatar: avatar, p_color: color, p_for_me: forMe }));
}

// { code, code_display, expires_at }. הקוד עצמו מוחזר פעם אחת בלבד ולא נשמר בשום מקום
export async function createCode(profileId) {
  if (isDemo) return (await demoData()).CODE;
  return check(await getClient().rpc('create_login_code', { p_profile_id: profileId }));
}

export async function revokeDevice(userId) {
  if (isDemo) return true;
  return check(await getClient().rpc('revoke_device', { p_user_id: userId }));
}

export async function resetProgress(profileId) {
  if (isDemo) return null;
  return check(await getClient().rpc('reset_progress', { p_profile_id: profileId }));
}

export async function undoReset(profileId) {
  if (isDemo) return true;
  return check(await getClient().rpc('undo_reset_progress', { p_profile_id: profileId }));
}

export async function updateProfile(profileId, fields) {
  if (isDemo) return;
  check(await getClient().from('profiles').update(fields).eq('id', profileId));
}

export async function deleteProfile(profileId) {
  if (isDemo) return;
  check(await getClient().from('profiles').delete().eq('id', profileId));
}
