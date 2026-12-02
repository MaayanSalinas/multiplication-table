// מסך הניהול. נטען רק כשנכנסים לכתובת הסודית, ולא נשמר במטמון האופליין של בני המשפחה.
// ההסתרה היא רק השכבה הראשונה: כל הנתונים כאן מגיעים מהשרת, והשרת נותן אותם רק למנהל (RLS).
//
// כתובות (אחרי #/<ADMIN_ROUTE>):
//   (ריק)        סקירה: כרטיס לכל בן משפחה
//   p/<id>       פרופיל אחד: מפת שליטה, היסטוריה, תרגילים קשים וניהול
//   p/<id>/code  כמו p/<id>, עם קוד כניסה חדש שהופק עכשיו
//   new          בן משפחה חדש
//   new/me       פרופיל השחקן של המנהל

import * as api from './api.js?v=3';            // ?v= = ADMIN_VERSION שב-js/config.js
import { dailyBars, testLine } from './charts.js?v=3';
import { buildStats, summarize, MAX, factKey } from '../logic.js';
import { esc, ltr, eq, legendHtml, LEVEL_LABELS, daysText } from '../ui.js';
import { go, redirect, replace } from '../nav.js';
import { ADMIN_ROUTE } from '../config.js';

const A = (path = '') => `${ADMIN_ROUTE}${path ? `/${path}` : ''}`;

const AVATARS = ['🦊', '🐢', '🌟', '🦉', '🐼', '🦁', '🐬', '🚀', '⚽', '🎨', '🌈', '🍀'];
const COLORS = ['coral', 'teal', 'amber', 'indigo', 'pink', 'green'];

const when = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const clock = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });

function ago(iso) {
  if (!iso) return 'עוד לא תרגל';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return 'עכשיו';
  if (mins < 60) return `לפני ${mins} דקות`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const day = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  if (day === today) return `היום ב־${clock.format(new Date(iso))}`;
  const days = Math.round((new Date(today) - new Date(day)) / 86_400_000);
  if (days === 1) return 'אתמול';
  return `לפני ${daysText(days)}`;
}

const avatar = (p, size = '') => `<span class="mg-av av-${esc(p.color || 'indigo')} ${size}" aria-hidden="true">${esc(p.avatar || [...(p.display_name || '?')][0])}</span>`;

let stylesLoaded = false;
function loadStyles() {
  if (stylesLoaded) return;
  stylesLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL(`./admin.css${new URL(import.meta.url).search}`, import.meta.url).href;
  document.head.appendChild(link);
}

// כל תצוגה מצוירת לתוך מיכל חדש, כדי שהמאזינים ללחיצות ייעלמו יחד איתה
// (האלמנט #view משותף לכל המסכים באפליקציה)
function fresh(host) {
  const root = document.createElement('div');
  root.className = 'mg-root';
  host.replaceChildren(root);
  return root;
}

let freshCode = null;   // קוד שהופק עכשיו. מוצג פעם אחת ולא נשמר בשום מקום

/* ---------- שורת מצב זמנית לאבחון (DIAG): תוסר אחרי שהבעיה תימצא ---------- */
let diagMounts = 0;
function diag(text) {
  let line = document.getElementById('mg-diag');
  if (!line) {
    line = document.createElement('div');
    line.id = 'mg-diag';
    line.style.cssText = 'position:fixed;inset-inline:0;bottom:0;z-index:99;padding:6px 10px;font:12px/1.4 system-ui,sans-serif;background:#222;color:#fff;direction:rtl;text-align:center';
    document.body.appendChild(line);
  }
  const time = new Date().toLocaleTimeString('he-IL');
  line.textContent = `אבחון ${time} · כניסות למסך: ${diagMounts} · ${text}`;
  console.log('[admin-diag]', text);
}

