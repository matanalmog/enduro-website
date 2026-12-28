// חיפוש מסלולים: הלולאה נבנית משלושה חלקים (אל נקודה א, משם לנקודה ב, וחזרה), והלוך־חזור מנקודת סיבוב במרחק חצי.
// הכול רץ בדפדפן, ב-worker, על רשת השבילים שכבר נטענה.
import { Graph, M_LAT, mLon } from "./graph.ts";
import { describe, type Route, type Step } from "./metrics.ts";
import { CROSS, KIND } from "./tiles.ts";

export type Shape = "loop" | "outback";
export type Climb = "gentle" | "medium" | "hilly";

export interface Request {
  lon: number;
  lat: number;
  km: number;
  shape: Shape;
  climb: Climb;
}

export type Failure = "no-trail-near" | "small-network" | "no-route";

/** מטר טיפוס לקילומטר: הטווח שכל העדפה מכוונת אליו. */
export const CLIMB_RANGE: Record<Climb, [number, number]> = {
  gentle: [0, 15],
  medium: [15, 30],
  hilly: [30, 200],
};

export const climbClass = (mPerKm: number): Climb => (mPerKm < 15 ? "gentle" : mPerKm < 30 ? "medium" : "hilly");

const BASE_COST: number[] = [];
BASE_COST[KIND.PATH] = 1;
BASE_COST[KIND.TRACK] = 1;
BASE_COST[KIND.PAVED] = 1.7;
BASE_COST[KIND.STREET] = 2.8;
BASE_COST[KIND.ROAD] = 5;
BASE_COST[KIND.BUSY] = 14;
BASE_COST[KIND.STEPS] = 3;

// העדפה חזקה לשביל מסומן: עדיף מסומן גם אם הוא ארוך פי שניים מדרך לא מסומנת
const MARKED = 0.5;
const MARKED_PAVED = 0.7; // אספלט מסומן לא עדיף על דרך עפר
const REPEAT = 6; // קנס על קטע שכבר רצו בו
const CROSS_COST = [0, 500, 120, 400, 250]; // מטרים של עקיפה ששווה לעשות כדי לא לחצות. הסדר לפי CROSS ב-tiles.ts
const MAX_ERR = 0.1; // מסלול שסוטה ביותר מ-10% מהמרחק שביקשו לא מוצג
const MAX_REPEAT = 0.35;
const MAX_SNAP = 1000; // מטרים מהנקודה שנבחרה לתחילת המסלול
const MAX_BUSY = 1000; // מטרים לאורך כביש ראשי. מעל זה עדיף לומר שאין מסלול ולהציע נקודה אחרת

/** push מחזק את ההעדפה: 1 מחפש עוד עלייה, 1- מחפש שטוח יותר, 0 רגיל. */
export function edgeCosts(g: Graph, climb: Climb, push = 0): Float64Array {
  const c = new Float64Array(g.ea.length);
  for (let e = 0; e < c.length; e++) {
    let f = BASE_COST[g.kind[e]];
    if (g.colour[e]) f *= g.kind[e] <= KIND.TRACK ? MARKED : MARKED_PAVED;
    const steep = Math.min(0.4, (g.up[e] + g.dn[e]) / Math.max(40, g.len[e]));
    if (push < 0) f *= 1 + 25 * steep;
    else if (push > 0) f *= Math.max(0.3, 1 - 7 * steep);
    else if (climb === "gentle") f *= 1 + 9 * steep;
    else if (climb === "medium") f *= 1 + 1.5 * steep;
    else f *= Math.max(0.65, 1 - 2.5 * steep);
    // מעל 25% שיפוע כבר לא רצים. שביל מצוקי: רק כשאין דרך אחרת סבירה
    const grade = Math.abs(g.z[g.ea[e]] - g.z[g.eb[e]]) / Math.max(60, g.len[e]);
    if (grade > 0.25) f *= 1 + (grade - 0.25) * 8;
    if (g.tech[e]) f *= climb === "hilly" ? 1.5 : 3;
    c[e] = f * g.len[e];
  }
  return c;
}

