// שכבת הנתונים: המקום היחיד שנוגע באחסון.
// המסכים קוראים וכותבים רק דרך store, ולכן בשלב 4 אפשר לחבר את Supabase
// (שליחת התור pending, משיכת היסטוריה ב-mergeRemote) בלי לגעת במסכים.
//
// איך זה עובד: בעלייה כל הנתונים נטענים מ-IndexedDB (מסד נתונים קטן בתוך הדפדפן)
// לזיכרון. קריאות הן מיידיות מהזיכרון, וכל כתיבה מעדכנת את הזיכרון ונשמרת ברקע.
// לכל רשומה יש מזהה ייחודי (UUID) שנוצר בטלפון, ודגל synced שאומר אם כבר נשלחה לענן.

const DB_NAME = 'mt-db';
const DB_VERSION = 1;
const KINDS = ['answers', 'tests', 'badges'];

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const kind of KINDS) db.createObjectStore(kind, { keyPath: 'id' });
      db.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const byTime = (x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0);

class Store {
  version = 0;          // עולה בכל שינוי. משמש לזיהוי "הנתונים השתנו"
  memoryOnly = false;
  lastError = null;
  #db = null;
  #data = { answers: [], tests: [], badges: [] };
  #meta = {};
  #listeners = new Set();

  // memory: true = בלי אחסון בכלל (למצב דוגמה ולבדיקות)
  async init({ memory = false } = {}) {
    this.memoryOnly = memory;
    if (memory) return;
    try {
      this.#db = await openDb();
      for (const kind of KINDS) this.#data[kind] = (await this.#getAll(kind)).sort(byTime);
      for (const row of await this.#getAll('meta')) this.#meta[row.k] = row.v;
    } catch (err) {
      // בלי IndexedDB (למשל גלישה פרטית חסומה) ממשיכים בזיכרון בלבד
      this.lastError = err;
      this.memoryOnly = true;
      console.warn('store: no IndexedDB, running in memory', err);
    }
  }

  /* ---------- קריאה ---------- */

  get answers() { return this.#data.answers; }
  get tests() { return this.#data.tests; }
  get badges() { return this.#data.badges; }
  get profile() { return this.#meta.profile || null; }
  getMeta(key) { return this.#meta[key]; }

  /* ---------- כתיבה ---------- */

  newId() { return uuid(); }

  // { a, b, given, correct, ms, mode: 'practice' | 'test', testId?, at? }
  // at: מתי נענתה בפועל (למבחן, שבו התשובות נשמרות רק בסופו). ברירת מחדל: עכשיו
  recordAnswer({ a, b, given, correct, ms, mode, testId = null, at }) {
    return this.#add('answers', { a, b, given, correct: Boolean(correct), ms: Math.round(ms), mode, testId }, undefined, at);
  }

  // { id?, durationMs, total, correct }. את id מפיקים מראש עם newId כדי לשייך אליו תשובות
  recordTest({ id, durationMs, total, correct }) {
    return this.#add('tests', { durationMs: Math.round(durationMs), total, correct }, id);
  }

  // מחזיר את הרשומה החדשה, או null אם התג כבר קיים
  awardBadge(key) {
    if (this.#data.badges.some((badge) => badge.key === key)) return null;
    return this.#add('badges', { key });
  }

  setProfile(profile) { this.setMeta('profile', profile); }

  setMeta(key, value) {
    this.#meta[key] = value;
    this.#write('meta', { k: key, v: value });
    this.#changed();
  }

  /* ---------- סנכרון (לשלב 4) ---------- */

  // כל מה שעוד לא נשלח לענן
  pending() {
    const out = {};
    for (const kind of KINDS) out[kind] = this.#data[kind].filter((row) => !row.synced);
    return out;
  }

  markSynced(kind, ids) {
    const set = new Set(ids);
    for (const row of this.#data[kind]) {
      if (set.has(row.id) && !row.synced) {
        row.synced = true;
        this.#write(kind, row);
      }
    }
  }

  // משיכת היסטוריה מהענן בטלפון חדש: מוסיף רק מה שעוד אין כאן
  mergeRemote({ answers = [], tests = [], badges = [], profile } = {}) {
    const incoming = { answers, tests, badges };
    for (const kind of KINDS) {
      const have = new Set(this.#data[kind].map((row) => (kind === 'badges' ? row.key : row.id)));
      for (const row of incoming[kind]) {
        if (have.has(kind === 'badges' ? row.key : row.id)) continue;
        const copy = { ...row, synced: true };
        this.#data[kind].push(copy);
        this.#write(kind, copy);
      }
      this.#data[kind].sort(byTime);
    }
    if (profile) this.setMeta('profile', profile);
    this.#changed();
  }

  // מוחק את כל הנתונים המקומיים (איפוס התקדמות / ניתוק מכשיר)
  async reset() {
    this.#data = { answers: [], tests: [], badges: [] };
    this.#meta = {};
    if (this.#db) {
      const tx = this.#db.transaction([...KINDS, 'meta'], 'readwrite');
      for (const name of [...KINDS, 'meta']) tx.objectStore(name).clear();
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    }
    this.#changed();
  }

  subscribe(fn) {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /* ---------- פנימי ---------- */

  #add(kind, fields, id = uuid(), at = new Date().toISOString()) {
    const row = { id, ...fields, at, synced: false };
    this.#data[kind].push(row);
    if (at < (this.#data[kind].at(-2)?.at ?? '')) this.#data[kind].sort(byTime);   // שומרים על סדר הזמן
    this.#write(kind, row);
    this.#changed();
    return row;
  }

  #changed() {
    this.version++;
    for (const fn of this.#listeners) fn();
  }

  #getAll(name) {
    return new Promise((resolve, reject) => {
      const req = this.#db.transaction(name).objectStore(name).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  #write(name, value) {
    if (!this.#db) return;
    try {
      const tx = this.#db.transaction(name, 'readwrite');
      tx.objectStore(name).put(value);
      tx.onerror = () => { this.lastError = tx.error; console.warn('store: write failed', tx.error); };
    } catch (err) {
      this.lastError = err;
      console.warn('store: write failed', err);
    }
  }
}

export const store = new Store();
