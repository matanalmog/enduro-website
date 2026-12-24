// ממסלול של קטעים לנתונים שמציגים: קו, פרופיל גובה, טיפוס מצטבר, חלוקה לסוגי דרך ושמורות.
import { M_LAT, mLon, type Graph } from "./graph.ts";
import { CROSS, ELE_STEP, KIND } from "./tiles.ts";

/** צעד במסלול: מספר קטע, כיוון, ואיזה חלק ממנו (1 = כולו). */
export interface Step {
  e: number;
  rev: boolean;
  part?: number;
}

export interface Crossing {
  /** מרחק מתחילת המסלול */
  at: number;
  lon: number;
  lat: number;
  /** ראו CROSS ב-tiles.ts */
  type: number;
}

export interface Route {
  /** [קו אורך, קו רוחב, גובה, מרחק מצטבר במטרים] */
  line: [number, number, number, number][];
  /** פרופיל לתצוגה: [מרחק במטרים, גובה] */
  profile: [number, number][];
  length: number;
  up: number;
  down: number;
  minEle: number;
  maxEle: number;
  /** מטרים לפי סוג */
  trail: number;
  paved: number;
  street: number;
  busy: number;
  marked: number;
  /** קטעים ארוכים שלא על שביל מסומן: [ממטר, עד מטר] */
  off: [number, number][];
  colours: Record<number, number>;
  reserves: string[];
  /** מטרים על דרך שכבר רצו בה, כולל דרך מקבילה צמודה. נמדד על הקו עצמו ולא לפי מספרי קטעים. */
  repeated: number;
  crossings: Crossing[];
  /** 120 המטרים התלולים ביותר: אחוז שיפוע ומיקום */
  steep: { pct: number; at: number };
  /** מטרים על שביל שהמפה מסמנת כמצוקי או טכני */
  tech: number;
  /** איפה הם: [ממטר, עד מטר] */
  techAt: [number, number][];
  /** קטעים שאין להם דרך במפה, רק במסלול שהגיע מקובץ: [ממטר, עד מטר] */
  nomap?: [number, number][];
  /** oneway: מסתיים במקום אחר. רק בספריית המסלולים, המחולל תמיד חוזר להתחלה */
  shape: "loop" | "outback" | "oneway";
  steps: Step[];
}

const OFF_MIN = 300; // קטע לא מסומן קצר מזה הוא חיבור בין שבילים, ולא מודגש
const OFF_JOIN = 80; // קטע מסומן קצר מזה לא שובר קטע ארוך לא מסומן

/** מאחד רצף של קטעים מסומנים ולא מסומנים לקטעים הארוכים שמחוץ לסימון. */
export function offStretches(runs: [from: number, to: number, marked: boolean][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b, on] of runs) {
    if (on) continue;
    const last = out[out.length - 1];
    if (last && a - last[1] < OFF_JOIN) last[1] = b;
    else out.push([a, b]);
  }
  return out.filter(([a, b]) => b - a >= OFF_MIN);
}

/** טיפוס מצטבר: ממוצע נע של כ-120 מטר, ואז סופרים רק שינוי של 3 מטר ומעלה, כדי שרעש בנתוני הגובה לא ייספר. */
export function totalClimb(z: number[], win = 1, min = 3): { up: number; down: number; smooth: number[] } {
  const smooth = z.map((_, i) => {
    // בקצוות החלון מצטמצם באופן סימטרי, כדי שההתחלה והסוף לא יזוזו
    const w = Math.min(win, i, z.length - 1 - i);
    let s = 0;
    for (let k = i - w; k <= i + w; k++) s += z[k];
    return s / (2 * w + 1);
  });
  let up = 0;
  let down = 0;
  let anchor = smooth[0]; // הנקודה שממנה סופרים
  let ext = anchor; // הקיצון שהגענו אליו בכיוון הנוכחי
  let dir = 0;
  for (const v of smooth) {
    if (dir === 0) {
      if (Math.abs(v - anchor) >= min) {
        dir = Math.sign(v - anchor);
        ext = v;
      }
    } else if ((v - ext) * dir > 0) ext = v;
    else if ((ext - v) * dir >= min) {
      if (dir > 0) up += ext - anchor;
      else down += anchor - ext;
      anchor = ext;
      ext = v;
      dir = -dir;
    }
  }
  if (dir > 0) up += ext - anchor;
  if (dir < 0) down += anchor - ext;
  return { up, down, smooth };
}

