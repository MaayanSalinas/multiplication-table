// תרגול חופשי. שני מצבים באותו מסך:
//   ‎#/practice[/7]        בחירת לוחות (אפשר להגיע עם לוח אחד מסומן מראש)
//   ‎#/practice/go/6-7-8   התרגול עצמו: תרגיל, מקלדת מספרים, משוב מיידי

import { store } from '../store.js';
import { getProgress, awardNewBadges } from '../progress.js';
import { go } from '../nav.js';
import { MAX, STREAK_MIN_ANSWERS, poolForTables, pickFact, tableFacts } from '../logic.js';
import { icon, ltr } from '../ui.js';
import { sound } from '../sound.js';
import { celebrateBadges } from '../celebrate.js';
import { quizHtml, bindQuiz } from '../quiz.js';

export const title = 'תרגול';

const ALL_TABLES = Array.from({ length: MAX }, (_, i) => i + 1);
const NEXT_AFTER_CORRECT_MS = 850;
const PRAISE = ['נכון!', 'יפה!', 'בדיוק!', 'מצוין!'];

const validTables = (list) => [...new Set(list.map(Number).filter((t) => Number.isInteger(t) && t >= 1 && t <= MAX))].sort((x, y) => x - y);

export function mount(el, params) {
  if (params[0] === 'go') {
    const tables = validTables((params[1] || '').split('-'));
    return mountSession(el, tables.length ? tables : ALL_TABLES);
  }
  return mountSetup(el, params[0]);
}

/* ---------- בחירת לוחות ---------- */

function mountSetup(el, preselect) {
  const p = getProgress();
  const fromLink = validTables([preselect]);
  const saved = validTables(store.getMeta('practiceTables') || []);
  const selected = new Set(fromLink.length ? fromLink : saved.length ? saved : ALL_TABLES);

  const chips = ALL_TABLES.map((t) => {
    const mastered = tableFacts(t).filter((f) => p.stats.get(f.key).level === 'mastered').length;
    return `<button type="button" class="tbl-chip" data-t="${t}" aria-pressed="false" aria-label="לוח ${t}, שליטה ב-${mastered} מתוך 10">
        <span class="tbl-num">${t}</span>
        <span class="tbl-bar"><i style="width:${mastered * 10}%"></i></span>
      </button>`;
  }).join('');

  el.innerHTML = `
    <h2 class="section-title">אילו לוחות לתרגל?</h2>
    <div class="tbl-grid" dir="ltr">${chips}</div>
    <div class="tbl-actions">
      <button type="button" class="btn-soft" id="tbl-all">כל הלוחות</button>
      <button type="button" class="btn-soft" id="tbl-none">ניקוי</button>
    </div>
    <p class="hint">הפס הירוק בכל לוח מראה כמה ממנו כבר בשליטה. אין שעון, ותרגילים קשים יופיעו יותר.</p>
    <div class="spacer"></div>
    <button type="button" class="btn-primary" id="tbl-start">להתחיל</button>`;

  const startBtn = el.querySelector('#tbl-start');

  function paint() {
    for (const chip of el.querySelectorAll('.tbl-chip')) chip.setAttribute('aria-pressed', String(selected.has(Number(chip.dataset.t))));
    startBtn.disabled = selected.size === 0;
    startBtn.textContent = selected.size === 0 ? 'צריך לבחור לפחות לוח אחד' : 'להתחיל';
  }

  function onClick(e) {
    const chip = e.target.closest('.tbl-chip');
    if (chip) {
      const t = Number(chip.dataset.t);
      if (selected.has(t)) selected.delete(t); else selected.add(t);
      sound.tap();
      return paint();
    }
    if (e.target.closest('#tbl-all')) { ALL_TABLES.forEach((t) => selected.add(t)); return paint(); }
    if (e.target.closest('#tbl-none')) { selected.clear(); return paint(); }
    if (e.target.closest('#tbl-start') && selected.size) {
      const tables = validTables([...selected]);
      store.setMeta('practiceTables', tables);
      go(`practice/go/${tables.join('-')}`);
    }
  }

  el.addEventListener('click', onClick);
  paint();
  return () => el.removeEventListener('click', onClick);
}

/* ---------- התרגול ---------- */

function mountSession(el, tables) {
  const pool = poolForTables(tables);
  const avoidCount = Math.min(3, pool.length - 1);   // כמה תרגילים אחרונים לא יחזרו מיד
  const recent = [];
  let fact = null;
  let shownAt = 0;
  let right = 0;
  let wrong = 0;
  let timer = 0;

  el.innerHTML = `
    <div class="pr-stats">
      <span class="pr-count ok" aria-label="תשובות נכונות">${icon('check')}<b id="pr-right">0</b></span>
      <span class="pr-count bad" aria-label="טעויות">${icon('close')}<b id="pr-wrong">0</b></span>
      <div class="today">
        <div class="bar" role="img" aria-label="התקדמות היום"><i id="pr-today-bar"></i></div>
        <span class="today-lbl" id="pr-today"></span>
      </div>
    </div>
    ${quizHtml()}`;

  const $ = (id) => el.querySelector(`#${id}`);
  const quiz = bindQuiz(el, { onSubmit: submit, onNext: nextQuestion });

  function paintStats() {
    const { todayCount } = getProgress().streak;
    $('pr-right').textContent = right;
    $('pr-wrong').textContent = wrong;
    $('pr-today-bar').style.width = `${Math.min(100, (todayCount / STREAK_MIN_ANSWERS) * 100)}%`;
    $('pr-today').innerHTML = todayCount >= STREAK_MIN_ANSWERS
      ? `היום: ${ltr(String(todayCount), '')}, היום נספר ברצף`
      : `היום: ${ltr(`${todayCount} / ${STREAK_MIN_ANSWERS}`, '')}`;
  }

  function nextQuestion() {
    clearTimeout(timer);
    fact = pickFact(pool, getProgress().stats, recent);
    recent.push(fact.key);
    while (recent.length > avoidCount) recent.shift();
    quiz.show(fact);
    shownAt = performance.now();
  }

  function submit(given) {
    const answer = fact.a * fact.b;
    const correct = given === answer;
    const wasMastered = getProgress().stats.get(fact.key).level === 'mastered';

    store.recordAnswer({ a: fact.a, b: fact.b, given, correct, ms: performance.now() - shownAt, mode: 'practice' });
    const nowMastered = getProgress().stats.get(fact.key).level === 'mastered';
    const newBadges = awardNewBadges();

    if (correct) {
      right++;
      quiz.setPhase('right', nowMastered && !wasMastered ? 'התרגיל הזה עכשיו בשליטה!' : PRAISE[Math.floor(Math.random() * PRAISE.length)]);
      sound.correct();
      timer = setTimeout(nextQuestion, NEXT_AFTER_CORRECT_MS);
    } else {
      wrong++;
      quiz.setPhase('wrong', `<span class="q-fix-label">התשובה הנכונה</span>${ltr(`${fact.a} × ${fact.b} = ${answer}`, 'eq q-fix')}`, true);
      sound.wrong();
    }
    paintStats();
    celebrateBadges(newBadges);
  }

  paintStats();
  nextQuestion();

  return () => {
    clearTimeout(timer);
    quiz.destroy();
  };
}
