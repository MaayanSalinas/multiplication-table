// קובע מצב כהה/בהיר לפני הציור הראשון.
// סדר עדיפות: בחירה שמורה של המשתמש, ואם אין, הגדרת הטלפון.
// (פרמטר ‎?theme=dark|light בכתובת משמש רק לצילומי תצוגה מקדימה.)
(function () {
  var forced = new URLSearchParams(location.search).get('theme');
  var saved = null;
  try { saved = localStorage.getItem('mt.theme'); } catch (e) {}
  var system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  var theme = forced === 'dark' || forced === 'light' ? forced
            : saved === 'dark' || saved === 'light' ? saved
            : system;
  document.documentElement.dataset.theme = theme;
})();