export default {
  title: 'ניהול',
  mount(el, params = []) {
    diagMounts++;
    diag('1 המסך נטען');
    loadStyles();
    let alive = true;
    const guard = (fn) => async (...args) => {
      if (!alive) { diag('הכניסה הזאת הוחלפה בכניסה חדשה לפני הציור'); return; }
      await fn(...args);
      diag(`3 צויר: ${fn.name} · תווים במסך: ${el.textContent.trim().length}`);
    };
    el.innerHTML = '<p class="mg-loading">טוען…</p>';
    const slow = setTimeout(() => diag('תקוע יותר מ-10 שניות בהמתנה לתשובה מהשרת'), 10_000);

    (async () => {
      let me;
      try {
        me = await api.whoAmI();
        clearTimeout(slow);
        diag(`2 תשובה מהשרת: מנהל=${me && me.is_admin ? 'כן' : 'לא'}, מחובר=${me && me.linked ? 'כן' : 'לא'}`);
      } catch (err) {
        clearTimeout(slow);
        diag(`2 שגיאה: ${err && (err.message || err.code || String(err))}`);
        console.warn(err);
        if (alive) el.innerHTML = `<p class="mg-loading">${navigator.onLine ? 'משהו השתבש. אפשר לנסות שוב.' : 'מסך הניהול צריך אינטרנט.'}</p>`;
        return;
      }
      if (!alive) { diag('הכניסה הזאת הוחלפה בכניסה חדשה לפני הציור'); return; }
      if (!me.is_admin) return guard(loginView)(el);
      const [view, id, extra] = params;
      if (view === 'p' && id) return guard(detailView)(el, id, extra === 'code');
      if (view === 'new') return guard(newView)(el, id === 'me');
      return guard(overviewView)(el);
    })().catch((err) => {
      diag(`שגיאה בציור: ${err && (err.message || String(err))}`);
      console.warn('admin', err);
      if (alive) el.innerHTML = '<p class="mg-loading">משהו השתבש. אפשר לנסות שוב.</p>';
    });

    return () => { alive = false; clearTimeout(slow); };
  },
};

/* ---------- כניסת מנהל ---------- */

function loginView(host) {
  const el = fresh(host);
  el.innerHTML = `
    <section class="card mg-login">
      <h2 class="mg-h">כניסת מנהל</h2>
      <p class="mg-sub">נשלח קישור כניסה למייל. לחיצה עליו מחזירה לכאן, מחובר.</p>
      <form id="mg-login-form" novalidate>
        <label class="mg-label" for="mg-email">מייל</label>
        <input class="mg-input" id="mg-email" type="email" dir="ltr" autocomplete="email" inputmode="email" placeholder="name@example.com">
        <p class="mg-msg" id="mg-login-msg" hidden></p>
        <button class="btn-primary" type="submit" id="mg-send">שליחת קישור</button>
      </form>
      <p class="mg-note">אפשר לבקש עד 2 קישורים בשעה. הקישור מגיע מ־Supabase, באנגלית.</p>
    </section>`;

  const form = el.querySelector('#mg-login-form');
  const input = el.querySelector('#mg-email');
  const msg = el.querySelector('#mg-login-msg');
  const show = (kind, text) => { msg.hidden = false; msg.className = `mg-msg ad-${kind}`; msg.textContent = text; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return show('error', 'צריך מייל מלא, למשל name@example.com');
    const btn = el.querySelector('#mg-send');
    btn.textContent = 'שולחים…';
    try {
      await api.sendMagicLink(email);
      show('ok', 'נשלח. פותחים את המייל בטלפון הזה ולוחצים על הקישור.');
    } catch (err) {
      console.warn(err);
      // לא מגלים אם המייל קיים או לא. מסבירים רק מגבלת קצב, שהיא הסיבה הנפוצה
      show('error', /rate|limit|security purposes/i.test(err.message || '') ? 'יותר מדי בקשות. אפשר לבקש שוב בעוד כמה דקות.' : 'השליחה לא הצליחה. כדאי לבדוק את המייל ולנסות שוב.');
    }
    btn.textContent = 'שליחת קישור';
  });
}

/* ---------- סקירה ---------- */