export interface SteepRun {
  from: number;
  to: number;
  /** השיפוע הממוצע התלול ביותר לאורך כ-120 מטר, באחוזים. חיובי בעלייה, שלילי בירידה */
  pct: number;
}
const STEEP_JOIN = 80; // הפסקה קצרה מזה לא מחלקת עלייה תלולה לשתיים

/** הקטעים שבהם השיפוע הממוצע לאורך כ-120 מטר הוא min אחוז ומעלה. */
export function steepRuns(profile: [number, number][], min = 20): SteepRun[] {
  const out: SteepRun[] = [];
  const W = Math.min(3, profile.length - 1);
  for (let i = W; i < profile.length; i++) {
    const [a, b] = [profile[i - W], profile[i]];
    const pct = (100 * (b[1] - a[1])) / (b[0] - a[0] || 1);
    if (Math.abs(pct) < min) continue;
    const last = out[out.length - 1];
    if (last && a[0] - last.to <= STEEP_JOIN && last.pct > 0 === pct > 0) {
      last.to = b[0];
      if (Math.abs(pct) > Math.abs(last.pct)) last.pct = pct;
    } else out.push({ from: a[0], to: b[0], pct });
  }
  return out;
}

/** כמה מהמסלול עובר ליד (עד 20 מטר, ובאותו כיוון) מקום שכבר רצו בו לפחות 150 מטר קודם. */
export function overlap(raw: [number, number, number, number][]): number {
  const STEP = 20;
  const total = raw[raw.length - 1][3];
  const kx = mLon(raw[0][1]);
  const px: number[] = [];
  const py: number[] = [];
  const dir: number[] = [];
  const grid = new Map<number, number[]>();
  let hit = 0;
  let k = 0;
  const n = Math.floor(total / STEP);
  for (let i = 0; i < n; i++) {
    const d = (i + 0.5) * STEP;
    while (k < raw.length - 2 && raw[k + 1][3] < d) k++;
    const a = raw[k];
    const b = raw[k + 1];
    const t = b[3] > a[3] ? (d - a[3]) / (b[3] - a[3]) : 0;
    const x = (a[0] + (b[0] - a[0]) * t) * kx;
    const y = (a[1] + (b[1] - a[1]) * t) * M_LAT;
    const th = Math.atan2((b[1] - a[1]) * M_LAT, (b[0] - a[0]) * kx);
    const cx = Math.floor(x / STEP);
    const cy = Math.floor(y / STEP);
    let found = false;
    for (let u = -1; u <= 1 && !found; u++) {
      for (let v = -1; v <= 1 && !found; v++) {
        for (const j of grid.get((cx + u) * 1e7 + cy + v) ?? []) {
          if ((i - j) * STEP > 150 && Math.hypot(px[j] - x, py[j] - y) < STEP && Math.abs(Math.cos(dir[j] - th)) > 0.75) {
            found = true;
            break;
          }
        }
      }
    }
    if (found) hit++;
    px.push(x);
    py.push(y);
    dir.push(th);
    const key = cx * 1e7 + cy;
    const c = grid.get(key);
    if (c) c.push(i);
    else grid.set(key, [i]);
  }
  return n ? (hit / n) * total : 0;
}

const JOIN = 60; // כביש דו־מסלולי הוא חצייה אחת

const TURN = 2 * Math.PI;
const ccw = (a: number, from: number) => (((a - from) % TURN) + TURN) % TURN;

/** הכיוון שבו קטע יוצא מהצומת. */
function heading(g: Graph, node: number, e: number): number {
  const { xs, ys } = g.points(e);
  const i = g.ea[e] === node ? 1 : xs.length - 2;
  return Math.atan2((ys[i] - g.y[node]) * M_LAT, (xs[i] - g.x[node]) * mLon(g.y[node]));
}
function busyAt(g: Graph, node: number, but = -1): number[] {
  const out: number[] = [];
  for (let k = g.head[node]; k < g.head[node + 1]; k++) if (g.kind[g.adjE[k]] === KIND.BUSY && g.adjE[k] !== but) out.push(heading(g, node, g.adjE[k]));
  return out;
}

/** עוברים צומת בלי לרוץ על הכביש הראשי: האם נכנסים ויוצאים משני צדיו. אם אי אפשר לדעת, מניחים שכן. */
function crosses(g: Graph, node: number, from: number, to: number): boolean {
  const road = busyAt(g, node);
  // הכביש הראשי רק מתחיל או נגמר כאן, והמסלול ממשיך על הכביש הקטן שבהמשכו
  if (road.length === 1 && (g.kind[from] === KIND.ROAD || g.kind[to] === KIND.ROAD)) return false;
  if (road.length < 2) return true;
  // שני צידי הכביש, ובצומת של כמה כבישים: הגזרות שביניהם. מאותה גזרה לאותה גזרה לא חוצים
  const [a, b] = [heading(g, node, from), heading(g, node, to)];
  const sector = (h: number) => road.reduce((m, r) => Math.min(m, ccw(r, h)), TURN) + ccw(h, 0);
  const same = Math.abs(Math.cos(sector(a)) - Math.cos(sector(b))) + Math.abs(Math.sin(sector(a)) - Math.sin(sector(b)));
  return same > 1e-6;
}