interface Tree {
  cost: Float64Array;
  len: Float64Array;
  via: Int32Array; // הקטע שדרכו הגענו, 1- בשורש
  order: number[];
}

/** דייקסטרה עם ערימה בינארית. used מייקר קטעים, maxLen עוצר לפי אורך אמיתי, target עוצר כשמגיעים. */
function dijkstra(g: Graph, from: number, costs: Float64Array, maxLen: number, used?: Set<number>, target = -1): Tree {
  const cost = new Float64Array(g.n).fill(Infinity);
  const len = new Float64Array(g.n);
  const via = new Int32Array(g.n).fill(-1);
  const done = new Uint8Array(g.n);
  const order: number[] = [];
  const hk: number[] = [0];
  const hv: number[] = [from];
  cost[from] = 0;
  while (hv.length) {
    const v = hv[0];
    const kv = hk[0];
    const lk = hk.pop()!;
    const lv = hv.pop()!;
    if (hv.length) {
      let i = 0;
      const n = hv.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= lk) break;
        hk[i] = hk[c];
        hv[i] = hv[c];
        i = c;
      }
      hk[i] = lk;
      hv[i] = lv;
    }
    if (done[v] || kv > cost[v]) continue;
    done[v] = 1;
    order.push(v);
    if (v === target) break;
    const cross = v === from ? 0 : CROSS_COST[g.cross[v]];
    for (let k = g.head[v]; k < g.head[v + 1]; k++) {
      const e = g.adjE[k];
      const w = g.ea[e] === v ? g.eb[e] : g.ea[e];
      if (done[w]) continue;
      const nl = len[v] + g.len[e];
      if (nl > maxLen) continue;
      const nc = kv + cross + (used?.has(e) ? costs[e] * REPEAT : costs[e]);
      if (nc < cost[w]) {
        cost[w] = nc;
        len[w] = nl;
        via[w] = e;
        let i = hv.length;
        hk.push(nc);
        hv.push(w);
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (hk[p] <= nc) break;
          hk[i] = hk[p];
          hv[i] = hv[p];
          i = p;
        }
        hk[i] = nc;
        hv[i] = w;
      }
    }
  }
  return { cost, len, via, order };
}

const other = (g: Graph, e: number, v: number) => (g.ea[e] === v ? g.eb[e] : g.ea[e]);

/** הדרך מהשורש אל node. */
function pathTo(g: Graph, t: Tree, node: number): Step[] {
  const out: Step[] = [];
  let v = node;
  while (t.via[v] >= 0) {
    const e = t.via[v];
    const u = other(g, e, v);
    out.push({ e, rev: g.eb[e] !== v });
    v = u;
  }
  return out.reverse();
}

const flip = (s: Step[]): Step[] => [...s].reverse().map((x) => ({ ...x, rev: !x.rev }));

/** מוחק הלוך־חזור מיותר: קטע שחוזרים בו מיד באותו מקום. */
function trimSpurs(steps: Step[]): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    const p = out[out.length - 1];
    if (p && p.e === s.e && p.rev !== s.rev) out.pop();
    else out.push(s);
  }
  return out;
}

const bearing = (g: Graph, a: number, b: number) =>
  Math.atan2((g.y[b] - g.y[a]) * M_LAT, (g.x[b] - g.x[a]) * mLon(g.y[a]));
const angleGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
};

export function climbMiss(climb: Climb, mPerKm: number): number {
  const [lo, hi] = CLIMB_RANGE[climb];
  const miss = mPerKm < lo ? lo - mPerKm : mPerKm > hi ? mPerKm - hi : 0;
  return Math.min(3, miss / 25);
}

