// הצמדת קו שהוקלט או שורטט (קובץ GPX) לרשת של המחולל. match.ts מתאים לקווים מהמפה עצמה, וכאן הקו זז ממנה בעשרות מטרים.
// לכל דגימה על הקו יש כמה קטעים אפשריים ברשת, ועוד אפשרות "אין כאן דרך במפה". בוחרים את הרצף הזול ביותר (Viterbi):
// קרוב לקו, ובאורך דומה לקו. מה שיצא "אין דרך" חוזר ב-gaps, ולעולם לא מושלם בניחוש.
import { Graph, M_LAT, mLon } from "../../src/lib/trail/graph.ts";
import type { Step } from "../../src/lib/trail/metrics.ts";
import type { Match, Piece } from "./match.ts";

const STEP = 20; // מטר בין דגימות
const REACH = 40; // מטר. דרך רחוקה מזה מהקו היא דרך אחרת
const NEAR = 10; // סטיית תקן של המרחק
const CELL = 50;
const OFF = 5; // מחיר דגימה בלי דרך, כמו דרך במרחק של כ-32 מטר
const SWITCH = 12; // מחיר המעבר בין "על דרך" ל"בלי דרך", כדי שלא נקפוץ הלוך ושוב
const KEEP = 10;

/** נקודות לסירוגין במרחק קבוע לאורך הקו */
function resample(pts: [number, number][], kx: number): [number, number, number][] {
  const out: [number, number, number][] = [[pts[0][0] * kx, pts[0][1] * M_LAT, 0]];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = [pts[i - 1][0] * kx, pts[i - 1][1] * M_LAT];
    const [bx, by] = [pts[i][0] * kx, pts[i][1] * M_LAT];
    const d = Math.hypot(bx - ax, by - ay);
    while (d && out[out.length - 1][2] + STEP <= s + d) {
      const t = (out[out.length - 1][2] + STEP - s) / d;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t, out[out.length - 1][2] + STEP]);
    }
    s += d;
  }
  const z = pts[pts.length - 1];
  if (s - out[out.length - 1][2] > 5) out.push([z[0] * kx, z[1] * M_LAT, s]);
  return out;
}

interface Cand {
  e: number; // -1: אין דרך
  o: number; // מטרים מתחילת הקטע
  d: number;
  cost: number;
  from: number;
  /** הקטעים שעברנו בדרך מהמועמד הקודם */
  via: Step[];
}

export function matchTrack(g: Graph, pts: [number, number][]): Match {
  for (const p of [pts[0], pts[pts.length - 1]]) g.snap(p[0], p[1], 0, REACH);
  // פנייה לאחור באמצע קטע, או דרך שנגמרת במפה באמצע: מפצלים שם את הקטע ומחשבים שוב
  let r = pass(g, pts);
  for (let i = 0; i < 8 && r.split.size; i++) {
    const n = g.ea.length;
    for (const [e, o] of r.split) g.splitAt(e, o);
    if (g.ea.length === n) break;
    r = pass(g, pts);
  }
  return r;
}

