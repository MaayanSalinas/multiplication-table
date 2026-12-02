// החיבור ל-Supabase: לקוח אחד לכל האפליקציה, התחברות, ו"מי אני".
// הספרייה supabase-js נטענת כקובץ רגיל (vendor/supabase-*.umd.js) ויוצרת את window.supabase.
//
// התחברות:
// - בן משפחה: הטלפון מקבל זהות אנונימית (בלי מייל וסיסמה) בפעם הראשונה, והקוד החד־פעמי
//   מחבר את הזהות הזאת לפרופיל שלו. הזהות נשמרת בטלפון ומתחדשת לבד.
// - מנהל: קישור במייל (שלב 5). הקישור חוזר לאתר עם הזהות בחלק שאחרי ה-#,
//   ו-supabase-js קורא אותה משם ומנקה את הכתובת (detectSessionInUrl).

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

let client = null;
let meCache = null;

export function getClient() {
  if (!client) {
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
        storageKey: 'mt-auth',
      },
    });
  }
  return client;
}

// זהות קיימת, ואם אין: זהות אנונימית חדשה. רק כשבאמת אין, אחרת הטלפון "שוכח" את המשתמש.
export async function ensureSession() {
  const auth = getClient().auth;
  const { data } = await auth.getSession();
  if (data.session) return data.session;
  const res = await auth.signInAnonymously();
  if (res.error) throw res.error;
  meCache = null;
  return res.data.session;
}

// { linked, is_admin, profile: { id, display_name, avatar, color, is_admin_profile, progress_reset_at } | null }
export async function getMe({ refresh = false } = {}) {
  if (meCache && !refresh) return meCache;
  const { data, error } = await getClient().rpc('get_me');
  if (error) throw error;
  meCache = data;
  return data;
}

// מימוש קוד חד־פעמי. מחזיר את התשובה של השרת כמו שהיא ({ ok, profile } או { ok:false, reason, ... })
export async function redeemCode(code) {
  await ensureSession();
  const { data, error } = await getClient().rpc('redeem_code', { p_code: code });
  if (error) throw error;
  meCache = null;
  return data;
}

export function onAuthChange(fn) {
  const { data } = getClient().auth.onAuthStateChange((event, session) => {
    meCache = null;
    fn(event, session);
  });
  return () => data.subscription.unsubscribe();
}
