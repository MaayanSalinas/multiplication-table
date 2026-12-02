// המסך הראשי: ברכה, התקדמות, שלושת המצבים וכניסה לתגים.

import { store } from '../store.js';
import { getProgress } from '../progress.js';
import { go } from '../nav.js';
import { allFacts, STREAK_MIN_ANSWERS, BADGES } from '../logic.js';
import { esc, icon, ltr, eq, legendHtml, daysText } from '../ui.js';
import { isStandalone } from '../install.js';
import { ADMIN_ROUTE } from '../config.js';

export const title = 'לוח הכפל';

export function mount(el) {
  const p = getProgress();
  const name = store.profile && store.profile.name;
  const { current, todayCount } = p.streak;

  const streakText = current > 2 ? `<b>${current}</b> ימים ברצף`
    : current > 0 ? `<b>${esc(daysText(current))}</b> ברצף`
    : 'עוד אין רצף ימים';
  const todayText = todayCount >= STREAK_MIN_ANSWERS
    ? `היום: ${ltr(String(todayCount), '')} תרגילים, היום נספר ברצף`
    : `היום: ${ltr(`${todayCount} / ${STREAK_MIN_ANSWERS}`, '')} תרגילים`;
  const todayPct = Math.min(100, Math.round((todayCount / STREAK_MIN_ANSWERS) * 100));

  const practiceSub = p.hardest
    ? `בלי שעון · כדאי לחזק: ${ltr(eq(p.hardest.a, p.hardest.b))}`
    : 'בלי שעון, בקצב שלך';
  const testSub = p.bestTest
    ? `20 תרגילים על זמן · שיא: ${ltr(`${p.bestTest.correct} / ${p.bestTest.total}`)}`
    : '20 תרגילים על זמן';

  const dots = allFacts().map((f) => `<i class="m-${p.stats.get(f.key).level}"></i>`).join('');

  el.innerHTML = `
    <section class="greeting">
      ${name ? `<div class="avatar" aria-hidden="true">${esc([...name][0])}</div>` : ''}
      <h1>${name ? `שלום, ${esc(name)}` : 'שלום!'}</h1>
    </section>

    <section class="card progress" aria-label="ההתקדמות שלי">
      <div class="progress-main">
        <div class="progress-stats">
          <div class="stat-mastery">
            <span class="num">${ltr(`${p.summary.percent}%`, '')}</span>
            <span class="lbl">שליטה בלוח</span>
          </div>
          <div class="stat-streak">${icon('flame', 'flame')}<span>${streakText}</span></div>
          <div class="today">
            <div class="bar" role="img" aria-label="התקדמות היום"><i style="width:${todayPct}%"></i></div>
            <span class="today-lbl">${todayText}</span>
          </div>
        </div>
        <div class="mini-grid" dir="ltr" role="img" aria-label="מפת השליטה בלוח הכפל">${dots}</div>
      </div>
      ${legendHtml(p.summary)}
    </section>

    <nav class="modes" aria-label="מצבים">
      ${modeButton('table', 'grid', 'לוח הכפל', 'כל התרגילים במבט אחד')}
      ${modeButton('practice', 'pencil', 'תרגול', practiceSub, 'primary')}
      ${modeButton('test', 'timer', 'מבחן', testSub)}
    </nav>

    <button class="row-link" type="button" data-go="badges">
      ${icon('medal')}
      <span class="row-title">התגים שלי</span>
      <span class="row-meta">${ltr(`${p.earned.size} / ${BADGES.length}`, '')}</span>
      ${icon('chevron', 'chev')}
    </button>

    ${store.getMeta('account')?.isAdmin ? `<button class="row-link" type="button" data-go="${ADMIN_ROUTE}">
      ${icon('grid')}
      <span class="row-title">ניהול</span>
      ${icon('chevron', 'chev')}
    </button>` : ''}

    ${isStandalone() ? '' : `<button class="row-link" type="button" data-go="install">
      ${icon('download')}
      <span class="row-title">התקנה למסך הבית</span>
      ${icon('chevron', 'chev')}
    </button>`}`;

  el.addEventListener('click', onClick);
  return () => el.removeEventListener('click', onClick);
}

function modeButton(route, iconName, titleText, subHtml, cls = '') {
  return `<button class="mode-btn ${cls}" type="button" data-go="${route}">
      <span class="mode-icon">${icon(iconName)}</span>
      <span class="mode-text">
        <span class="mode-title">${titleText}</span>
        <span class="mode-sub">${subHtml}</span>
      </span>
      ${icon('chevron', 'chev')}
    </button>`;
}

function onClick(e) {
  const btn = e.target.closest('[data-go]');
  if (btn) go(btn.dataset.go);
}
