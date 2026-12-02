// גרפים קטנים ב-SVG, בלי ספריות. הצבעים באים מהמשתנים של העיצוב, כך שהם עובדים בבהיר ובכהה.

import { esc } from '../ui.js';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const shortDay = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });

// עמודות: כמה תרגילים בכל אחד מ-14 הימים האחרונים (כולל ימים בלי תרגול)
export function dailyBars(daily, days = 14) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const cols = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.now() - i * 86_400_000);
    const key = dayFmt.format(date);
    const d = byDay.get(key);
    cols.push({ key, label: shortDay.format(date), answers: d ? d.answers : 0, correct: d ? d.correct : 0 });
  }
  const max = Math.max(10, ...cols.map((c) => c.answers));
  const W = 320, H = 120, gap = 4, bw = (W - gap * (days - 1)) / days;
  const bars = cols.map((c, i) => {
    const x = i * (bw + gap);
    const h = c.answers ? Math.max(3, (c.answers / max) * (H - 18)) : 0;
    const hc = c.answers ? (c.correct / c.answers) * h : 0;
    return `<g><title>${esc(c.label)}: ${c.answers} תרגילים, ${c.correct} נכונים</title>
      <rect x="${x.toFixed(1)}" y="${H - 16 - h}" width="${bw.toFixed(1)}" height="${h}" rx="3" class="bar-all"/>
      <rect x="${x.toFixed(1)}" y="${H - 16 - hc}" width="${bw.toFixed(1)}" height="${hc}" rx="3" class="bar-ok"/>
      ${i % 2 === (days - 1) % 2 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 3}" class="ax">${esc(c.label)}</text>` : ''}
    </g>`;
  }).join('');
  // קו ה"יעד" של הרצף: 10 תרגילים ביום
  const goalY = H - 16 - (10 / max) * (H - 18);
  const total = cols.reduce((s, c) => s + c.answers, 0);
  return {
    total,
    activeDays: cols.filter((c) => c.answers >= 10).length,
    svg: `<svg class="chart" viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="תרגילים ביום, 14 ימים אחרונים">
      <line x1="0" x2="${W}" y1="${goalY}" y2="${goalY}" class="goal"/>${bars}</svg>`,
  };
}

// ציוני מבחנים לאורך זמן: נקודה לכל מבחן, מחוברות בקו
export function testLine(tests, last = 12) {
  const list = tests.slice(-last);
  if (!list.length) return '';
  const W = 320, H = 110, pad = 14;
  const x = (i) => (list.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (list.length - 1));
  const y = (t) => H - 20 - (t.correct / t.total) * (H - 34);
  const pts = list.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ');
  const dots = list.map((t, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(t).toFixed(1)}" r="4.5" class="${t.correct === t.total ? 'dot-perfect' : 'dot-test'}"><title>${t.correct} / ${t.total}</title></circle>`).join('');
  const lastT = list.at(-1);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="ציוני מבחנים">
      <line x1="0" x2="${W}" y1="${y({ correct: 20, total: 20 })}" y2="${y({ correct: 20, total: 20 })}" class="goal"/>
      <polyline points="${pts}" class="line"/>${dots}
      <text x="${x(list.length - 1).toFixed(1)}" y="${(y(lastT) - 9).toFixed(1)}" class="ax strong">${lastT.correct}</text>
    </svg>`;
}