function score(r: Route, km: number, climb: Climb): number {
  const L = r.length;
  const err = Math.abs(L / 1000 - km) / km;
  const rep = r.repeated / L;
  const s =
    Math.max(0, err - 0.03) * 6 +
    (1 - r.trail / L) * 1.6 +
    (r.busy / L) * 8 +
    Math.max(0, r.busy - 150) / 400 + // ריצה לאורך כביש ראשי: כמעט תמיד עדיף מסלול אחר
    climbMiss(climb, r.up / (L / 1000)) * 1.8 +
    (1 - r.marked / L) +
    r.crossings.reduce((n, c) => n + CROSS_COST[c.type], 0) / 4000 +
    Math.max(0, r.steep.pct - 25) * (climb === "hilly" ? 0.03 : 0.06);
  return r.shape === "loop" ? s + rep * 3 + Math.max(0, rep - 0.2) * 10 : s;
}

/** חלק המסלול שכבר מופיע במסלול אחר. */
function shared(g: Graph, a: Route, b: Route): number {
  const set = new Set(b.steps.map((s) => s.e));
  let m = 0;
  let t = 0;
  for (const { e, part = 1 } of a.steps) {
    t += g.len[e] * part;
    if (set.has(e)) m += g.len[e] * part;
  }
  return m / t;
}

function pickDiverse(g: Graph, all: Route[], req: Request, max: number): Route[] {
  const ranked = all.map((r) => ({ r, s: score(r, req.km, req.climb) })).sort((a, b) => a.s - b.s);
  const out: Route[] = [];
  for (const { r, s } of ranked) {
    if (out.length >= max || s > ranked[0].s + 1.2) break;
    if (out.every((o) => shared(g, r, o) < 0.6)) out.push(r);
  }
  return out;
}

export const inClimbRange = (r: Pick<Route, "up" | "length">, climb: Climb) => climbMiss(climb, r.up / (r.length / 1000)) === 0;

/**
 * כשהמסלול הראשון מחוץ לטווח הטיפוס ויש אחר שבתוכו, הוא עובר להיות ראשון.
 * אבל לא במחיר של יותר חציות בלי מעבר, יותר ריצה לאורך כביש, הרבה פחות שביל או הרבה חזרה: אז הדף רק אומר שהוא קיים.
 */
function climbFirst(g: Graph, routes: Route[], all: Route[], req: Request): Route[] {
  const top = routes[0];
  if (!top || inClimbRange(top, req.climb)) return routes;
  const open = (r: Route) => r.crossings.filter((c) => c.type === CROSS.ROAD).length;
  const fair = (r: Route) =>
    inClimbRange(r, req.climb) &&
    open(r) <= open(top) &&
    r.busy <= top.busy + 150 &&
    r.trail / r.length >= top.trail / top.length - 0.2 &&
    (r.shape === "outback" || r.repeated / r.length <= Math.max(0.25, top.repeated / top.length));
  const best = all.filter(fair).map((r) => ({ r, s: score(r, req.km, req.climb) })).sort((a, b) => a.s - b.s)[0]?.r;
  if (!best) return routes;
  return [best, ...routes.filter((r) => r !== best && shared(g, r, best) < 0.6)].slice(0, 6);
}

