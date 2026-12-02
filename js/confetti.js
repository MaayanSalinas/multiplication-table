// קונפטי לרגעים מיוחדים בלבד (תג חדש, מבחן מושלם). מצויר על Canvas, בלי ספריות.
// כל פיסה היא מלבן קטן שעף למעלה, מסתובב ונופל עם כוח משיכה. אחרי כ-3 שניות הכול נמחק.

const DURATION = 2800;
const FADE = 600;

export function confetti(count = 130) {
  // מי שביקש בטלפון "פחות תנועה" לא מקבל קונפטי
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);

  const css = getComputedStyle(document.documentElement);
  const colors = ['--accent', '--m-mastered', '--m-learning', '--m-hard'].map((name) => css.getPropertyValue(name).trim());

  const parts = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;   // בעיקר למעלה, עם פיזור לצדדים
    const speed = 5 + Math.random() * 9;
    return {
      x: w / 2 + (Math.random() - 0.5) * 60,
      y: h * 0.42,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      rot: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.3,
      color: colors[i % colors.length],
    };
  });

  const started = performance.now();
  let last = started;

  function frame(now) {
    const elapsed = now - started;
    const step = Math.min((now - last) / 16.7, 3);   // מנרמל לקצב של 60 תמונות בשנייה
    last = now;
    g.clearRect(0, 0, w, h);
    g.globalAlpha = Math.min(1, Math.max(0, (DURATION - elapsed) / FADE));

    for (const p of parts) {
      p.vy += 0.28 * step;          // כוח משיכה
      p.vx *= 0.99;                 // התנגדות אוויר
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rot += p.spin * step;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)) + 1);
      g.restore();
    }

    if (elapsed < DURATION) requestAnimationFrame(frame);
    else canvas.remove();
  }

  requestAnimationFrame(frame);
}
