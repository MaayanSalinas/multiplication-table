// נקודת הכניסה: טוען את הנתונים, מחבר את כפתורי הסרגל העליון ומצייר את המסך לפי הכתובת.
//
// סדר העלייה (שלב 4):
// 1. הנתונים המקומיים נטענים מהטלפון. אם הטלפון כבר מחובר לפרופיל, המסך מצויר מיד,
//    גם בלי אינטרנט, וכל הבדיקות מול השרת קורות ברקע.
// 2. טלפון שעוד לא מחובר מקבל מ-Supabase זהות אנונימית, ושואלים את השרת "מי אני".
//    לא מחובר לפרופיל -> מסך הקוד. מחובר -> מושכים את ההיסטוריה ומציגים את המסך הראשי.
// 3. מנהל רואה כפתור "ניהול". מסך הניהול נטען רק כשנכנסים אליו (ומשם הוא בודק בעצמו הרשאות).

import { store } from './store.js';
import { initPrefs } from './prefs.js';
import { onNavigate, currentRoute, back, go, redirect } from './nav.js';
import { icon } from './ui.js';
import * as home from './screens/home.js';
import * as table from './screens/table.js';
import * as practice from './screens/practice.js';
import * as test from './screens/test.js';
import * as badges from './screens/badges.js';
import * as install from './screens/install.js';
import * as login from './screens/login.js';
import { isStandalone, installSkipped } from './install.js';
import { ADMIN_ROUTE, ADMIN_VERSION } from './config.js';

const demo = new URLSearchParams(location.search).has('demo');

// מסך הקוד, מחובר לשרת. במצב דוגמה משתמשים במסך כמו שהוא (עם מצבי שגיאה לצילום)
const loginScreen = demo ? login : {
  title: login.title,
  mount: (el) => login.mountWith(el, {
    redeem: async (code) => (await import('./supabase.js')).redeemCode(code),
    onDone: () => afterLinked(),
  }),
};

// מסך הניהול: קובץ נפרד שנטען רק כשנכנסים לכתובת שלו
const adminScreen = {
  title: 'ניהול',
  lazy: () => import(`./admin/index.js?v=${ADMIN_VERSION}`),
};

const routes = { '': home, table, practice, test, badges, install, login: loginScreen, [ADMIN_ROUTE]: adminScreen };
const OPEN_ROUTES = new Set(['login', ADMIN_ROUTE]);   // מותרים גם לטלפון שעוד לא מחובר

const view = document.getElementById('view');
const topStart = document.getElementById('topbar-start');
let cleanup = null;
let afterRender = null;   // משמש רק במצב דוגמה
let renderId = 0;

const BRAND = '<div class="brand"><span class="brand-mark" aria-hidden="true">×</span><span>לוח הכפל</span></div>';

const linked = () => demo || Boolean(store.getMeta('account'));

async function render() {
  const id = ++renderId;
  if (cleanup) cleanup();
  cleanup = null;

  const { name, params } = currentRoute();
  let screen = routes[name];
  if (!screen) {
    history.replaceState(null, '', '#/');
    return render();
  }
  if (!linked() && !OPEN_ROUTES.has(name)) {
    history.replaceState(null, '', '#/login');
    return render();
  }

  if (screen.lazy) {
    try {
      const mod = await screen.lazy();
      screen = mod.default || mod;
    } catch (err) {
      console.warn('screen failed to load', err);
      screen = { title: screen.title, mount: (el) => { el.innerHTML = '<p class="load-error">המסך לא נטען. צריך חיבור לאינטרנט.</p>'; } };
    }
    if (id !== renderId) return;   // בינתיים עברו למסך אחר
  }

  if (screen === home || screen === loginScreen) {
    topStart.innerHTML = BRAND;
  } else {
    topStart.innerHTML = `<button class="icon-btn back" id="btn-back" type="button" aria-label="חזרה">${icon('chevron')}</button>
      <h1 class="screen-title">${screen.title}</h1>`;
    document.getElementById('btn-back').addEventListener('click', back);
  }

  view.className = `view view-${name || 'home'}`;
  view.innerHTML = '';
  cleanup = screen.mount(view, params) || null;
  scrollTo(0, 0);
  if (afterRender) afterRender();
}

/* ---------- חיבור לשרת ---------- */

let api = null;   // המודולים supabase.js ו-sync.js, נטענים פעם אחת
async function loadApi() {
  if (!api) {
    const [sb, sync] = await Promise.all([import('./supabase.js'), import('./sync.js')]);
    api = { ...sb, ...sync };
  }
  return api;
}