/** באיזה צד של הכביש נמצא קטע שמתחבר אליו. ahead הוא כיוון הריצה על הכביש, behind הכיוון ההפוך. */
const onLeft = (h: number, ahead: number, behind: number) => ccw(h, ahead) < ccw(behind, ahead);
/** המשך הכביש בצד השני של הצומת: הקטע שהכי קרוב לקו ישר, או קו ישר אם אין כזה במפה. */
function straight(g: Graph, node: number, e: number): number {
  const back = heading(g, node, e) + Math.PI;
  const off = (h: number) => Math.min(ccw(h, back), ccw(back, h));
  return busyAt(g, node, e).sort((a, b) => off(a) - off(b))[0] ?? back;
}

export function describe(g: Graph, steps: Step[], shape: Route["shape"]): Route {
  const raw: Route["line"] = [];
  const samples: [number, number][] = []; // [מרחק, גובה גולמי]
  const colours: Record<number, number> = {};
  const reserves = new Map<string, number>();
  const by = new Float64Array(7);
  const runs: [number, number, boolean][] = [];
  const crossings: Crossing[] = [];
  const techAt: [number, number][] = [];
  const nomap: [number, number][] = [];
  let marked = 0;
  let tech = 0;
  let at = 0;
  const cross = (d: number, node: number, type: number) => {
    const last = crossings[crossings.length - 1];
    if (last && Math.abs(d - last.at) < JOIN) {
      // מתוך כביש דו־מסלולי שומרים את הסוג החמור
      if (type === CROSS.ROAD ? last.type === CROSS.ROAD_MARKED : type > last.type && last.type !== CROSS.ROAD) last.type = type;
    } else crossings.push({ at: d, lon: g.x[node] / 1e5, lat: g.y[node] / 1e5, type });
  };
  // עלינו על כביש ראשי ורצים לאורכו: היציאה תגלה אם חצינו אותו
  let run: { node: number; at: number; left: boolean; type: number } | null = null;

  for (let s = 0; s < steps.length; s++) {
    const { e, rev, part = 1 } = steps[s];
    const p = g.points(e);
    const xs = rev ? [...p.xs].reverse() : p.xs;
    const ys = rev ? [...p.ys].reverse() : p.ys;
    const zs = rev ? [...g.profile(e)].reverse() : g.profile(e);
    const kx = mLon(ys[0]);
    const seg: number[] = [0];
    for (let k = 1; k < xs.length; k++) {
      seg.push(seg[k - 1] + Math.hypot((xs[k] - xs[k - 1]) * kx, (ys[k] - ys[k - 1]) * M_LAT));
    }
    // האורך נמדד על הקו שמוצג ויורד לשעון, כדי ששני המספרים יהיו זהים
    const L = seg[seg.length - 1];
    const total = L || 1;
    for (let k = 0; k < xs.length; k++) {
      const f = seg[k] / total;
      if (f > part) {
        const f0 = seg[k - 1] / total;
        const t = (part - f0) / (f - f0 || 1);
        raw.push([xs[k - 1] + (xs[k] - xs[k - 1]) * t, ys[k - 1] + (ys[k] - ys[k - 1]) * t, 0, at + part * L]);
        break;
      }
      if (k === 0 && raw.length) continue;
      raw.push([xs[k], ys[k], 0, at + f * L]);
    }
    const m = zs.length - 1;
    for (let k = samples.length ? 1 : 0; k <= m; k++) {
      if (k / m > part + 1e-9) {
        const q = part * m;
        const i = Math.floor(q);
        samples.push([at + part * L, zs[i] + (zs[i + 1] - zs[i]) * (q - i)]);
        break;
      }
      samples.push([at + (k / m) * L, zs[k]]);
    }
    const used = L * part;
    if (g.nomap.has(e)) nomap.push([at, at + used]);
    else by[g.kind[e]] += used;
    runs.push([at, at + used, g.colour[e] > 0]);
    if (g.colour[e]) {
      marked += used;
      colours[g.colour[e]] = (colours[g.colour[e]] ?? 0) + used;
    }
    if (g.reserve[e]) reserves.set(g.reserve[e], (reserves.get(g.reserve[e]) ?? 0) + used);
    if (g.tech[e]) {
      tech += used;
      const run = techAt[techAt.length - 1];
      if (run && at - run[1] < 1) run[1] = at + used;
      else techAt.push([at, at + used]);
    }
    at += used;
    const node = rev ? g.ea[e] : g.eb[e];
    const type = g.cross[node];
    const next = steps[s + 1];
    if (type && next && part === 1) {
      const road = type === CROSS.ROAD || type === CROSS.ROAD_MARKED;
      if (!road || (g.kind[e] !== KIND.BUSY && g.kind[next.e] !== KIND.BUSY && crosses(g, node, e, next.e))) cross(at, node, type);
    }
    if (next && part === 1 && (g.kind[e] === KIND.BUSY) !== (g.kind[next.e] === KIND.BUSY)) {
      if (g.kind[next.e] === KIND.BUSY) {
        run = { node, at, left: onLeft(heading(g, node, e), heading(g, node, next.e), straight(g, node, next.e)), type };
      } else if (run) {
        const left = onLeft(heading(g, node, next.e), straight(g, node, e), heading(g, node, e));
        const ok = run.type === CROSS.ROAD_MARKED || type === CROSS.ROAD_MARKED;
        if (left !== run.left) cross(run.at, run.node, ok ? CROSS.ROAD_MARKED : CROSS.ROAD);
        run = null;
      }
    }
  }
  crossings.sort((a, b) => a.at - b.at);

  // דגימה אחידה כל 40 מטר לאורך כל המסלול
  const n = Math.max(2, Math.round(at / ELE_STEP));
  const even: number[] = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const d = (at * i) / n;
    while (k < samples.length - 2 && samples[k + 1][0] < d) k++;
    const [d0, z0] = samples[k];
    const [d1, z1] = samples[Math.min(k + 1, samples.length - 1)];
    even.push(d1 > d0 ? z0 + ((z1 - z0) * (Math.min(Math.max(d, d0), d1) - d0)) / (d1 - d0) : z0);
  }
  const { up, down, smooth } = totalClimb(even);
  const win = Math.min(3, n); // 3 דגימות = כ-120 מטר
  let steep = { pct: 0, at: 0 };
  for (let i = win; i <= n; i++) {
    const pct = (100 * Math.abs(smooth[i] - smooth[i - win])) / ((at * win) / n);
    if (pct > steep.pct) steep = { pct, at: (at * (i - win)) / n };
  }
  const repeated = shape === "outback" ? 0 : overlap(raw);
  const eleAt = (d: number) => {
    const q = Math.min(n, Math.max(0, (d / at) * n));
    const i = Math.min(n - 1, Math.floor(q));
    return smooth[i] + (smooth[i + 1] - smooth[i]) * (q - i);
  };
  // נקודה לפחות כל 50 מטר, כדי שגם השעון יראה את העליות שבאמצע קטע ישר וארוך
  const line: Route["line"] = [];
  for (const p of raw) {
    const q = line[line.length - 1];
    const parts = q ? Math.ceil((p[3] - q[3]) / 50) : 1;
    for (let j = 1; j < parts; j++) {
      const t = j / parts;
      line.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t, 0, q[3] + (p[3] - q[3]) * t]);
    }
    line.push(p);
  }
  for (const p of line) {
    p[2] = Math.round(eleAt(p[3]) * 10) / 10;
    p[0] = Math.round(p[0] * 10) / 1e6;
    p[1] = Math.round(p[1] * 10) / 1e6;
  }
  return {
    line,
    profile: smooth.map((z, i) => [Math.round((at * i) / n), Math.round(z * 10) / 10]),
    length: at,
    up,
    down,
    minEle: smooth.reduce((a, b) => Math.min(a, b), Infinity),
    maxEle: smooth.reduce((a, b) => Math.max(a, b), -Infinity),
    trail: by[KIND.PATH] + by[KIND.TRACK],
    paved: by[KIND.PAVED] + by[KIND.STEPS],
    street: by[KIND.STREET] + by[KIND.ROAD] + by[KIND.BUSY],
    busy: by[KIND.BUSY],
    marked,
    off: offStretches(runs),
    colours,
    reserves: [...reserves].filter(([, m]) => m > 80).sort((a, b) => b[1] - a[1]).map(([r]) => r),
    repeated,
    crossings,
    steep,
    tech,
    techAt,
    ...(nomap.length ? { nomap } : {}),
    shape,
    steps,
  };
}
