// מבחן על זמן. שלושה מצבים באותו מסך:
//   ‎#/test             פתיחה: הסבר קצר, השיא, כפתור "להתחיל"
//   ‎#/test/go          המבחן: 20 תרגילים מכל הלוח, שעון, בלי עצירות
//   ‎#/test/done/<id>   תוצאות: ציון, זמן, שיא קודם וטעויות

import { store } from '../store.js';
import { getProgress, awardNewBadges } from '../progress.js';
import { go, redirect, replace, goHome } from '../nav.js';
import { TEST_SIZE, makeTest, bestTest } from '../logic.js';
import { icon, ltr, clockText } from '../ui.js';
import { sound } from '../sound.js';
import { confetti } from '../confetti.js';
import { celebrateBadges } from '../celebrate.js';
import { quizHtml, bindQuiz } from '../quiz.js';

export const title = 'מבחן';

// מבחן שהסתיים הרגע: כדי לחגוג פעם אחת בלבד, ולא בכל פתיחה מחדש של התוצאות
let justFinished = null;

export function mount(el, params) {
  if (params[0] === 'go') return mountRun(el);
  if (params[0] === 'done') return mountResults(el, params[1]);
  return mountIntro(el);
}

const scoreText = (t) => `${t.correct} / ${t.total}`;

/* ---------- פתיחה ---------- */

function mountIntro(el) {
  const best = getProgress().bestTest;
  const count = store.tests.length;

  el.innerHTML = `
    <section class="card ts-intro">
      <span class="ts-intro-icon">${icon('timer')}</span>
      <ul class="ts-rules">
        <li><b>${TEST_SIZE} תרגילים</b> מכל לוח הכפל</li>
        <li>השעון מתחיל ברגע שלוחצים "להתחיל"</li>
        <li>אין עצירות באמצע. הטעויות מוצגות בסוף</li>
      </ul>
    </section>
    <section class="card ts-best">
      ${best
        ? `<span class="ts-best-lbl">השיא שלך</span>
           <span class="ts-best-val">${ltr(scoreText(best))}<span class="ts-best-time">${icon('timer')}${ltr(clockText(best.durationMs), '')}</span></span>
           <span class="ts-best-sub">${count === 1 ? 'מבחן אחד עד עכשיו' : `${count} מבחנים עד עכשיו`}</span>`
        : `<span class="ts-best-lbl">עוד אין שיא</span>
           <span class="ts-best-sub">המבחן הראשון יקבע אותו</span>`}
    </section>
    <div class="spacer"></div>
    <button type="button" class="btn-primary" id="ts-start">להתחיל</button>`;

  const onClick = (e) => { if (e.target.closest('#ts-start')) go('test/go'); };
  el.addEventListener('click', onClick);
  return () => el.removeEventListener('click', onClick);
}

/* ---------- המבחן ---------- */

function mountRun(el) {
  const facts = makeTest();
  const testId = store.newId();
  const given = [];          // התשובות נשמרות רק בסוף, יחד עם רשומת המבחן
  let index = 0;
  let finished = false;
  let shownAt = 0;

  el.innerHTML = `
    <div class="ts-head">
      <span class="ts-clock">${icon('timer')}<bdi dir="ltr" id="ts-clock">0:00</bdi></span>
      <span class="ts-count"><bdi dir="ltr" id="ts-count"></bdi></span>
    </div>
    <div class="ts-segments" dir="ltr" role="img" aria-label="התקדמות במבחן">${facts.map(() => '<i></i>').join('')}</div>
    ${quizHtml()}`;

  const clock = el.querySelector('#ts-clock');
  const counter = el.querySelector('#ts-count');
  const segments = [...el.querySelectorAll('.ts-segments i')];
  const quiz = bindQuiz(el, { onSubmit: submit });

  const startedAt = performance.now();
  const ticker = setInterval(() => { clock.textContent = clockText(performance.now() - startedAt); }, 250);

  function showQuestion() {
    counter.textContent = `${index + 1} / ${TEST_SIZE}`;
    segments[index].classList.add('now');
    quiz.show(facts[index]);
    shownAt = performance.now();
  }

  function submit(value) {
    const fact = facts[index];
    const correct = value === fact.a * fact.b;
    given.push({ a: fact.a, b: fact.b, given: value, correct, ms: performance.now() - shownAt, at: new Date().toISOString() });

    // המשוב במבחן הוא רק צבע בפס ההתקדמות וצליל קצר, בלי עצירה
    segments[index].classList.remove('now');
    segments[index].classList.add(correct ? 'ok' : 'bad');
    if (correct) sound.correct(); else sound.wrong();

    index++;
    if (index < TEST_SIZE) showQuestion();
    else finish();
  }

  function finish() {
    finished = true;
    const durationMs = performance.now() - startedAt;
    store.recordTest({ id: testId, durationMs, total: TEST_SIZE, correct: given.filter((g) => g.correct).length });
    for (const g of given) store.recordAnswer({ ...g, mode: 'test', testId });
    justFinished = { id: testId, badges: awardNewBadges() };
    redirect(`test/done/${testId}`);
  }

  showQuestion();

  return () => {
    clearInterval(ticker);
    quiz.destroy();
    // יציאה באמצע: אין מבחן, אבל התשובות שכבר ניתנו נשמרות ונספרות בהתקדמות
    if (!finished && given.length) {
      for (const g of given) store.recordAnswer({ ...g, mode: 'test' });
      awardNewBadges();
    }
  };
}

