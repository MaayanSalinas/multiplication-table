// בודק שרשימת הקבצים ב-sw.js תואמת לקבצים שבפועל: node tools/check-sw.mjs
// קובץ שחסר ברשימה לא יהיה זמין בלי אינטרנט, וקובץ שנמחק ישבור את התקנת ה-Service Worker.
// כלי פיתוח בלבד.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const NOT_SHIPPED = new Set(['js/demo.js']);   // נטען רק במצב דוגמה, לא נדרש אופליין
const NOT_SHIPPED_DIRS = ['js/admin/'];         // מסך הניהול: נטען רק אצל המנהל, לא נשמר במטמון

function walk(dir) {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });
}

const onDisk = new Set(['index.html', 'manifest.webmanifest', ...walk('css'), ...walk('js'), ...walk('icons'), ...walk('vendor')]
  .filter((f) => !NOT_SHIPPED.has(f) && !NOT_SHIPPED_DIRS.some((d) => f.startsWith(d))));

const source = readFileSync(join(root, 'sw.js'), 'utf8');
const listed = new Set([...source.slice(source.indexOf('const FILES'), source.indexOf('];')).matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './'));

const missing = [...onDisk].filter((f) => !listed.has(f));
const stale = [...listed].filter((f) => !onDisk.has(f));

if (missing.length) console.log('חסר ב-sw.js:', missing.join(', '));
if (stale.length) console.log('רשום ב-sw.js אבל לא קיים:', stale.join(', '));
if (!missing.length && !stale.length) console.log(`sw.js תקין: ${listed.size} קבצים`);
process.exit(missing.length || stale.length ? 1 : 0);
