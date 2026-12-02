// החלק המשותף לתרגול ולמבחן: כרטיס התרגיל, תיבת התשובה ומקלדת המספרים שלנו.

import { icon } from './ui.js';
import { sound } from './sound.js';

const MAX_DIGITS = 3;

export function quizHtml() {
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button type="button" class="key" data-key="${d}">${d}</button>`).join('');
  return `
    <section class="card q-card" id="q-card" data-phase="ask">
      <div class="q-eq" dir="ltr"><span id="q-left"></span><span class="q-box" id="q-box"></span></div>
      <div class="q-feedback" id="q-feedback" aria-live="assertive"></div>
      <button type="button" class="btn-primary q-next" id="q-next" hidden>המשך</button>
    </section>
    <div class="keypad" id="keypad" dir="ltr">
      ${digits}
      <button type="button" class="key key-del" data-key="del" aria-label="מחיקה">${icon('backspace')}</button>
      <button type="button" class="key" data-key="0">0</button>
      <button type="button" class="key key-ok" data-key="ok" aria-label="אישור">${icon('check')}</button>
    </div>`;
}

// onSubmit(given): נקרא כשמאשרים תשובה. onNext(): נקרא בלחיצה על "המשך" אחרי טעות.
export function bindQuiz(el, { onSubmit, onNext = () => {} }) {
  const card = el.querySelector('#q-card');
  const left = el.querySelector('#q-left');
  const box = el.querySelector('#q-box');
  const feedback = el.querySelector('#q-feedback');
  const nextBtn = el.querySelector('#q-next');
  const okKey = el.querySelector('.key-ok');
  let typed = '';
  let phase = 'ask';   // ask = מחכים לתשובה, right / wrong = מציגים משוב

  function paint() {
    box.textContent = typed || '?';
    box.classList.toggle('empty', !typed);
    // במצב טעות המקלדת כולה כבויה, ורק "המשך" פעיל
    okKey.disabled = phase === 'wrong' || (phase === 'ask' && !typed);
  }

  function show(fact) {
    typed = '';
    card.dataset.a = fact.a;
    card.dataset.b = fact.b;
    left.textContent = `${fact.a} × ${fact.b} = `;
    setPhase('ask');
  }

  function setPhase(next, feedbackHtml = '', showNext = false) {
    phase = next;
    card.dataset.phase = next;
    feedback.innerHTML = feedbackHtml;
    nextBtn.hidden = !showNext;
    paint();
  }

  function press(key) {
    if (phase !== 'ask') return;
    if (key === 'ok') {
      if (typed) onSubmit(Number(typed));
      return;
    }
    if (key === 'del') typed = typed.slice(0, -1);
    else if (typed.length < MAX_DIGITS && !(typed === '' && key === '0')) typed += key;
    sound.tap();
    paint();
  }

  function onClick(e) {
    const key = e.target.closest('.key');
    if (key && !key.disabled) return press(key.dataset.key);
    if (e.target.closest('#q-next')) onNext();
  }

  // מקלדת רגילה (נוח בבדיקות במחשב)
  function onKeydown(e) {
    if (e.key >= '0' && e.key <= '9') press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (phase === 'wrong') onNext(); else press('ok');
    }
  }

  el.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);

  return {
    show,
    setPhase,
    destroy() {
      el.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeydown);
    },
  };
}