function loops(g: Graph, start: number, req: Request, costs: Float64Array, onStep: (f: number) => void): Route[] {
  const L = req.km * 1000;
  const tree = dijkstra(g, start, costs, L * 0.6);
  // נקודות א: 16 כיוונים, שלושה מרחקים, הזולה ביותר למטר בכל תא
  const SECT = 16;
  const bands = [0.2, 0.28, 0.36, 0.44];
  const cell = new Map<number, { n: number; q: number }>();
  for (const v of tree.order) {
    const f = tree.len[v] / L;
    if (f < bands[0] || f >= bands[3]) continue;
    const band = f < bands[1] ? 0 : f < bands[2] ? 1 : 2;
    const sec = Math.floor(((bearing(g, start, v) + Math.PI) / (2 * Math.PI)) * SECT) % SECT;
    // עדיפות גם להתרחקות אמיתית מההתחלה, לא רק לדרך זולה
    const air = Math.hypot((g.x[v] - g.x[start]) * mLon(g.y[start]), (g.y[v] - g.y[start]) * M_LAT) / tree.len[v];
    const q = tree.cost[v] / tree.len[v] - 0.6 * air;
    const key = band * SECT + sec;
    const c = cell.get(key);
    if (!c || q < c.q) cell.set(key, { n: v, q });
  }
  const seeds = [...cell.values()].sort((a, b) => a.q - b.q).slice(0, 18);
  const drafts: { a: number; b: number; second: Step[]; s: number }[] = [];
  seeds.forEach(({ n: a }, idx) => {
    const first = pathTo(g, tree, a);
    const on = new Set(first.map((s) => s.e));
    const mid = dijkstra(g, a, costs, L * 0.72, g.addParallel(on));
    // כמה מהדרך להתחלה משותפת עם החלק הראשון
    const common = new Float64Array(g.n);
    for (const v of tree.order) {
      const e = tree.via[v];
      if (e < 0) continue;
      common[v] = on.has(e) ? tree.len[v] : common[other(g, e, v)];
    }
    const top: { b: number; s: number; br: number }[] = [];
    for (const v of mid.order) {
      if (!tree.len[v] || v === a) continue;
      const total = tree.len[a] + mid.len[v] + tree.len[v];
      const err = Math.abs(total - L) / L;
      if (err > 0.08) continue;
      const s = (tree.cost[a] + mid.cost[v] + tree.cost[v]) / total + (common[v] / L) * 8 + err * 5;
      const br = bearing(g, start, v);
      const near = top.findIndex((t) => angleGap(t.br, br) < 0.35);
      if (near >= 0) {
        if (s < top[near].s) top[near] = { b: v, s, br };
      } else if (top.length < 4) top.push({ b: v, s, br });
      else {
        const w = top.reduce((m, t, i) => (t.s > top[m].s ? i : m), 0);
        if (s < top[w].s) top[w] = { b: v, s, br };
      }
    }
    for (const t of top) drafts.push({ a, b: t.b, second: pathTo(g, mid, t.b), s: t.s });
    onStep((0.7 * (idx + 1)) / seeds.length);
  });

  drafts.sort((x, y) => x.s - y.s);
  const routes: Route[] = [];
  const keep = drafts.slice(0, 26);
  keep.forEach((d, idx) => {
    const first = pathTo(g, tree, d.a);
    const plain = trimSpurs([...first, ...d.second, ...flip(pathTo(g, tree, d.b))]);
    if (plain.length > 2) routes.push(describe(g, plain, "loop"));
    if (idx < 10) {
      // חזרה חדשה, שמתרחקת מכל מה שכבר רצו בו
      const used = g.addParallel(new Set([...first, ...d.second].map((s) => s.e)));
      const back = dijkstra(g, d.b, costs, L * 0.6, used, start);
      if (Number.isFinite(back.cost[start])) {
        const alt = trimSpurs([...first, ...d.second, ...pathTo(g, back, start)]);
        if (alt.length > 2) routes.push(describe(g, alt, "loop"));
      }
    }
    onStep(0.7 + (0.3 * (idx + 1)) / keep.length);
  });
  return routes.filter((r) => r.busy <= MAX_BUSY && r.repeated / r.length < MAX_REPEAT && Math.abs(r.length - L) / L <= MAX_ERR);
}