async function overviewView(host) {
  const rows = await api.overview();
  const el = fresh(host);
  const family = rows.filter((r) => !r.is_admin_profile);
  const mine = rows.find((r) => r.is_admin_profile);
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const today = family.filter((r) => r.last_answered_at && new Date(r.last_answered_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }) === todayKey).length;

  const card = (r) => {
    const pending = !r.device_count;
    return `<button type="button" class="card mg-person" data-go="${A(`p/${r.profile_id}`)}">
      ${avatar(r, 'lg')}
      <span class="mg-person-main">
        <span class="mg-person-top"><b class="mg-name">${esc(r.display_name)}</b>
          ${pending ? `<span class="chip chip-wait">${r.active_code_expires_at ? 'קוד נשלח, עוד לא נכנס' : 'לא מחובר'}</span>` : ''}
          ${r.progress_reset_at ? '<span class="chip">אופס</span>' : ''}</span>
        <span class="mg-meter"><i style="width:${r.mastery_percent}%"></i></span>
        <span class="mg-person-stats">
          <span>${ltr(`${r.mastery_percent}%`, 'num')} שליטה</span>
          <span>${r.current_streak ? `🔥 ${ltr(String(r.current_streak), 'num')} ימים` : 'אין רצף'}</span>
          <span>${ltr(String(r.week_answers || 0), 'num')} השבוע</span>
        </span>
        <span class="mg-last">${esc(ago(r.last_answered_at))}</span>
      </span>
    </button>`;
  };

  el.innerHTML = `
    <p class="mg-summary">${family.length ? `${family.length} בני משפחה · ${today} תרגלו היום` : 'עוד אין בני משפחה'}</p>
    <div class="mg-list">${family.map(card).join('')}</div>
    <button type="button" class="btn-soft" data-go="${A('new')}">+ בן משפחה חדש</button>

    <h3 class="mg-section">הפרופיל שלי</h3>
    ${mine ? card(mine) : `<button type="button" class="btn-soft" data-go="${A('new/me')}">יצירת פרופיל שחקן בשבילי</button>`}

    <button type="button" class="mg-signout" id="mg-signout">יציאה מחשבון המנהל</button>`;

  el.addEventListener('click', async (e) => {
    const link = e.target.closest('[data-go]');
    if (link) return go(link.dataset.go);
    if (e.target.closest('#mg-signout') && confirm('לצאת מחשבון המנהל בטלפון הזה?')) {
      await api.signOut();
      location.replace(location.pathname);
    }
  });
}

/* ---------- פרופיל אחד ---------- */

