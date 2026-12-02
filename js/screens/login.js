// מסך הכניסה עם הקוד החד־פעמי: מופיע בפתיחה הראשונה, כשהטלפון עוד לא מחובר לאף בן משפחה.
// הקוד הוא 6 ספרות (מוצג כ־123-456). בטלפון נפתחת מקלדת מספרים.
// כאן רק מסדרים את התצוגה ומונעים שליחה של קוד באורך לא נכון. השרת בודק את השאר.

import { esc, ltr } from '../ui.js';

export const title = 'כניסה';

// מצבי תשובה של redeem_code, ושני מצבים מקומיים (offline, error)
const CLOCK = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });

function minutesUntil(iso) {
  return Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 60000));
}

export function messageFor(result) {
  switch (result.reason) {
    case 'invalid':
      if (result.attempts_left > 0) {
        const left = result.attempts_left === 1 ? 'עוד ניסיון אחד' : `עוד ${result.attempts_left} ניסיונות`;
        return { kind: 'error', text: `הקוד לא נכון. כדאי לבדוק אותו שוב בהודעה. נשארו ${left}.` };
      }
      return lockedMessage(result.retry_at);
    case 'locked':
      return lockedMessage(result.retry_at);
    case 'busy':
      return { kind: 'error', text: `יש עכשיו יותר מדי ניסיונות כניסה. אפשר לנסות שוב בעוד ${minutesUntil(result.retry_at)} דקות.` };
    case 'invalid_format':
      return { kind: 'error', text: `הקוד הוא 6 ספרות, למשל ${ltr('482-739', 'code-ex')}` };
    case 'offline':
      return { kind: 'info', text: 'בשביל הכניסה הראשונה צריך אינטרנט. אחרי זה האפליקציה עובדת גם בלי.' };
    default:
      return { kind: 'error', text: 'משהו השתבש. אפשר לנסות שוב בעוד רגע.' };
  }
}

function lockedMessage(retryAt) {
  const at = retryAt ? ` (ב־${ltr(CLOCK.format(new Date(retryAt)), '')})` : '';
  const mins = retryAt ? minutesUntil(retryAt) : 15;
  return { kind: 'error', text: `היו יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${mins} דקות${at}.` };
}

// "482739" -> "482-739"
export const CODE_DIGITS = 6;
export function formatCode(raw) {
  const clean = String(raw).replace(/[^0-9]/g, '').slice(0, CODE_DIGITS);
  return clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

const codeLength = (text) => text.replace(/-/g, '').length;

// במצב דוגמה (‎?demo) המסך מוצג עם מצב שגיאה לפי הכתובת, למשל ‎#/login/invalid. בלי שרת.
const DEMO_STATES = {
  invalid: { code: '482-731', result: { reason: 'invalid', attempts_left: 3 } },
  locked: { code: '482-731', result: { reason: 'locked', retry_at: new Date(Date.now() + 12 * 60000).toISOString() } },
  offline: { code: '482-739', result: { reason: 'offline' } },
  format: { code: '482-7', result: { reason: 'invalid_format' } },
};

export function mount(el, params = []) {
  const demo = DEMO_STATES[params[0]];
  return mountWith(el, {
    redeem: async () => ({ ok: false, reason: 'offline' }),
    onDone: () => {},
    initial: demo ? demo.result : null,
    initialCode: demo ? demo.code : '',
  });
}

// redeem: פונקציה async שמקבלת קוד ומחזירה את התשובה של השרת ({ ok, profile } או { ok:false, reason, ... })
// onDone: נקרא אחרי כניסה מוצלחת, עם הפרופיל
export function mountWith(el, { redeem, onDone, initial = null, initialCode = '' }) {
  el.innerHTML = `
    <div class="lg-hero">
      <img class="lg-icon" src="icons/icon-192.png" alt="" width="88" height="88">
      <h2 class="lg-title">ברוכים הבאים ללוח הכפל</h2>
      <p class="lg-lead">כדי להתחיל, מקלידים את קוד הכניסה שקיבלת בהודעה.</p>
    </div>

    <form class="card lg-form" id="lg-form" novalidate>
      <label class="lg-label" for="lg-code">קוד כניסה</label>
      <input class="lg-input" id="lg-code" name="code" dir="ltr" inputmode="numeric" pattern="[0-9-]*"
             autocomplete="one-time-code" autocorrect="off" spellcheck="false"
             maxlength="7" placeholder="123-456" aria-describedby="lg-msg">
      <p class="lg-msg" id="lg-msg" role="status" aria-live="polite" hidden></p>
      <button type="submit" class="btn-primary" id="lg-submit">כניסה</button>
    </form>

    <p class="lg-note">הקוד עובד פעם אחת. אחרי הכניסה הטלפון זוכר אותך, ואין צורך להקליד אותו שוב.</p>`;

  const form = el.querySelector('#lg-form');
  const input = el.querySelector('#lg-code');
  const msg = el.querySelector('#lg-msg');
  const submit = el.querySelector('#lg-submit');
  let busy = false;

  function show(message) {
    if (!message) {
      msg.hidden = true;
      input.classList.remove('is-error');
      return;
    }
    msg.hidden = false;
    msg.className = `lg-msg lg-${message.kind}`;
    msg.innerHTML = message.text;
    input.classList.toggle('is-error', message.kind === 'error');
  }

  function setBusy(on) {
    busy = on;
    submit.textContent = on ? 'בודקים…' : 'כניסה';
    submit.setAttribute('aria-busy', String(on));
  }

  input.addEventListener('input', () => {
    const pos = input.value.length === input.selectionEnd;
    input.value = formatCode(input.value);
    if (pos) input.setSelectionRange(input.value.length, input.value.length);
    show(null);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const code = input.value;
    if (codeLength(code) !== CODE_DIGITS) {
      show(messageFor({ reason: 'invalid_format' }));
      input.focus();
      return;
    }
    if (!navigator.onLine) {
      show(messageFor({ reason: 'offline' }));
      return;
    }
    setBusy(true);
    let result;
    try {
      result = await redeem(code);
    } catch (err) {
      console.warn('redeem failed', err);
      result = { ok: false, reason: navigator.onLine ? 'error' : 'offline' };
    }
    setBusy(false);
    if (result && result.ok) {
      show({ kind: 'success', text: `שלום, ${esc(result.profile && result.profile.display_name || '')}!` });
      onDone(result.profile);
    } else {
      show(messageFor(result || {}));
    }
  });

  if (initialCode) input.value = formatCode(initialCode);
  if (initial) show(messageFor(initial));
  return () => {};
}