/* ---------- תוצאות ---------- */

function headline(test) {
  const ratio = test.correct / test.total;
  if (ratio === 1) return 'מושלם!';
  if (ratio >= 0.9) return 'כמעט מושלם!';
  if (ratio >= 0.7) return 'יפה מאוד!';
  if (ratio >= 0.5) return 'התקדמות טובה';
  return 'ממשיכים לתרגל';
}

function mountResults(el, id) {
  const test = store.tests.find((t) => t.id === id) || store.tests.at(-1);
  if (!test) {
    replace('test');
    return mountIntro(el);
  }

  const mistakes = store.answers.filter((ans) => ans.testId === test.id && !ans.correct);
  const prevBest = bestTest(store.tests.filter((t) => t.at < test.at));
  const isRecord = prevBest && (test.correct > prevBest.correct || (test.correct === prevBest.correct && test.durationMs < prevBest.durationMs));
  const mistakeTables = [...new Set(mistakes.map((m) => m.a))].sort((x, y) => x - y);

  el.innerHTML = `
    <section class="card ts-score">
      ${isRecord ? '<span class="ts-record">שיא חדש!</span>' : ''}
      <span class="ts-headline">${headline(test)}</span>
      <span class="ts-big">${ltr(scoreText(test), '')}</span>
      <div class="ts-facts">
        <div><span class="ts-fact-lbl">זמן</span><span class="ts-fact-val">${ltr(clockText(test.durationMs), '')}</span></div>
        <div><span class="ts-fact-lbl">${isRecord ? 'השיא הקודם' : 'השיא'}</span><span class="ts-fact-val">${prevBest
          ? `${ltr(scoreText(prevBest), '')}<small>${ltr(clockText(prevBest.durationMs), '')}</small>`
          : '<small>מבחן ראשון</small>'}</span></div>
      </div>
    </section>

    <section class="card ts-mistakes">
      <h2 class="section-title">${mistakes.length ? `טעויות (${mistakes.length})` : 'בלי אף טעות'}</h2>
      ${mistakes.length
        ? `<ul>${mistakes.map((m) => `<li>${ltr(`${m.a} × ${m.b} = ${m.a * m.b}`)}<span class="ts-given">ענית ${ltr(String(m.given), '')}</span></li>`).join('')}</ul>`
        : '<p class="hint">כל 20 התשובות נכונות.</p>'}
    </section>

    <div class="spacer"></div>
    <div class="ts-actions">
      <button type="button" class="btn-primary" id="ts-again">מבחן נוסף</button>
      ${mistakes.length ? '<button type="button" class="btn-soft" id="ts-fix">לתרגל את הטעויות</button>' : ''}
      <button type="button" class="btn-soft" id="ts-home">למסך הראשי</button>
    </div>`;

  function onClick(e) {
    if (e.target.closest('#ts-again')) redirect('test/go');
    else if (e.target.closest('#ts-fix')) go(`practice/go/${mistakeTables.join('-')}`);
    else if (e.target.closest('#ts-home')) goHome();
  }

  el.addEventListener('click', onClick);

  // חגיגה רק מיד אחרי המבחן: קונפטי למבחן מושלם או לתג חדש, אחרת צליל סיום קצר
  if (justFinished && justFinished.id === test.id) {
    if (justFinished.badges.length) celebrateBadges(justFinished.badges);
    else if (test.correct === test.total) { confetti(); sound.celebrate(); }
    else sound.finish();
  }
  justFinished = null;

  return () => el.removeEventListener('click', onClick);
}