async function detailView(host, id, showCode) {
  const d = await api.profileDetail(id);
  if (showCode && !freshCode && api.isDemo) freshCode = { ...(await api.createCode(id)), profileId: id };
  const el = fresh(host);
  if (!d.profile) {
    el.innerHTML = '<p class="mg-loading">הפרופיל לא נמצא.</p>';
    return;
  }
  const p = d.profile;
  const stats = buildStats(d.answers);
  const summary = summarize(stats);
  const bars = dailyBars(d.daily);

  // מפת שליטה: אותם צבעים ואותו חישוב כמו אצל בן המשפחה
  let cells = '<span class="hd corner" aria-hidden="true">×</span>';
  for (let b = 1; b <= MAX; b++) cells += `<span class="hd">${b}</span>`;
  for (let a = 1; a <= MAX; a++) {
    cells += `<span class="hd">${a}</span>`;
    for (let b = 1; b <= MAX; b++) {
      const s = stats.get(factKey(a, b));
      cells += `<span class="cell lv-${s.level}" title="${a} × ${b}: ${LEVEL_LABELS[s.level]}, ${s.total} ניסיונות">${a * b}</span>`;
    }
  }

  // 10 הקשים: מבין מה שעוד לא בשליטה, הכי הרבה טעויות ב-5 התשובות האחרונות, ובשוויון הכי הרבה טעויות בכלל
  const hardest = [...stats.values()]
    .filter((s) => s.wrong > 0 && s.level !== 'mastered')   // מה שכבר בשליטה לא "קשה" יותר
    .map((s) => ({ ...s, recentWrong: s.recent.filter((ok) => !ok).length }))
    .sort((x, y) => y.recentWrong - x.recentWrong || y.wrong - x.wrong || x.a - y.a || x.b - y.b)
    .slice(0, 10);

  const code = showCode && freshCode && freshCode.profileId === id ? freshCode : null;
  const name = esc(p.display_name);

  el.innerHTML = `
    ${code ? codeCard(code, p) : ''}

    <section class="card mg-head">
      ${avatar(p, 'xl')}
      <div class="mg-head-main">
        <h2 class="mg-h">${name}</h2>
        <p class="mg-sub">${esc(ago(p.last_answered_at))}${p.progress_reset_at ? ` · אופס ב־${esc(when.format(new Date(p.progress_reset_at)))}` : ''}</p>
      </div>
    </section>

    <div class="mg-kpis">
      <div class="mg-kpi"><b>${ltr(`${summary.percent}%`, 'num')}</b><span>שליטה</span></div>
      <div class="mg-kpi"><b>${ltr(String(p.current_streak), 'num')}</b><span>ימים ברצף</span></div>
      <div class="mg-kpi"><b>${ltr(String(p.total_answers), 'num')}</b><span>תרגילים</span></div>
      <div class="mg-kpi"><b>${ltr(String(p.test_count), 'num')}</b><span>מבחנים</span></div>
    </div>

    <section class="card mg-block">
      <h3 class="mg-block-title">מפת שליטה</h3>
      <div class="mt-grid mg-grid" dir="ltr">${cells}</div>
      ${legendHtml(summary)}
    </section>

    <section class="card mg-block">
      <h3 class="mg-block-title">14 הימים האחרונים</h3>
      <p class="mg-sub">${ltr(String(bars.total), 'num')} תרגילים · ${bars.activeDays} ימים שנספרו ברצף · הקו המקווקו = 10 ביום</p>
      ${bars.svg}
      <p class="mg-legend"><i class="sw sw-ok"></i>נכונות <i class="sw sw-all"></i>טעויות</p>
    </section>

    <section class="card mg-block">
      <h3 class="mg-block-title">ציוני מבחנים</h3>
      ${d.tests.length ? testLine(d.tests) : '<p class="mg-sub">עוד לא היו מבחנים.</p>'}
    </section>

    <section class="card mg-block">
      <h3 class="mg-block-title">התרגילים הקשים</h3>
      ${hardest.length ? `<ol class="mg-hard">${hardest.map((s) => `<li>
          <span class="dot m-${s.level}"></span>${ltr(`${eq(s.a, s.b)} = ${s.a * s.b}`)}
          <span class="mg-hard-meta">${s.recentWrong} טעויות מ־${s.recent.length} אחרונות · ${s.wrong} מ־${s.total} בסך הכול</span>
        </li>`).join('')}</ol>` : '<p class="mg-sub">אין טעויות. 👏</p>'}
    </section>

    <section class="card mg-block mg-manage">
      <h3 class="mg-block-title">ניהול</h3>
      <button type="button" class="btn-primary" data-act="code">${d.devices.length ? 'קוד כניסה לטלפון נוסף' : 'קוד כניסה חדש'}</button>
      ${p.active_code_expires_at && !code ? `<p class="mg-sub">יש קוד פעיל עד ${esc(when.format(new Date(p.active_code_expires_at)))}. קוד חדש יבטל אותו.</p>` : ''}

      <h4 class="mg-mini">טלפונים מחוברים</h4>
      ${d.devices.length ? `<ul class="mg-devices">${d.devices.map((dv, i) => `<li>
          <span>טלפון ${i + 1} · נראה ${esc(ago(dv.last_seen_at))}</span>
          <button type="button" class="mg-link danger" data-act="revoke" data-user="${esc(dv.user_id)}">ניתוק</button>
        </li>`).join('')}</ul>` : '<p class="mg-sub">אין טלפון מחובר.</p>'}

      <h4 class="mg-mini">פרטים</h4>
      <div class="mg-row-btns">
        <button type="button" class="btn-soft" data-act="edit">עריכת שם ואימוג'י</button>
      </div>

      <h4 class="mg-mini">התקדמות</h4>
      <div class="mg-row-btns">
        ${p.progress_reset_at
          ? '<button type="button" class="btn-soft" data-act="undo">ביטול האיפוס</button>'
          : '<button type="button" class="btn-soft" data-act="reset">איפוס התקדמות</button>'}
      </div>
      <p class="mg-sub">איפוס לא מוחק כלום: הוא מתחיל ספירה חדשה מעכשיו, ואפשר לבטל אותו.</p>

      <button type="button" class="mg-link danger mg-delete" data-act="delete">מחיקת ${name} לצמיתות</button>
    </section>`;

  el.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    try {
      if (act === 'code') {
        if (p.active_code_expires_at && !confirm('יש כבר קוד פעיל. קוד חדש יבטל אותו. להמשיך?')) return;
        const res = await api.createCode(id);
        freshCode = { ...res, profileId: id };
        replace(A(`p/${id}/code`));
        return detailView(host, id, true);
      }
      if (act === 'copy') {
        await navigator.clipboard.writeText(btn.dataset.text);
        btn.textContent = 'הועתק ✓';
        return;
      }
      if (act === 'revoke' && confirm(`לנתק את הטלפון הזה מ־${p.display_name}? הוא יחזור למסך הקוד. ההתקדמות נשמרת בענן.`)) {
        await api.revokeDevice(btn.dataset.user);
      } else if (act === 'reset' && confirm(`לאפס את ההתקדמות של ${p.display_name}? שום דבר לא נמחק, ואפשר לבטל.`)) {
        await api.resetProgress(id);
      } else if (act === 'undo') {
        await api.undoReset(id);
      } else if (act === 'edit') {
        return go(A(`new/edit-${id}`));
      } else if (act === 'delete') {
        const typed = prompt(`מחיקה לצמיתות: הפרופיל, כל התשובות, המבחנים והתגים של ${p.display_name} יימחקו, ואי אפשר לשחזר. כדי לאשר, הקלידו את השם:`);
        if (typed === null) return;
        if (typed.trim() !== p.display_name) return alert('השם לא תואם. לא נמחק כלום.');
        await api.deleteProfile(id);
        return redirect(A());
      } else {
        return;
      }
      freshCode = null;
      replace(A(`p/${id}`));
      detailView(host, id, false);
    } catch (err) {
      console.warn(err);
      alert('הפעולה לא הצליחה. כדאי לבדוק את החיבור ולנסות שוב.');
    }
  });
}

