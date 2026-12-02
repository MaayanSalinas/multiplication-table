// עזרים קטנים לבניית המסכים.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// מנטרל תווים מיוחדים בטקסט שמגיע מבחוץ (למשל שם המשתמש) לפני שהוא נכנס ל-HTML
export const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ESC[ch]);

export const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// תרגילים ומספרים מוצגים תמיד משמאל לימין, גם בתוך משפט בעברית
export const ltr = (text, cls = 'eq') => `<bdi dir="ltr" class="${cls}">${esc(text)}</bdi>`;

export const eq = (a, b) => `${a} × ${b}`;

export const LEVEL_LABELS = { mastered: 'שליטה', learning: 'בדרך', hard: 'קשה', none: 'עוד לא' };

export function legendHtml(summary) {
  return `<ul class="legend">${['mastered', 'learning', 'hard', 'none'].map((level) =>
    `<li><i class="dot m-${level}"></i>${LEVEL_LABELS[level]} <b>${summary[level]}</b></li>`).join('')}</ul>`;
}

// "3 ימים", "יום אחד", "יומיים"
export function daysText(n) {
  if (n === 1) return 'יום אחד';
  if (n === 2) return 'יומיים';
  return `${n} ימים`;
}

// 102 שניות -> "1:42"
export function clockText(ms) {
  const sec = Math.round(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