// מעדכן את המצב המקומי לפי תשובת השרת "מי אני"
async function applyMe(me) {
  const { pushNow, pullHistory } = await loadApi();
  const account = store.getMeta('account');

  if (!me.linked) {
    if (account) {
      // הטלפון נותק מהפרופיל (במסך הניהול). הנתונים המקומיים כבר לא שייכים לאף אחד
      await store.reset();
    }
    if (me.is_admin) {
      // מנהל שעוד אין לו פרופיל שחקן: אין מה לתרגל, הולכים למסך הניהול
      if (currentRoute().name !== ADMIN_ROUTE) redirect(ADMIN_ROUTE);
    } else if (!OPEN_ROUTES.has(currentRoute().name)) {
      redirect('login');
    }
    return;
  }

  const p = me.profile;
  const resetAt = p.progress_reset_at || null;
  const sameProfile = account && account.profileId === p.id;

  if (!sameProfile || account.resetAt !== resetAt) {
    // טלפון חדש, פרופיל אחר, או שההתקדמות אופסה: שולחים מה שאפשר, מתחילים נקי ומושכים מהענן
    if (sameProfile) await pushNow();
    await store.reset();
    store.setMeta('account', { profileId: p.id, isAdmin: me.is_admin, resetAt });
    store.setProfile({ name: p.display_name });
    await pullHistory(p.id);
  } else {
    store.setMeta('account', { ...account, isAdmin: me.is_admin });
    if (!store.profile || store.profile.name !== p.display_name) store.setProfile({ name: p.display_name });
  }
}

// אחרי מימוש קוד מוצלח
async function afterLinked() {
  const { getMe } = await loadApi();
  await applyMe(await getMe({ refresh: true }));
  redirect('');
  if (!isStandalone() && !installSkipped()) go('install');
}

// בדיקה מול השרת. בלי אינטרנט: פשוט ממשיכים עם מה שיש בטלפון
async function connect() {
  const { ensureSession, getMe, startAutoSync } = await loadApi();
  await ensureSession();
  const before = JSON.stringify(store.getMeta('account') || null);
  await applyMe(await getMe({ refresh: true }));
  if (JSON.stringify(store.getMeta('account') || null) !== before) render();
  startAutoSync({
    rejected: async () => {
      try { await applyMe(await getMe({ refresh: true })); render(); } catch (err) { console.warn(err); }
    },
  });
}

/* ---------- עלייה ---------- */

await store.init({ memory: demo });
if (demo) {
  const demoTools = await import('./demo.js');
  demoTools.seedDemo();
  afterRender = demoTools.afterRender;
}

initPrefs({ themeBtn: document.getElementById('btn-theme'), soundBtn: document.getElementById('btn-sound') });

// חזרה מקישור הכניסה במייל: הזהות נמצאת בכתובת. נותנים ל-supabase-js לקרוא ולנקות אותה לפני הניתוב
if (!demo && /access_token=|error_description=/.test(location.hash)) {
  // קישור שפג או שכבר נוצל חוזר עם error_code בכתובת. שומרים אותו כדי שמסך הכניסה יסביר מה קרה
  const failed = new URLSearchParams(location.hash.slice(1)).get('error_code')
    || (/error_description=/.test(location.hash) ? 'unknown' : null);
  if (failed) sessionStorage.setItem('mt.linkError', failed);
  const { getClient } = await loadApi();
  await getClient().auth.getSession();
  history.replaceState(null, '', `${location.pathname}#/${ADMIN_ROUTE}`);
}

onNavigate(render);

if (demo) {
  render();
} else if (linked()) {
  render();
  if (!isStandalone() && !installSkipped() && currentRoute().name === '') go('install');
  connect().catch((err) => console.warn('offline or server error, using local data', err));
} else {
  // טלפון שעוד לא מחובר: קודם שואלים את השרת (אולי זה טלפון של מנהל, או חיבור שכבר קיים)
  view.innerHTML = '<p class="boot-msg">רגע…</p>';
  try {
    await connect();
  } catch (err) {
    console.warn('connect failed', err);
  }
  render();
}

// Service Worker לעבודה בלי אינטרנט. במחשב הפיתוח (localhost) הוא כבוי כדי שלא יגיש
// קבצים ישנים בזמן עבודה. אפשר להדליק אותו שם עם ‎?sw בכתובת.
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && !demo && (!local || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('service worker failed', err));
}
