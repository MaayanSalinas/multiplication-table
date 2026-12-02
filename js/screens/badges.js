// מסך התגים: כל התגים לפי קבוצות. תג שהושג מודגש עם תאריך, ותג שעוד לא מציג כמה חסר.

import { store } from '../store.js';
import { getProgress } from '../progress.js';
import { BADGES, BADGE_GROUPS, badgeProgress } from '../logic.js';
import { icon, ltr } from '../ui.js';

export const title = 'התגים שלי';

// מה מצויר בתוך העיגול של כל תג: אייקון או טקסט קצר
function medal(badge) {
  if (badge.key === 'first') return icon('pencil');
  if (badge.key === 'tableAll') return icon('grid');
  if (badge.key === 'testPerfect') return icon('check');
  if (badge.key === 'testFast') return icon('timer');
  if (badge.group === 'count') return badge.need >= 1000 ? '1K' : String(badge.need);
  if (badge.group === 'streak') return String(badge.need);
  return `×${badge.table}`;
}

const dateFmt = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });

export function mount(el) {
  const p = getProgress();
  const earnedAt = new Map(store.badges.map((badge) => [badge.key, badge.at]));

  const row = (badge) => {
    const at = earnedAt.get(badge.key);
    const { have, need } = badgeProgress(badge, p);
    const showProgress = !at && need > 1;
    return `<li class="bd-row ${at ? 'earned' : ''}">
        <span class="bd-medal" dir="ltr" aria-hidden="true">${medal(badge)}</span>
        <span class="bd-text">
          <span class="bd-title">${badge.title}</span>
          <span class="bd-desc">${badge.desc}</span>
          ${showProgress ? `<span class="bd-bar"><i style="width:${Math.round((have / need) * 100)}%"></i></span>` : ''}
        </span>
        <span class="bd-status">${at
          ? `${icon('check')}<span>${ltr(dateFmt.format(new Date(at)), '')}</span>`
          : showProgress ? ltr(`${have} / ${need}`, '') : ''}</span>
      </li>`;
  };

  const groups = BADGE_GROUPS.map((group) => {
    const list = BADGES.filter((badge) => badge.group === group.key);
    const got = list.filter((badge) => earnedAt.has(badge.key)).length;
    return `<section class="bd-group">
        <h2 class="bd-group-title"><span>${group.title}</span><span class="bd-group-count">${ltr(`${got} / ${list.length}`, '')}</span></h2>
        <ul class="card bd-list">${list.map(row).join('')}</ul>
      </section>`;
  }).join('');

  const total = BADGES.length;
  const got = BADGES.filter((badge) => earnedAt.has(badge.key)).length;

  el.innerHTML = `
    <section class="card bd-summary">
      <span class="bd-summary-icon">${icon('medal')}</span>
      <div class="bd-summary-text">
        <span class="bd-summary-num">${ltr(`${got} / ${total}`, '')}</span>
        <span class="bd-summary-lbl">${got === 0 ? 'התג הראשון מחכה לתרגיל הראשון' : 'תגים הושגו'}</span>
        <div class="bar"><i style="width:${Math.round((got / total) * 100)}%"></i></div>
      </div>
    </section>
    ${groups}`;
}
