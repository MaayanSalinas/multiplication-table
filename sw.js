// Service Worker: סקריפט שהדפדפן מריץ בצד ומאפשר לאפליקציה לעבוד בלי אינטרנט.
//
// איך זה עובד:
// 1. בהתקנה: כל קובצי האפליקציה (הרשימה FILES) נשמרים במטמון בטלפון.
// 2. בכל בקשה לקובץ: עונים מיד מהמטמון, ובמקביל מביאים ברקע גרסה חדשה מהרשת
//    ושומרים אותה. כך האפליקציה נפתחת מיד גם בלי קליטה, ועדכון שעלה לאתר
//    נכנס לתוקף בפתיחה הבאה.
// 3. בקשות לאתרים אחרים (למשל Supabase) לא עוברות דרך המטמון בכלל.
// 4. מסך הניהול (js/admin/) לא נשמר כאן בכוונה: הוא נטען רק אצל המנהל, ורק עם אינטרנט.
//
// קובץ חדש באפליקציה? להוסיף אותו ל-FILES. הבדיקה: node tools/check-sw.mjs

const CACHE = 'mt-v3';

const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/tokens.css',
  'css/app.css',
  'css/table.css',
  'css/practice.css',
  'css/test.css',
  'css/badges.css',
  'css/install.css',
  'css/login.css',
  'js/theme-boot.js',
  'js/main.js',
  'js/store.js',
  'js/logic.js',
  'js/progress.js',
  'js/nav.js',
  'js/prefs.js',
  'js/ui.js',
  'js/quiz.js',
  'js/sound.js',
  'js/confetti.js',
  'js/celebrate.js',
  'js/install.js',
  'js/config.js',
  'js/supabase.js',
  'js/sync.js',
  'js/screens/home.js',
  'js/screens/table.js',
  'js/screens/practice.js',
  'js/screens/test.js',
  'js/screens/badges.js',
  'js/screens/install.js',
  'js/screens/login.js',
  'vendor/supabase-2.120.0.umd.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-192.png',
  'icons/maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' = להביא מהרשת ולא מהמטמון הרגיל של הדפדפן
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('mt-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // מסך הניהול: תמיד מהרשת, אף פעם לא מהמטמון (וגם לא נשמר בו)
  if (url.pathname.includes('/js/admin/')) return;
  event.respondWith(respond(event));
});

async function respond(event) {
  const cache = await caches.open(CACHE);
  // כל פתיחה של האפליקציה (עם כל כתובת) מקבלת את אותו index.html
  const target = event.request.mode === 'navigate' ? 'index.html' : event.request;
  const cached = await cache.match(target, { ignoreSearch: true });

  const refresh = fetch(target, { cache: 'no-cache' })
    .then((response) => {
      if (response.ok) cache.put(target, response.clone());
      return response;
    })
    .catch(() => null);   // אין רשת: נשארים עם מה שבמטמון

  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  return (await refresh) || new Response('אין חיבור לאינטרנט', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
