// העדפות המכשיר: כהה/בהיר והשתקה. נשמרות ב-localStorage (אחסון קטן ומיידי של הדפדפן)
// כי הן שייכות לטלפון ולא לפרופיל, וצריך לקרוא אותן עוד לפני שהאפליקציה עולה.

const root = document.documentElement;
const THEME_COLORS = { light: '#F6F4EF', dark: '#111317' };

function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
function write(key, value) { try { localStorage.setItem(key, value); } catch { /* אחסון חסום: ההעדפה תחזיק רק עד סגירת הדף */ } }

export const getTheme = () => root.dataset.theme;

function applyTheme(theme) {
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = THEME_COLORS[theme];
}

let muted = read('mt.muted') === '1';
export const isMuted = () => muted;

export function initPrefs({ themeBtn, soundBtn }) {
  const paint = () => {
    // מציגים את האייקון של המצב שאליו עוברים בלחיצה
    themeBtn.querySelector('use').setAttribute('href', getTheme() === 'dark' ? '#i-sun' : '#i-moon');
    soundBtn.querySelector('use').setAttribute('href', muted ? '#i-mute' : '#i-sound');
    soundBtn.setAttribute('aria-pressed', String(muted));
    soundBtn.setAttribute('aria-label', muted ? 'הפעלת צלילים' : 'השתקת צלילים');
  };

  themeBtn.addEventListener('click', () => {
    const next = getTheme() === 'dark' ? 'light' : 'dark';
    write('mt.theme', next);
    applyTheme(next);
    paint();
  });

  soundBtn.addEventListener('click', () => {
    muted = !muted;
    write('mt.muted', muted ? '1' : '0');
    paint();
  });

  // כל עוד המשתמש לא בחר בעצמו, עוקבים אחרי הגדרת הטלפון
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (read('mt.theme')) return;
    applyTheme(e.matches ? 'dark' : 'light');
    paint();
  });

  applyTheme(getTheme());
  paint();
}
