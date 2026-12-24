// כמה קרוב המסלול עובר לשטח אימונים שמסומן במפה. הקווים נבנים ב-scripts/trail-map/training.py.
// המחולל כבר לא נכנס לשטחים האלה, אבל גבול של שטח אש בשטח לא תמיד זהה למפה.
import { M_LAT, mLon } from "./graph.ts";

/** טבעות [lon, lat, lon, lat, ...] */
export type Rings = number[][];
export interface Near {
  /** מטרים בין המסלול לשטח */
  dist: number;
  /** מרחק מתחילת המסלול, במטרים */
  at: number;
}
/** רחוק מזה לא מציינים */
export const NEAR_TRAINING = 500;

/** מרחק מנקודה p לקטע a-b, ומקום הנקודה הקרובה עליו (0 עד 1). */
function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): [number, number] {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return [Math.hypot(px - ax - t * dx, py - ay - t * dy), t];
}

/** המקום הכי קרוב לשטח אימונים, או null אם אין שטח כזה ב-NEAR_TRAINING מטר מהמסלול. */
export function nearTraining(line: [number, number, number, number][], rings: Rings): Near | null {
  // מטרים למעלה
  const kx = mLon(line[0][1] * 1e5) * 1e5;
  const ky = M_LAT * 1e5;
  const pts = line.map(([lon, lat, , at]) => [lon * kx, lat * ky, at] as const);
  const box = (xs: number[], ys: number[], pad = 0) => [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  const all = box(pts.map((p) => p[0]), pts.map((p) => p[1]), NEAR_TRAINING);
  let best: Near | null = null;
  const seen = (dist: number, at: number) => {
    // הפרש של עד מטר לא נחשב, וכך בהלוך וחזור מוצג המקום בהלוך
    if (dist <= NEAR_TRAINING && (!best || dist < best.dist - 1)) best = { dist, at };
  };
  for (const r of rings) {
    for (let i = 0; i + 3 < r.length; i += 2) {
      const [cx, cy, dx, dy] = [r[i] * kx, r[i + 1] * ky, r[i + 2] * kx, r[i + 3] * ky];
      if (Math.max(cx, dx) < all[0] || Math.max(cy, dy) < all[1] || Math.min(cx, dx) > all[2] || Math.min(cy, dy) > all[3]) continue;
      // שני קטעים שלא נחתכים: המרחק ביניהם הוא תמיד מקצה של אחד מהם
      for (let k = 1; k < pts.length; k++) {
        const [a, b] = [pts[k - 1], pts[k]];
        for (const [x, y] of [[cx, cy], [dx, dy]]) {
          const [d, t] = toSegment(x, y, a[0], a[1], b[0], b[1]);
          seen(d, a[2] + t * (b[2] - a[2]));
        }
        seen(toSegment(b[0], b[1], cx, cy, dx, dy)[0], b[2]);
        if (k === 1) seen(toSegment(a[0], a[1], cx, cy, dx, dy)[0], a[2]);
      }
    }
  }
  return best;
}
