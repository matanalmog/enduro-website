// העלאת מסלול: מה שקורה לקובץ בטלפון, לפני שמשהו נשלח. בלי DOM, ולכן נבדק גם ב-scripts/trail-map/upload-test.ts.
// מהקובץ נקראות רק הקואורדינטות. הזמנים, הדופק, הגובה, שם האימון ושם המכשיר לא נקראים בכלל, ולכן גם לא יכולים להישלח.
export type Pt = [lon: number, lat: number];
export type Why = "big" | "type" | "broken" | "area" | "short" | "long" | "hidden";
export class Bad extends Error {
  why: Why;
  constructor(why: Why) {
    super(why);
    this.why = why;
  }
}

export const MAX_BYTES = 40_000_000;
/** ק"מ. הספרייה מתחילה ב-5 ואין בה גבול עליון (תומר, 2.1.2027). כאן יש גבול, כדי שהקו ייכנס לטופס בלי להתעוות */
export const KM = [5, 300] as const;
const MAX_POINTS = 400_000;
const STEP = 10; // מטר. קודם מצופפים את הקו, כדי שקטע ארוך וישר לא ידלג מעל אזור מוסתר
const GAP = 1000; // מטר. קפיצה כזו בין שתי נקודות היא הפסקה בהקלטה, ולא קו שרצו בו
const MIN_PIECE = 150; // מטר. שאריות קצרות בין שני אזורים מוסתרים לא שוות את החשיפה
const PAD = 15; // מטר. מכסה את העיגול ואת הפישוט, כדי שההבטחה "לפחות" תישאר נכונה
/** תווים. הקו מתפשט עד שהוא נכנס */
export const MAX_LINE = 60_000;

const M_LAT = 110_900;
const flat = (lat: number) => {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  return (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * M_LAT);
};
export const lengthOf = (pieces: Pt[][]) => pieces.reduce((s, p) => s + p.reduce((t, q, i) => (i ? t + flat(q[1])(p[i - 1], q) : 0), 0), 0);