function outbacks(g: Graph, start: number, req: Request, costs: Float64Array): Route[] {
  const half = req.km * 500;
  const tree = dijkstra(g, start, costs, half + 4000);
  // נתונים מצטברים לאורך העץ, כדי לדרג אלפי נקודות סיבוב בלי לבנות כל מסלול
  const good = new Float64Array(g.n);
  const mark = new Float64Array(g.n);
  const up = new Float64Array(g.n);
  const cand: { v: number; e: number; part: number; s: number; br: number }[] = [];
  for (const v of tree.order) {
    const e = tree.via[v];
    if (e < 0) continue;
    const u = other(g, e, v);
    const trail = g.kind[e] <= KIND.TRACK ? g.len[e] : g.kind[e] === KIND.BUSY ? -3 * g.len[e] : 0;
    good[v] = good[u] + trail;
    mark[v] = mark[u] + (g.colour[e] ? g.len[e] : 0);
    up[v] = up[u] + g.up[e] + g.dn[e];
    if (tree.len[u] < half && tree.len[v] >= half) {
      const mPerKm = up[v] / (tree.len[v] / 500) / 2;
      const s = (1 - good[v] / tree.len[v]) * 1.6 + (1 - mark[v] / tree.len[v]) * 1.2 + climbMiss(req.climb, mPerKm) * 1.1;
      cand.push({ v, e, part: (half - tree.len[u]) / g.len[e], s, br: bearing(g, start, v) });
    }
  }
  cand.sort((a, b) => a.s - b.s);
  const picked: typeof cand = [];
  for (const c of cand) {
    if (picked.length >= 24) break;
    if (picked.filter((p) => angleGap(p.br, c.br) < 0.25).length < 3) picked.push(c);
  }
  const routes = picked.map((c) => {
    const go = pathTo(g, tree, c.v);
    const last = go[go.length - 1];
    last.part = c.part;
    // חוזרים על אותם צעדים. את הקטע החלקי בונים כסיבוב באמצע הדרך: ראו mirror
    return mirror(describe(g, go, "outback"));
  });
  return routes.filter((r) => r.busy <= MAX_BUSY);
}

/** משלים הלוך להלוך־חזור מדויק, מאותו קו בדיוק. */
function mirror(r: Route): Route {
  const L = r.length;
  const back = r.line.slice(0, -1).reverse().map(([x, y, z, d]) => [x, y, z, 2 * L - d] as [number, number, number, number]);
  const prof = r.profile.slice(0, -1).reverse().map(([d, z]) => [Math.round(2 * L - d), z] as [number, number]);
  const climb = r.up + r.down;
  const off = [...r.off, ...r.off.map(([a, b]) => [2 * L - b, 2 * L - a] as [number, number]).reverse()];
  // קטע שמגיע עד נקודת הסיבוב ממשיך ישר לדרך חזרה
  const n = r.off.length;
  if (n && off[n][0] - off[n - 1][1] < 1) off.splice(n - 1, 2, [off[n - 1][0], off[n][1]]);
  const colours: Record<number, number> = {};
  for (const k of Object.keys(r.colours)) colours[Number(k)] = r.colours[Number(k)] * 2;
  return {
    ...r,
    line: [...r.line, ...back],
    profile: [...r.profile, ...prof],
    length: 2 * L,
    up: climb,
    down: climb,
    trail: 2 * r.trail,
    paved: 2 * r.paved,
    street: 2 * r.street,
    busy: 2 * r.busy,
    marked: 2 * r.marked,
    off,
    colours,
    tech: 2 * r.tech,
    techAt: [...r.techAt, ...r.techAt.map(([a, b]) => [2 * L - b, 2 * L - a] as [number, number]).reverse()],
    crossings: [...r.crossings, ...r.crossings.map((c) => ({ ...c, at: 2 * L - c.at })).reverse()],
    repeated: L,
  };
}

/**
 * מסלול שעובר בנקודות לפי הסדר. משמש להשוואה מול מסלולים שפורסמו (scripts/trail-map/climb.ts).
 * marked: כמה להעדיף שביל מסומן. fresh: לחזור בדרך אחרת כשיש.
 */
export function through(g: Graph, pts: [lon: number, lat: number][], marked = 1, fresh = false): { route: Route; snap: number } | null {
  const nodes = pts.map(([lon, lat]) => g.snap(Math.round(lon * 1e5), Math.round(lat * 1e5), 3000, 400));
  const costs = Float64Array.from(g.len, (l, e) => l * (g.colour[e] ? marked : 1) * (g.kind[e] <= KIND.TRACK || g.kind[e] === KIND.STEPS ? 1 : 1.3));
  const steps: Step[] = [];
  const used = new Set<number>();
  for (let i = 1; i < nodes.length; i++) {
    const [a, b] = [nodes[i - 1], nodes[i]];
    if (!a || !b) return null;
    if (a.node === b.node) continue;
    const t = dijkstra(g, a.node, costs, 30000, fresh ? used : undefined, b.node);
    if (!Number.isFinite(t.cost[b.node])) return null;
    const leg = pathTo(g, t, b.node);
    for (const s of leg) used.add(s.e);
    steps.push(...leg);
  }
  const route = trimSpurs(steps);
  return route.length ? { route: describe(g, route, "loop"), snap: Math.max(...nodes.map((n) => n!.dist)) } : null;
}

