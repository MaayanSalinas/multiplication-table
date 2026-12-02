// מסך לוח הכפל: טבלת 10x10 צבועה לפי שליטה. לחיצה על משבצת מציגה את התרגיל
// ואת ההמחשה בנקודות (a שורות של b נקודות).

import { getProgress } from '../progress.js';
import { go, replace } from '../nav.js';
import { MAX, MASTERY_RUN, factKey } from '../logic.js';
import { legendHtml, LEVEL_LABELS } from '../ui.js';

export const title = 'לוח הכפל';

export function mount(el, params) {
  const p = getProgress();

  let cells = '<span class="hd corner" aria-hidden="true">×</span>';
  for (let b = 1; b <= MAX; b++) cells += `<span class="hd col" data-col="${b}">${b}</span>`;
  for (let a = 1; a <= MAX; a++) {
    cells += `<span class="hd row" data-row="${a}">${a}</span>`;
    for (let b = 1; b <= MAX; b++) {
      const level = p.stats.get(factKey(a, b)).level;
      cells += `<button type="button" class="cell lv-${level}" data-a="${a}" data-b="${b}" aria-label="${a} כפול ${b} שווה ${a * b}, ${LEVEL_LABELS[level]}">${a * b}</button>`;
    }
  }

  // הטבלה תמיד משמאל לימין, כמו התרגילים עצמם
  el.innerHTML = `
    <div class="mt-grid" dir="ltr">${cells}</div>
    ${legendHtml(p.summary)}
    <section class="card fact-panel" id="fact-panel" aria-live="polite"></section>`;

  const grid = el.querySelector('.mt-grid');
  const panel = el.querySelector('#fact-panel');

  function select(a, b, updateUrl = true) {
    for (const node of grid.querySelectorAll('.sel, .on')) node.classList.remove('sel', 'on');
    grid.querySelector(`.cell[data-a="${a}"][data-b="${b}"]`).classList.add('sel');
    grid.querySelector(`.hd[data-row="${a}"]`).classList.add('on');
    grid.querySelector(`.hd[data-col="${b}"]`).classList.add('on');
    panel.innerHTML = factHtml(p.stats.get(factKey(a, b)));
    if (updateUrl) replace(`table/${a}x${b}`);
  }

  function onClick(e) {
    const cell = e.target.closest('.cell');
    if (cell) return select(Number(cell.dataset.a), Number(cell.dataset.b));
    const link = e.target.closest('[data-go]');
    if (link) go(link.dataset.go);
  }

  el.addEventListener('click', onClick);

  const match = /^(\d+)x(\d+)$/.exec(params[0] || '');
  const a = match ? Number(match[1]) : 0;
  const b = match ? Number(match[2]) : 0;
  if (a >= 1 && a <= MAX && b >= 1 && b <= MAX) select(a, b, false);
  else panel.innerHTML = '<p class="fact-empty">לחיצה על משבצת מציגה את התרגיל ואת ההמחשה שלו בנקודות</p>';

  return () => el.removeEventListener('click', onClick);
}

function noteFor(s) {
  if (s.level === 'mastered') return `${MASTERY_RUN} תשובות נכונות ברצף`;
  if (s.level === 'none') return 'התרגיל הזה עוד לא תורגל';
  if (s.level === 'hard') return 'היו כאן טעויות לאחרונה, כדאי לתרגל';
  const left = MASTERY_RUN - s.run;
  return left === 1 ? 'עוד תשובה נכונה אחת לשליטה' : `עוד ${left} תשובות נכונות ברצף לשליטה`;
}

function factHtml(s) {
  return `
    <div class="fact-main">
      <div class="fact-text">
        <div class="fact-eq" dir="ltr">${s.a} × ${s.b} = <b>${s.a * s.b}</b></div>
        <div class="fact-level"><i class="dot m-${s.level}"></i><span>${LEVEL_LABELS[s.level]}</span></div>
        <p class="fact-note">${noteFor(s)}</p>
      </div>
      <div class="fact-dots">
        ${dotsSvg(s.a, s.b)}
        <span class="fact-caption">${s.a} שורות של ${s.b} נקודות</span>
      </div>
    </div>
    <button class="btn-soft" type="button" data-go="practice/${s.a}">לתרגל את לוח ה־${s.a}</button>`;
}

// ההמחשה: a שורות, b נקודות בכל שורה. רווח קטן אחרי כל 5 כדי שקל יהיה לספור.
const UNIT = 15;   // מרחק בין מרכזי נקודות
const GROUP = 5;   // רווח נוסף אחרי 5
const R = 5.5;

function dotsSvg(a, b) {
  const pos = (i) => i * UNIT + (i >= 5 ? GROUP : 0) + UNIT / 2;
  const size = (n) => n * UNIT + (n > 5 ? GROUP : 0);
  let circles = '';
  for (let row = 0; row < a; row++) {
    for (let col = 0; col < b; col++) circles += `<circle cx="${pos(col)}" cy="${pos(row)}" r="${R}"/>`;
  }
  return `<svg class="dots" width="${size(b)}" height="${size(a)}" viewBox="0 0 ${size(b)} ${size(a)}" role="img" aria-label="${a} שורות של ${b} נקודות">${circles}</svg>`;
}
