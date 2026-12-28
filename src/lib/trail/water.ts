// נקודות מים לאורך מסלול. הרשימה (water.json) נבנית ב-scripts/trail-map/water.py מ-OpenStreetMap, ואף אחד לא בדק אותה בשטח.
import { M_LAT, mLon } from "./graph.ts";

/** DRINK: מי שתייה לפי המפה. TAP: ברז שהמפה לא אומרת אם המים שלו לשתייה. SPRING: מעיין, לא מי שתייה. */
export const WATER = { DRINK: 0, TAP: 1, SPRING: 2 } as const;
export type WaterRow = [lon: number, lat: number, kind: number, name?: string];
export interface Stop {
  /** מטרים מתחילת המסלול */
  at: number;
  /** מטרים מהמסלול, בקו אווירי */
  dist: number;
  lon: number;
  lat: number;
  kind: number;
  name?: string;
  /** כמה נקודות כאלה יש כאן, אחת ליד השנייה */
  n: number;
}
/** רחוק מזה לא מציינים */
export const WATER_NEAR = 150;
const APART = 500; // המסלול חוזר לאותו ברז אחרי יותר מזה: מציינים אותו שוב
const SAME = 150; // נקודות באותו סוג שקרובות מזה זו לזו לאורך המסלול הן תחנה אחת

export function waterAlong(line: [number, number, number, number][], rows: WaterRow[]): Stop[] {
  const kx = mLon(line[0][1] * 1e5) * 1e5;
  const ky = M_LAT * 1e5;
  const X = line.map((p) => p[0] * kx);
  const Y = line.map((p) => p[1] * ky);
  const low = (a: number[]) => a.reduce((m, v) => Math.min(m, v)) - WATER_NEAR;
  const high = (a: number[]) => a.reduce((m, v) => Math.max(m, v)) + WATER_NEAR;
  const [x0, x1, y0, y1] = [low(X), high(X), low(Y), high(Y)];
  const hits: Stop[] = [];
  for (const [lon, lat, kind, name] of rows) {
    const x = lon * kx;
    const y = lat * ky;
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    let best: Stop | null = null;
    for (let i = 1; i < line.length; i++) {
      const dx = X[i] - X[i - 1];
      const dy = Y[i] - Y[i - 1];
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.min(1, Math.max(0, ((x - X[i - 1]) * dx + (y - Y[i - 1]) * dy) / l2)) : 0;
      const dist = Math.hypot(X[i - 1] + t * dx - x, Y[i - 1] + t * dy - y);
      if (dist > WATER_NEAR) continue;
      const at = line[i - 1][3] + t * (line[i][3] - line[i - 1][3]);
      if (best && at - best.at > APART) {
        hits.push(best);
        best = null;
      }
      if (!best || dist < best.dist) best = { at, dist, lon, lat, kind, n: 1, ...(name ? { name } : {}) };
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => a.at - b.at);
  const out: Stop[] = [];
  for (const h of hits) {
    const last = out.findLast((o) => o.kind === h.kind);
    if (last && h.at - last.at < SAME && last.name === h.name) {
      const n = last.n + 1;
      if (h.dist < last.dist) Object.assign(last, h);
      last.n = n;
    } else out.push(h);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** הקטע הארוך ביותר בלי מי שתייה לפי המפה. ההתחלה והסוף נחשבים למקום בלי מים. */
export function longestDry(stops: Stop[], length: number): { from: number; to: number } {
  const at = [0, ...stops.filter((s) => s.kind === WATER.DRINK).map((s) => s.at), length];
  let best = { from: 0, to: 0 };
  for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > best.to - best.from) best = { from: at[i - 1], to: at[i] };
  return best;
}
