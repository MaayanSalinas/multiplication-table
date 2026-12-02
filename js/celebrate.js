// חגיגה על תג חדש: הודעה קטנה בתחתית המסך, קונפטי וצליל.

import { BADGES } from './logic.js';
import { confetti } from './confetti.js';
import { sound } from './sound.js';
import { esc, icon } from './ui.js';

const SHOW_MS = 4500;
let hideTimer = 0;

export function celebrateBadges(keys) {
  if (!keys.length) return;
  const titles = keys.map((key) => BADGES.find((badge) => badge.key === key)).filter(Boolean).map((badge) => badge.title);

  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
    toast.addEventListener('click', () => toast.classList.remove('show'));
  }

  toast.innerHTML = `<span class="toast-icon">${icon('medal')}</span>
    <span class="toast-text">
      <span class="toast-title">${titles.length > 1 ? 'תגים חדשים!' : 'תג חדש!'}</span>
      <span class="toast-sub">${esc(titles.join(' · '))}</span>
    </span>`;

  // קריאת הגובה מכריחה את הדפדפן לחשב את המצב ההתחלתי, כדי שהכניסה תהיה מונפשת
  // גם כשההודעה נוצרה הרגע
  void toast.offsetHeight;
  toast.classList.add('show');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => toast.classList.remove('show'), SHOW_MS);

  confetti();
  sound.celebrate();
}
