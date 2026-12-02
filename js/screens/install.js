// מסך ההתקנה: הסבר קצר למה ואיך להוסיף את האפליקציה למסך הבית.
// שלושה מצבים: יש כפתור התקנה, אין כפתור (הסבר דרך תפריט הדפדפן), הותקן.

import { goHome } from '../nav.js';
import { canPrompt, promptInstall, justInstalled, isStandalone, onInstallChange, skipInstall } from '../install.js';
import { icon } from '../ui.js';

export const title = 'התקנה';

export function mount(el) {
  function paint() {
    const done = justInstalled() || isStandalone();
    const prompt = !done && canPrompt();

    const body = done
      ? `<h2 class="in-title">האפליקציה הותקנה</h2>
         <p class="in-lead">האייקון של לוח הכפל מחכה במסך הבית. מעכשיו פותחים אותה משם.</p>`
      : `<h2 class="in-title">לוח הכפל במסך הבית</h2>
         <p class="in-lead">התקנה קצרה, בלי חנות אפליקציות ובלי סיסמה.</p>
         <ul class="in-benefits">
           <li>${icon('check')}<span>נפתחת במסך מלא, כמו כל אפליקציה</span></li>
           <li>${icon('check')}<span>עובדת גם בלי אינטרנט</span></li>
           <li>${icon('check')}<span>קלה מאוד: פחות מחצי מגה</span></li>
         </ul>`;

    const manual = !done && !prompt
      ? `<section class="card in-steps">
           <h3 class="in-steps-title">איך מתקינים בדפדפן הזה</h3>
           <ol>
             <li><span class="in-num">1</span><span>פותחים את תפריט הדפדפן: שלוש הנקודות <b class="in-dots" aria-hidden="true">⋮</b> בפינה</span></li>
             <li><span class="in-num">2</span><span>בוחרים <b>"הוספה למסך הבית"</b> או <b>"התקנת האפליקציה"</b></span></li>
             <li><span class="in-num">3</span><span>מאשרים, והאייקון מופיע במסך הבית</span></li>
           </ol>
         </section>`
      : '';

    el.innerHTML = `
      <div class="in-hero">
        <img class="in-icon" src="icons/icon-192.png" alt="" width="96" height="96">
        ${body}
      </div>
      ${manual}
      <div class="spacer"></div>
      <div class="in-actions">
        ${prompt ? '<button type="button" class="btn-primary" id="in-install">להתקין</button>' : ''}
        <button type="button" class="${done ? 'btn-primary' : 'btn-soft'}" id="in-skip">${done ? 'להמשיך' : 'אחר כך'}</button>
      </div>`;
  }

  async function onClick(e) {
    if (e.target.closest('#in-install')) {
      await promptInstall();
      paint();
    } else if (e.target.closest('#in-skip')) {
      skipInstall();
      goHome();
    }
  }

  el.addEventListener('click', onClick);
  const stop = onInstallChange(paint);   // הכפתור יכול להופיע רגע אחרי שהמסך נפתח
  paint();

  return () => {
    stop();
    el.removeEventListener('click', onClick);
  };
}
