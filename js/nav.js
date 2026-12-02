// ניווט בין מסכים לפי החלק שאחרי ה-# בכתובת (למשל ‎#/table/7x8).
// כך כפתור "חזרה" של אנדרואיד עובד, והאתר נשאר קובץ אחד שמתאים ל-GitHub Pages.
// בכל צעד נשמר "עומק": כמה צעדים אנחנו מהמסך שממנו נכנסנו לאפליקציה.

let render = () => {};

const depth = () => (history.state && history.state.depth) || 0;

export function onNavigate(fn) {
  render = fn;
  addEventListener('popstate', fn);
}

export function currentRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { name: parts[0] || '', params: parts.slice(1) };
}

// מעבר למסך חדש (נוסף להיסטוריה, כך ש"חזרה" מחזירה לכאן)
export function go(path) {
  history.pushState({ depth: depth() + 1 }, '', `#/${path}`);
  render();
}

// חזרה: אם הגענו מתוך האפליקציה חוזרים צעד אחד, אחרת הולכים למסך הראשי
export function back() {
  if (depth() > 0) history.back();
  else redirect('');
}

// חזרה למסך הראשי בבת אחת, בלי להשאיר מסכי ביניים בהיסטוריה
export function goHome() {
  if (depth() > 0) history.go(-depth());
  else redirect('');
}

// מחליף את המסך הנוכחי באחר, בלי להוסיף צעד להיסטוריה
export function redirect(path) {
  history.replaceState(history.state, '', `#/${path}`);
  render();
}

// מעדכן רק את הכתובת, בלי לצייר מחדש
export function replace(path) {
  history.replaceState(history.state, '', `#/${path}`);
}
