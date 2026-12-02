// התקנה למסך הבית.
// באנדרואיד (Chrome) הדפדפן שולח אירוע beforeinstallprompt כשהאתר ניתן להתקנה.
// שומרים את האירוע, וכשלוחצים על הכפתור שלנו מפעילים אותו: כך נפתח חלון ההתקנה של הדפדפן.
// בדפדפן שלא שולח את האירוע אין כפתור, ומציגים הסבר איך להתקין דרך התפריט.

let deferred = null;       // האירוע השמור, אם הדפדפן שלח אותו
let installed = false;     // הותקן בזמן שהדף פתוח
let forcedStandalone = false;
const listeners = new Set();

const notify = () => { for (const fn of listeners) fn(); };

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();      // מונע את הבאנר האוטומטי של הדפדפן. ההתקנה תהיה מהכפתור שלנו
  deferred = e;
  notify();
});

addEventListener('appinstalled', () => {
  deferred = null;
  installed = true;
  notify();
});

// האם האפליקציה רצה עכשיו כאפליקציה מותקנת (במסך מלא, בלי שורת כתובת)
export const isStandalone = () => forcedStandalone || matchMedia('(display-mode: standalone)').matches;
export const canPrompt = () => Boolean(deferred);
export const justInstalled = () => installed;

// פותח את חלון ההתקנה של הדפדפן. מחזיר true אם המשתמש אישר
export async function promptInstall() {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'accepted') installed = true;
  notify();
  return outcome === 'accepted';
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// "אחר כך": לא מציגים שוב את מסך ההתקנה בפתיחה. אפשר לחזור אליו מהמסך הראשי
export function skipInstall() { try { localStorage.setItem('mt.installSkipped', '1'); } catch { /* אחסון חסום */ } }
export function installSkipped() { try { return localStorage.getItem('mt.installSkipped') === '1'; } catch { return false; } }

// לצילומי מסך בלבד (js/demo.js)
export function demoInstallState(state) {
  forcedStandalone = state === 'standalone';
  installed = state === 'done';
  deferred = state === 'prompt' ? { prompt() {}, userChoice: new Promise(() => {}) } : null;
}