/** הדרך הטובה ביותר בין שני צמתים, עד maxLen מטר. לספריית המסלולים: עקיפה קצרה של קטע שאסור לעבור בו. */
export function connect(g: Graph, a: number, b: number, maxLen: number, costs: Float64Array): Step[] | null {
  if (a === b) return [];
  const t = dijkstra(g, a, costs, maxLen, undefined, b);
  return Number.isFinite(t.cost[b]) ? pathTo(g, t, b) : null;
}

/** הרדיוס שצריך לטעון סביב ההתחלה, במטרים. */
export const radiusFor = (km: number, shape: Shape) => (shape === "loop" ? km * 1000 * 0.4 : km * 500) + 600;

export function generate(
  g: Graph,
  req: Request,
  onStep: (f: number) => void = () => {},
): { routes: Route[]; startDist: number } | { fail: Failure } {
  const x = Math.round(req.lon * 1e5);
  const y = Math.round(req.lat * 1e5);
  const snap = g.snap(x, y, req.km * 1000 * 1.2, MAX_SNAP);
  if (!snap) return { fail: g.snap(x, y, 0, MAX_SNAP) ? "small-network" : "no-trail-near" };
  const search = (costs: Float64Array, a: number, b: number) =>
    req.shape === "loop" ? loops(g, snap.node, req, costs, (f) => onStep(a + (b - a) * f)) : outbacks(g, snap.node, req, costs);
  const all = search(edgeCosts(g, req.climb), 0, 0.6);
  let routes = pickDiverse(g, all, req, 6);
  // הטיפוס לא יצא כמו שביקשו: חיפוש שני, שמחפש במפורש מסלול שטוח יותר או הררי יותר
  const perKm = routes.length ? routes[0].up / (routes[0].length / 1000) : 0;
  const [lo, hi] = CLIMB_RANGE[req.climb];
  if (routes.length && (perKm < lo || perKm > hi)) {
    all.push(...search(edgeCosts(g, req.climb, perKm > hi ? -1 : 1), 0.6, 1));
    routes = climbFirst(g, pickDiverse(g, all, req, 6), all, req);
  }
  if (!routes.length) return { fail: "no-route" };
  return { routes, startDist: snap.dist };
}

export interface Option {
  /** המרחק שמבקשים, והאורך של המסלול שיוצא ממנו במטרים. מבקשים 19 ומקבלים 17.4: לכן מציגים את האורך. */
  km: number;
  length: number;
  shape: Shape;
}

/**
 * לא נמצא מסלול: המרחק הארוך ביותר שכן אפשר מאותה נקודה, בכל אחת מהצורות.
 * graphOf בונה את הרשת בדיוק כמו בבקשה רגילה, ולכן לחיצה על ההצעה תמיד מוצאת מסלול.
 */
export async function longest(graphOf: (r: Request) => Promise<Graph>, req: Request, onStep: () => void = () => {}): Promise<Option[]> {
  const out: Option[] = [];
  const until = Date.now() + 12000;
  for (const shape of [req.shape, req.shape === "loop" ? "outback" : "loop"] as Shape[]) {
    let km = shape === req.shape ? req.km - 1 : req.km;
    for (; km >= 3 && Date.now() < until; km -= km > 50 ? 10 : km > 24 ? 5 : km > 14 ? 2 : 1) {
      onStep();
      const r = { ...req, km, shape };
      const got = generate(await graphOf(r), r);
      if ("routes" in got) {
        out.push({ km, shape, length: got.routes[0].length });
        break;
      }
    }
  }
  return out;
}