function pass(g: Graph, pts: [number, number][]): Match & { split: Map<number, number> } {
  const kx = mLon(pts[0][1]);
  const P = resample(pts, kx);
  const length = P[P.length - 1][2];

  // הקטעים שקרובים לקו
  const near = new Set<string>();
  for (const [x, y] of P) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) near.add(`${Math.floor(x / CELL) + u},${Math.floor(y / CELL) + v}`);
  const grid = new Map<string, number[]>(); // תא -> קטע, מקטע, לסירוגין
  const geo = new Map<number, { X: number[]; Y: number[]; S: number[] }>();
  for (let e = 0; e < g.ea.length; e++) {
    if (g.isDead(e)) continue;
    const p = g.points(e);
    const X = p.xs.map((x) => x * kx);
    const Y = p.ys.map((y) => y * M_LAT);
    const S = [0];
    let used = false;
    for (let k = 1; k < X.length; k++) {
      const d = Math.hypot(X[k] - X[k - 1], Y[k] - Y[k - 1]);
      S.push(S[k - 1] + d);
      const n = Math.max(1, Math.ceil(d / 25));
      let prev = "";
      for (let q = 0; q <= n; q++) {
        const key = `${Math.floor((X[k - 1] + ((X[k] - X[k - 1]) * q) / n) / CELL)},${Math.floor((Y[k - 1] + ((Y[k] - Y[k - 1]) * q) / n) / CELL)}`;
        if (key === prev || !near.has(key)) continue;
        prev = key;
        used = true;
        const c = grid.get(key);
        if (c) c.push(e, k);
        else grid.set(key, [e, k]);
      }
    }
    if (used) geo.set(e, { X, Y, S });
  }
  const size = (e: number) => geo.get(e)!.S.at(-1)!;

  const candidates = (x: number, y: number): Cand[] => {
    const best = new Map<number, Cand>();
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const c = grid.get(`${Math.floor(x / CELL) + u},${Math.floor(y / CELL) + v}`) ?? [];
        for (let i = 0; i < c.length; i += 2) {
          const [e, k] = [c[i], c[i + 1]];
          const { X, Y, S } = geo.get(e)!;
          const [dx, dy] = [X[k] - X[k - 1], Y[k] - Y[k - 1]];
          const l2 = dx * dx + dy * dy;
          const t = l2 ? Math.min(1, Math.max(0, ((x - X[k - 1]) * dx + (y - Y[k - 1]) * dy) / l2)) : 0;
          const d = Math.hypot(X[k - 1] + t * dx - x, Y[k - 1] + t * dy - y);
          if (d > REACH || d >= (best.get(e)?.d ?? Infinity)) continue;
          best.set(e, { e, o: S[k - 1] + t * Math.sqrt(l2), d, cost: Infinity, from: -1, via: [] });
        }
      }
    return [...best.values()].sort((a, b) => a.d - b.d).slice(0, KEEP);
  };

  /** מרחקים ברשת מנקודה על קטע, עד limit. המפתח הוא צומת. */
  const spread = (c: Cand, limit: number) => {
    const dist = new Map<number, number>([[g.ea[c.e], c.o]]);
    const back = new Map<number, Step>();
    const other = size(c.e) - c.o;
    if (other < (dist.get(g.eb[c.e]) ?? Infinity)) dist.set(g.eb[c.e], other);
    const open = [...dist.keys()];
    while (open.length) {
      let b = 0;
      for (let i = 1; i < open.length; i++) if (dist.get(open[i])! < dist.get(open[b])!) b = i;
      const v = open.splice(b, 1)[0];
      const dv = dist.get(v)!;
      if (dv > limit) continue;
      for (let k = g.head[v]; k < g.head[v + 1]; k++) {
        const e = g.adjE[k];
        const rev = g.eb[e] === v;
        const w = rev ? g.ea[e] : g.eb[e];
        const dw = dv + g.len[e];
        if (dw > limit || dw >= (dist.get(w) ?? Infinity)) continue;
        dist.set(w, dw);
        back.set(w, { e, rev });
        if (!open.includes(w)) open.push(w);
      }
    }
    return { dist, back };
  };
  const trace = (back: Map<number, Step>, v: number): Step[] => {
    const out: Step[] = [];
    for (let s = back.get(v); s; s = back.get(v)) {
      out.push(s);
      v = s.rev ? g.eb[s.e] : g.ea[s.e];
    }
    return out.reverse();
  };

  const T: Cand[][] = [];
  for (let i = 0; i < P.length; i++) {
    const now = candidates(P[i][0], P[i][1]);
    now.push({ e: -1, o: 0, d: 0, cost: Infinity, from: -1, via: [] });
    const emit = (c: Cand) => (c.e < 0 ? OFF : (c.d * c.d) / (2 * NEAR * NEAR));
    const prev = T[i - 1];
    if (!prev) for (const c of now) c.cost = emit(c) + (c.e < 0 ? SWITCH : 0);
    else {
      const step = P[i][2] - P[i - 1][2];
      prev.forEach((a, j) => {
        if (a.cost === Infinity) return;
        const net = a.e < 0 ? null : spread(a, step * 2 + 90);
        for (const c of now) {
          let move = SWITCH;
          let via: Step[] = [];
          if (a.e < 0 && c.e < 0) move = 0;
          else if (net && c.e >= 0) {
            let way = Infinity;
            if (a.e === c.e) way = Math.abs(a.o - c.o);
            for (const [v, rest] of [[g.ea[c.e], c.o], [g.eb[c.e], size(c.e) - c.o]] as const) {
              const d = (net.dist.get(v) ?? Infinity) + rest;
              if (d < way - 1e-6) {
                way = d;
                via = trace(net.back, v);
                // מאיזה קצה של הקטע הקודם יצאנו, ומאיזה קצה נכנסנו
                via = [{ e: -1 - (via.length ? (via[0].rev ? g.eb[via[0].e] : g.ea[via[0].e]) : v), rev: false }, ...via, { e: -1 - v, rev: true }];
              }
            }
            if (way === Infinity) continue;
            move = Math.abs(way - step) / 6;
          }
          const cost = a.cost + move + emit(c);
          if (cost < c.cost) [c.cost, c.from, c.via] = [cost, j, via];
        }
      });
    }
    T.push(now);
  }
  let j = 0;
  const end = T[T.length - 1];
  end.forEach((c, k) => void (c.cost < end[j].cost && (j = k)));
  const path: Cand[] = [];
  for (let i = T.length - 1; i >= 0; i--) {
    path.push(T[i][j]);
    j = T[i][j].from;
  }
  path.reverse();

  // מהרצף לצעדים שלמים. קטע שנכנסו אליו ויצאו ממנו באותו קצה: אם נכנסנו קצת זה רעש, ואם הרבה מפצלים בנקודת הפנייה
  // קטע -> באיזה מרחק מתחילתו. פיצול אחד לקטע בכל סיבוב, כי אחריו המספר שלו מתחלף
  const split = new Map<number, number>();
  const pieces: Piece[] = [];
  const gaps: [number, number][] = [];
  let piece: Piece | null = null;
  // הקטע שעומדים עליו עכשיו: מאיזה צומת נכנסנו (או -1 אם התחלנו באמצע), ומה הטווח שנגענו בו
  let cur = { e: -1, enter: -1, lo: 0, hi: 0, first: 0 };
  const touch = (c: Cand) => ((cur.lo = Math.min(cur.lo, c.o)), (cur.hi = Math.max(cur.hi, c.o)));
  const leave = (node: number, at: number) => {
    const { e, enter, lo, hi, first } = cur;
    if (e < 0) return;
    const L = size(e);
    const [a, b] = [g.ea[e], g.eb[e]];
    if (node < 0) {
      // הקטע נגמר באמצע: סוף המסלול או תחילת רווח
      const o = at;
      const from = enter < 0 ? first : enter === a ? 0 : L;
      if (Math.abs(o - from) < 15 && enter >= 0) return;
      const whole = enter >= 0 && Math.abs((enter === a ? L : 0) - o) < 15;
      if (whole) piece!.steps.push({ e, rev: enter !== a });
      else {
        if (o > 15 && o < L - 15) split.set(e, o);
        if (enter < 0 && first > 15 && first < L - 15) split.set(e, first);
        if (enter < 0 && Math.abs(o - first) > L - 30) piece!.steps.push({ e, rev: o < first });
      }
      return;
    }
    if (enter < 0) {
      const from = first;
      const to = node === a ? 0 : L;
      if (Math.abs(from - to) < 15) return;
      if (Math.abs(from - to) > L - 15) piece!.steps.push({ e, rev: node === a });
      else split.set(e, from);
      return;
    }
    if (enter !== node || a === b) {
      if (a !== b || hi - lo > L / 2) piece!.steps.push({ e, rev: node === a });
      return;
    }
    const deep = enter === a ? hi : L - lo;
    if (deep < 30) return;
    if (deep > L - 15) piece!.steps.push({ e, rev: enter !== a }, { e, rev: enter === a });
    else split.set(e, enter === a ? hi : lo);
  };
  for (let i = 0; i < path.length; i++) {
    const c = path[i];
    const s = P[i][2];
    if (c.e < 0) {
      if (piece) {
        leave(-1, path[i - 1].o);
        piece.to = P[i - 1][2];
        piece = null;
        gaps.push([P[i - 1][2], s]);
      } else if (!gaps.length) gaps.push([0, s]);
      gaps[gaps.length - 1][1] = s;
      cur.e = -1;
      continue;
    }
    if (!piece) {
      if (gaps.length) gaps[gaps.length - 1][1] = s;
      pieces.push((piece = { steps: [], from: s, to: s }));
      cur = { e: c.e, enter: -1, lo: c.o, hi: c.o, first: c.o };
      continue;
    }
    piece.to = s;
    if (!c.via.length) {
      touch(c);
      continue;
    }
    leave(-1 - c.via[0].e, 0);
    for (const v of c.via.slice(1, -1)) piece.steps.push(v);
    cur = { e: c.e, enter: -1 - c.via[c.via.length - 1].e, lo: c.o, hi: c.o, first: c.o };
  }
  if (piece) leave(-1, path[path.length - 1].o);
  for (const p of pieces) {
    // הלוך וחזור מיידי על קטע קצר הוא רעש של הקו
    for (let i = 1; i < p.steps.length; i++) {
      const [x, y] = [p.steps[i - 1], p.steps[i]];
      if (x.e === y.e && x.rev !== y.rev && g.len[x.e] < 30) {
        p.steps.splice(i - 1, 2);
        i = Math.max(0, i - 2);
      }
    }
  }
  return { length, pieces: pieces.filter((p) => p.steps.length), gaps, split };
}