function codeCard(code, p) {
  const url = `${location.origin}${location.pathname}`;
  const message = `הקוד שלך ללוח הכפל: ${code.code_display}\nנכנסים כאן: ${url}`;
  return `<section class="card mg-code" aria-live="polite">
      <p class="mg-code-for">קוד כניסה בשביל ${esc(p.display_name)}</p>
      <div class="mg-code-value" dir="ltr">${esc(code.code_display)}</div>
      <p class="mg-sub">עובד פעם אחת, עד ${esc(when.format(new Date(code.expires_at)))}. הקוד מוצג רק עכשיו ולא נשמר בשום מקום.</p>
      <div class="mg-code-btns">
        <a class="btn-primary" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">שליחה בוואטסאפ</a>
        <button type="button" class="btn-soft" data-act="copy" data-text="${esc(message)}">העתקה</button>
      </div>
    </section>`;
}

/* ---------- בן משפחה חדש / עריכה ---------- */

async function newView(host, forMe) {
  const editId = (location.hash.match(/new\/edit-([^/]+)/) || [])[1];
  let current = null;
  if (editId) {
    const rows = await api.overview();
    current = rows.find((r) => r.profile_id === editId);
  }
  const el = fresh(host);
  let avatarSel = current?.avatar || AVATARS[0];
  let colorSel = current?.color || COLORS[0];

  el.innerHTML = `
    <section class="card mg-block">
      <h2 class="mg-h">${editId ? 'עריכת פרטים' : forMe ? 'הפרופיל שלי' : 'בן משפחה חדש'}</h2>
      <form id="mg-new" novalidate>
        <label class="mg-label" for="mg-name">שם</label>
        <input class="mg-input" id="mg-name" maxlength="30" value="${esc(current?.display_name || '')}" placeholder="נועה">
        <span class="mg-label">אימוג'י</span>
        <div class="mg-pick" id="mg-avatars">${AVATARS.map((a) => `<button type="button" class="mg-pick-btn${a === avatarSel ? ' on' : ''}" data-avatar="${a}">${a}</button>`).join('')}</div>
        <span class="mg-label">צבע</span>
        <div class="mg-pick" id="mg-colors">${COLORS.map((c) => `<button type="button" class="mg-pick-btn mg-color av-${c}${c === colorSel ? ' on' : ''}" data-color="${c}" aria-label="${c}"></button>`).join('')}</div>
        <p class="mg-msg mg-error" id="mg-new-msg" hidden></p>
        <button class="btn-primary" type="submit">${editId ? 'שמירה' : forMe ? 'יצירה' : 'יצירה והפקת קוד'}</button>
      </form>
    </section>`;

  el.querySelector('#mg-avatars').addEventListener('click', (e) => {
    const b = e.target.closest('[data-avatar]');
    if (!b) return;
    avatarSel = b.dataset.avatar;
    for (const x of el.querySelectorAll('[data-avatar]')) x.classList.toggle('on', x === b);
  });
  el.querySelector('#mg-colors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    colorSel = b.dataset.color;
    for (const x of el.querySelectorAll('[data-color]')) x.classList.toggle('on', x === b);
  });

  el.querySelector('#mg-new').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el.querySelector('#mg-name').value.trim();
    const msg = el.querySelector('#mg-new-msg');
    if (!name) { msg.hidden = false; msg.textContent = 'צריך שם.'; return; }
    try {
      if (editId) {
        await api.updateProfile(editId, { display_name: name, avatar: avatarSel, color: colorSel });
        return redirect(A(`p/${editId}`));
      }
      const id = await api.createProfile({ name, avatar: avatarSel, color: colorSel, forMe });
      if (forMe) {
        // הפרופיל שלי מחובר ישר לטלפון הזה. טוענים מחדש כדי שהאפליקציה תכיר אותו
        location.replace(location.pathname);
        return;
      }
      const res = await api.createCode(id);
      freshCode = { ...res, profileId: id };
      redirect(A(`p/${id}/code`));
    } catch (err) {
      console.warn(err);
      msg.hidden = false;
      msg.textContent = 'השמירה לא הצליחה. כדאי לנסות שוב.';
    }
  });
}

