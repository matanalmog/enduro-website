// הצמדת קו נתון (שביל מהמפה, ובהמשך קובץ של רץ) לרשת של המחולל.
// מה שנמצא ברשת כבר עבר את כללי הבטיחות של build.py. מה שלא נמצא הוא רווח, והמסלול נחתך שם.
import { Graph, M_LAT, mLon } from "../../src/lib/trail/graph.ts";
import type { Step } from "../../src/lib/trail/metrics.ts";

/** מטרים: כמה הקטע ברשת יכול לסטות מהקו. הקווים ברשת מעוגלים עד 2.5 מטר. */
const TOL = 9;
const CELL = 40;

export interface Piece {
  steps: Step[];
  /** מיקום על הקו המקורי, במטרים */
  from: number;
  to: number;
}
export interface Match {
  length: number;
  pieces: Piece[];
  gaps: [from: number, to: number][];
}

/** pts: קואורדינטות ביחידות של 1e-5 מעלה (לא בהכרח שלמות). */
export function match(g: Graph, pts: [number, number][], loop: boolean): Match {
  const kx = mLon(pts[0][1]);
  const X = pts.map((p) => p[0] * kx);
  const Y = pts.map((p) => p[1] * M_LAT);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]));
  const length = S[S.length - 1];

  const grid = new Map<string, number[]>();
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil((S[i] - S[i - 1]) / CELL));
    for (let k = 0; k <= n; k++) {
      const key = `${Math.floor((X[i - 1] + ((X[i] - X[i - 1]) * k) / n) / CELL)},${Math.floor((Y[i - 1] + ((Y[i] - Y[i - 1]) * k) / n) / CELL)}`;
      const c = grid.get(key);
      if (!c) grid.set(key, [i]);
      else if (c[c.length - 1] !== i) c.push(i);
    }
  }
  /** המקומות על הקו שהנקודה צמודה אליהם. קו שעובר פעמיים באותו מקום מחזיר שניים. */
  const near = (x: number, y: number): number[] => {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    const hits: [number, number][] = [];
    const seen = new Set<number>();
    for (let u = -1; u <= 1; u++) {
      for (let v = -1; v <= 1; v++) {
        for (const i of grid.get(`${cx + u},${cy + v}`) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const dx = X[i] - X[i - 1];
          const dy = Y[i] - Y[i - 1];
          const l2 = dx * dx + dy * dy;
          const t = l2 ? Math.min(1, Math.max(0, ((x - X[i - 1]) * dx + (y - Y[i - 1]) * dy) / l2)) : 0;
          const d = Math.hypot(X[i - 1] + t * dx - x, Y[i - 1] + t * dy - y);
          if (d <= TOL) hits.push([S[i - 1] + t * (S[i] - S[i - 1]), d]);
        }
      }
    }
    hits.sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    for (const h of hits) {
      const last = out[out.length - 1];
      if (last && h[0] - last[0] < 25) {
        if (h[1] < last[1]) out[out.length - 1] = h;
      } else out.push(h);
    }
    return out.map((h) => h[0]);
  };

  // תחילת המסלול וסופו הם לא תמיד צומת ברשת
  for (const p of loop ? [pts[0]] : [pts[0], pts[pts.length - 1]]) g.snap(p[0], p[1], 0, 15);

  // כל קטע ברשת שרץ על הקו, בכל כיוון ובכל פעם שהקו עובר בו
  const at = new Map<number, { e: number; rev: boolean; a: number; b: number }[]>();
  const ends = new Map<number, number[]>();
  const atNode = (n: number) => {
    let v = ends.get(n);
    if (!v) ends.set(n, (v = near(g.x[n] * kx, g.y[n] * M_LAT)));
    return v;
  };
  const minX = Math.min(...X) - 50;
  const maxX = Math.max(...X) + 50;
  const minY = Math.min(...Y) - 50;
  const maxY = Math.max(...Y) + 50;
  for (let e = 0; e < g.ea.length; e++) {
    if (g.isDead(e)) continue;
    const [na, nb] = [g.ea[e], g.eb[e]];
    const ax = g.x[na] * kx;
    const ay = g.y[na] * M_LAT;
    if (ax < minX || ax > maxX || ay < minY || ay > maxY) continue;
    const A = atNode(na);
    if (!A.length) continue;
    const B = atNode(nb);
    if (!B.length) continue;
    const p = g.points(e);
    const mids: number[][] = [];
    let ok = true;
    const step = Math.max(1, Math.floor(p.xs.length / 12));
    for (let k = 1; k < p.xs.length && ok; k += step) {
      // גם באמצע קו ישר וארוך
      for (const f of [0.5, 1]) {
        const m = near((p.xs[k - 1] + (p.xs[k] - p.xs[k - 1]) * f) * kx, (p.ys[k - 1] + (p.ys[k] - p.ys[k - 1]) * f) * M_LAT);
        if (!m.length) ok = false;
        mids.push(m);
      }
    }
    if (!ok) continue;
    const slack = 15 + 0.05 * g.len[e];
    for (const a of A) {
      for (const b of B) {
        if (Math.abs(Math.abs(b - a) - g.len[e]) > slack || a === b) continue;
        const [lo, hi] = [Math.min(a, b) - TOL, Math.max(a, b) + TOL];
        if (!mids.every((m) => m.some((s) => s >= lo && s <= hi))) continue;
        const rev = b < a;
        const n = rev ? nb : na;
        const l = at.get(n) ?? [];
        l.push({ e, rev, a: Math.min(a, b), b: Math.max(a, b) });
        at.set(n, l);
      }
    }
  }

  const all = [...at].flatMap(([n, l]) => l.map((o) => ({ ...o, n }))).sort((p, q) => p.a - q.a || q.b - p.b);
  const pieces: Piece[] = [];
  const gaps: [number, number][] = [];
  const NEAR = 30;
  let cur = 0;
  let node = -1;
  let piece: Piece | null = null;
  let k = 0;
  while (cur < length - 1) {
    let next = node < 0 ? undefined : at.get(node)?.filter((o) => Math.abs(o.a - cur) < NEAR && o.b > cur + 1).sort((p, q) => Math.abs(p.a - cur) - Math.abs(q.a - cur) || q.b - p.b)[0];
    if (!next) {
      while (k < all.length && (all[k].a < cur - 1 || all[k].b <= cur + 1)) k++;
      const o = all[k];
      if (!o) break;
      next = o;
      if (o.a - cur > 1 || piece) gaps.push([cur, o.a]);
      piece = null;
    }
    if (!piece) pieces.push((piece = { steps: [], from: next.a, to: next.b }));
    piece.steps.push({ e: next.e, rev: next.rev });
    piece.to = cur = next.b;
    node = next.rev ? g.ea[next.e] : g.eb[next.e];
  }
  if (cur < length - 25) gaps.push([cur, length]);
  return { length, pieces, gaps };
}