/** הקובץ הוא טקסט שלא סומכים עליו: אין מפענח XML, ולכן אין ישויות ואין DTD. אותה קריאה כמו ב-scripts/trail-map/tracks.py. */
export function readGpx(text: string): Pt[][] {
  if (!/<(?:\w+:)?gpx[\s>]/i.test(text.slice(0, 5000))) throw new Bad("type");
  const read = (tag: string) => {
    const out: Pt[][] = [[]];
    let n = 0;
    for (const [, a] of text.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\s([^<>]*)>`, "g"))) {
      if (++n > MAX_POINTS) throw new Bad("big");
      const at = (k: string) => Number(a.match(new RegExp(`(?:^|\\s)${k}\\s*=\\s*["']\\s*(-?\\d{1,3}(?:\\.\\d+)?)\\s*["']`))?.[1] ?? NaN);
      const p: Pt = [at("lon"), at("lat")];
      if (!(Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) throw new Bad("broken");
      if (Math.abs(p[0]) < 0.01 && Math.abs(p[1]) < 0.01) continue; // השעון עוד לא קלט לוויינים
      const now = out[out.length - 1];
      const last = now[now.length - 1];
      if (!last) now.push(p);
      else if (flat(p[1])(last, p) > GAP) out.push([p]);
      else if (last[0] !== p[0] || last[1] !== p[1]) now.push(p);
    }
    return out.filter((x) => x.length > 1);
  };
  const track = read("trkpt");
  const out = track.length ? track : read("rtept");
  // קובץ שנקטע באמצע נראה כמו מסלול קצר. עדיף לומר שהוא פגום.
  if (!out.length || !/<\/(?:\w+:)?gpx\s*>/i.test(text.slice(-2000))) throw new Bad("broken");
  return out;
}

/** מקום שמסתירים: הנקודה עצמה לא יוצאת מהטלפון, ומרכז העיגול זז ממנה באקראי. בלי ההזזה אפשר היה לחשב את הבית מקצות הקו. */
export interface Shift {
  angle: number;
  /** חלק מהמרחק המוסתר */
  by: number;
}
export function newShift(): Shift {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return { angle: (a / 2 ** 32) * 2 * Math.PI, by: 0.2 + 0.4 * Math.sqrt(b / 2 ** 32) };
}
export interface Hide {
  at: Pt;
  /** מטר: לפחות כמה מוסתר סביב הנקודה */
  radius: number;
  shift: Shift;
}

/** כל הקו מחוץ לאזורים המוסתרים, גם כשהוא חוזר אליהם באמצע הדרך. */
export function hide(pieces: Pt[][], hidden: Hide[]): Pt[][] {
  const zones = hidden.filter((h) => h.radius > 0).map((h) => {
    const off = h.radius * h.shift.by;
    const c: Pt = [h.at[0] + (Math.cos(h.shift.angle) * off) / (111_320 * Math.cos((h.at[1] * Math.PI) / 180)), h.at[1] + (Math.sin(h.shift.angle) * off) / M_LAT];
    return { c, r: h.radius + off + PAD, d: flat(c[1]) };
  });
  const out: Pt[][] = [];
  for (const piece of pieces) {
    let now: Pt[] = [];
    const add = (p: Pt) => {
      if (zones.some((z) => z.d(z.c, p) < z.r)) {
        if (now.length) out.push(now);
        now = [];
      } else now.push(p);
    };
    piece.forEach((q, i) => {
      const p = piece[i - 1];
      const n = p ? Math.ceil(flat(q[1])(p, q) / STEP) : 1;
      for (let k = 1; k <= n; k++) add(p && k < n ? [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n] : q);
    });
    if (now.length) out.push(now);
  }
  return out.filter((p) => lengthOf([p]) >= MIN_PIECE);
}

/** דאגלס-פויקר, בלי רקורסיה */
function simplify(p: Pt[], tol: number): Pt[] {
  const kx = 111_320 * Math.cos((p[0][1] * Math.PI) / 180);
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = [p[a][0] * kx, p[a][1] * M_LAT];
    const [dx, dy] = [p[b][0] * kx - ax, p[b][1] * M_LAT - ay];
    const len = dx * dx + dy * dy;
    let [far, at] = [tol, -1];
    for (let i = a + 1; i < b; i++) {
      const [x, y] = [p[i][0] * kx - ax, p[i][1] * M_LAT - ay];
      const t = len ? Math.max(0, Math.min(1, (x * dx + y * dy) / len)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > far) [far, at] = [d, i];
    }
    if (at > 0) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

/** הקו כטקסט: הפרשים ב-1e-5 מעלה (כמטר), פסיק בין מספרים ונקודה-פסיק בין חלקים. */
export function encode(pieces: Pt[][]): string {
  return pieces.map((p) => {
    let q = [0, 0];
    return p.flatMap((x) => {
      const v = x.map((n) => Math.round(n * 1e5));
      const d = v.map((n, i) => n - q[i]);
      q = v;
      return d;
    }).join();
  }).join(";");
}
export function decode(text: string): Pt[][] {
  if (!/^-?\d+(,-?\d+)*(;-?\d+(,-?\d+)*)*$/.test(text)) throw new Bad("broken");
  return text.split(";").map((s) => {
    const n = s.split(",").map(Number);
    if (n.length < 4 || n.length % 2) throw new Bad("broken");
    const q = [0, 0];
    const out: Pt[] = [];
    for (let i = 0; i < n.length; i += 2) out.push([(q[0] += n[i]) / 1e5, (q[1] += n[i + 1]) / 1e5]);
    return out;
  });
}

/** מה שנשלח: רק זה, ובדיוק זה גם מוצג על המפה. */
export function clean(track: Pt[][], hidden: Hide[], bounds: [number, number, number, number]): { line: string; pieces: Pt[][]; length: number } {
  const [w, s, e, n] = bounds;
  if (track.some((p) => p.some(([x, y]) => x < w || x > e || y < s || y > n))) throw new Bad("area");
  const km = lengthOf(track) / 1000;
  if (km < KM[0]) throw new Bad("short");
  if (km > KM[1]) throw new Bad("long");
  const left = hide(track, hidden);
  if (lengthOf(left) / 1000 < km / 2) throw new Bad("hidden");
  for (let tol = 3; ; tol *= 1.5) {
    const line = encode(left.map((p) => simplify(p, tol)));
    if (line.length > MAX_LINE) continue;
    const pieces = decode(line);
    return { line, pieces, length: lengthOf(pieces) };
  }
}
