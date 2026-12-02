// צלילים קצרים שנוצרים בזמן אמת עם Web Audio (מחולל הצלילים המובנה בדפדפן).
// אין קובצי שמע ואין ספריות. כל צליל הוא גל אחד או כמה גלים עם דעיכה מהירה.

import { isMuted } from './prefs.js';

let ctx = null;

function audio() {
  // הדפדפן מרשה להשמיע רק אחרי נגיעה של המשתמש, לכן יוצרים את המחולל רק בצליל הראשון
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone({ freq, start = 0, dur = 0.15, type = 'sine', gain = 0.12, slideTo = 0 }) {
  const c = audio();
  const t = c.currentTime + start;
  const osc = c.createOscillator();
  const vol = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  vol.gain.setValueAtTime(0.0001, t);
  vol.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  vol.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(vol).connect(c.destination);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

function play(notes) {
  if (isMuted()) return;
  try {
    notes.forEach(tone);
  } catch (err) {
    console.warn('sound failed', err);
  }
}

export const sound = {
  // נגיעה במקש: תקתוק רך מאוד
  tap: () => play([{ freq: 520, dur: 0.04, gain: 0.03 }]),
  // תשובה נכונה: שני צלילים עולים
  correct: () => play([{ freq: 659.25, dur: 0.12 }, { freq: 987.77, start: 0.09, dur: 0.24 }]),
  // טעות: צליל נמוך ורך שיורד, לא צורם
  wrong: () => play([{ freq: 220, slideTo: 165, dur: 0.26, type: 'triangle', gain: 0.1 }]),
  // רגע מיוחד (תג, מבחן מושלם): ארפג'ו עולה
  celebrate: () => play([523.25, 659.25, 783.99, 1046.5].map((freq, i) => ({ freq, start: i * 0.09, dur: 0.32, type: 'triangle', gain: 0.11 }))),
  // סוף מבחן רגיל
  finish: () => play([{ freq: 587.33, dur: 0.14 }, { freq: 783.99, start: 0.12, dur: 0.3 }]),
};
