// קובץ GPX דליל (נקודה כל 100 עד 300 מטר): הקו הישר בין הנקודות לא עובר על השביל, ולכן track.ts לא מתאים לו.
// כאן הנקודות הן רק רמז: מחפשים את הדרך ברשת שלנו שעוברת ליד כולן לפי הסדר, והקו שיוצא הוא הקו של המפה.
//   node scripts/trail-map/sparse.ts <תיקיית הרשת> <תיקיית GPX> <תיקיית פלט> [out.json]
// הפלט הוא GPX צפוף, הקלט של tracks.py. איפה שאין דרך ברשת נשאר קו ישר, ו-tracks.py מסמן אותו.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Graph, M_LAT, mLon } from "../../src/lib/trail/graph.ts";
import type { Step } from "../../src/lib/trail/metrics.ts";
import { decodeTile, KIND, placeTile, type Tile } from "../../src/lib/trail/tiles.ts";

const REACH = 45; // מטר. דרך רחוקה מזה מהנקודה היא דרך אחרת
const NEAR = 12;
const KEEP = 8;
const MIN_STEP = 40; // נקודות צפופות מזה הן רעש
const MISS = 25; // מחיר של קטע בלי דרך

type P = [number, number];
interface Cand { e: number; o: number; d: number; cost: number; from: number; way: number; via: Step[]; v0: number; v1: number }

export function sparse(g: Graph, pts: P[]): { line: P[]; length: number; gaps: number; /** חלק השביל ודרך העפר */ trail: number; /** מטרים לאורך כביש ראשי */ busy: number } {
  const kx = mLon(pts[0][1]);
  const at: P[] = [];
  pts.forEach(([x, y], i) => {
    const p: P = [x * kx, y * M_LAT];
    const z = at.at(-1);
    if (!z || i === pts.length - 1 || Math.hypot(p[0] - z[0], p[1] - z[1]) > MIN_STEP) at.push(p);
  });
  // קטעי הרשת בתאים של 100 מטר
  const C = 100;
  const grid = new Map<string, Set<number>>();
  const wanted = new Set<string>();
  for (const [x, y] of at) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) wanted.add(`${Math.floor(x / C) + u},${Math.floor(y / C) + v}`);
  const geo = new Map<number, { X: number[]; Y: number[]; S: number[] }>();
  const shape = (e: number) => {
    let r = geo.get(e);
    if (!r) {
      const p = g.points(e);
      r = { X: p.xs.map((x) => x * kx), Y: p.ys.map((y) => y * M_LAT), S: [0] };
      for (let k = 1; k < r.X.length; k++) r.S.push(r.S[k - 1] + Math.hypot(r.X[k] - r.X[k - 1], r.Y[k] - r.Y[k - 1]));
      geo.set(e, r);
    }
    return r;
  };
  for (let e = 0; e < g.ea.length; e++) {
    if (g.isDead(e)) continue;
    const { X, Y } = shape(e);
    for (let k = 1; k < X.length; k++) {
      const n = Math.max(1, Math.ceil(Math.hypot(X[k] - X[k - 1], Y[k] - Y[k - 1]) / 40));
      for (let q = 0; q <= n; q++) {
        const key = `${Math.floor((X[k - 1] + ((X[k] - X[k - 1]) * q) / n) / C)},${Math.floor((Y[k - 1] + ((Y[k] - Y[k - 1]) * q) / n) / C)}`;
        if (wanted.has(key)) (grid.get(key) ?? grid.set(key, new Set()).get(key)!).add(e);
      }
    }
  }
  const size = (e: number) => shape(e).S.at(-1)!;
  const candidates = ([x, y]: P): Cand[] => {
    const seen = new Set<number>();
    const out: Cand[] = [];
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const e of grid.get(`${Math.floor(x / C) + u},${Math.floor(y / C) + v}`) ?? []) {
      if (seen.has(e)) continue;
      seen.add(e);
      const { X, Y, S } = shape(e);
      let best = REACH;
      let o = -1;
      for (let k = 1; k < X.length; k++) {
        const [dx, dy] = [X[k] - X[k - 1], Y[k] - Y[k - 1]];
        const l2 = dx * dx + dy * dy;
        const t = l2 ? Math.min(1, Math.max(0, ((x - X[k - 1]) * dx + (y - Y[k - 1]) * dy) / l2)) : 0;
        const d = Math.hypot(X[k - 1] + t * dx - x, Y[k - 1] + t * dy - y);
        if (d < best) [best, o] = [d, S[k - 1] + t * Math.sqrt(l2)];
      }
      if (o >= 0) out.push({ e, o, d: best, cost: Infinity, from: -1, way: 0, via: [], v0: -1, v1: -1 });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, KEEP);
  };
  const spread = (c: Cand, limit: number) => {
    const dist = new Map<number, number>([[g.ea[c.e], c.o]]);
    const back = new Map<number, Step>();
    const rest = size(c.e) - c.o;
    if (rest < (dist.get(g.eb[c.e]) ?? Infinity)) dist.set(g.eb[c.e], rest);
    const open = new Set(dist.keys());
    while (open.size) {
      let v = -1;
      for (const w of open) if (v < 0 || dist.get(w)! < dist.get(v)!) v = w;
      open.delete(v);
      const dv = dist.get(v)!;
      if (dv > limit) break;
      for (let k = g.head[v]; k < g.head[v + 1]; k++) {
        const e = g.adjE[k];
        const rev = g.eb[e] === v;
        const w = rev ? g.ea[e] : g.eb[e];
        const dw = dv + g.len[e];
        if (dw > limit || dw >= (dist.get(w) ?? Infinity)) continue;
        dist.set(w, dw);
        back.set(w, { e, rev });
        open.add(w);
      }
    }
    return { dist, back };
  };
  const T: Cand[][] = [];
  let lost = 0;
  const rows: P[] = [];
  at.forEach((p, i) => {
    const now = candidates(p);
    if (!now.length) return void lost++;
    const prev = T.at(-1);
    if (!prev) now.forEach((c) => (c.cost = (c.d * c.d) / (2 * NEAR * NEAR)));
    else {
      const q = rows.at(-1)!;
      const step = Math.hypot(p[0] - q[0], p[1] - q[1]);
      prev.forEach((a, j) => {
        const net = spread(a, step * 1.8 + 250);
        for (const c of now) {
          let way = a.e === c.e ? Math.abs(a.o - c.o) : Infinity;
          let v1 = -1;
          for (const [v, r] of [[g.ea[c.e], c.o], [g.eb[c.e], size(c.e) - c.o]] as const) {
            const d = (net.dist.get(v) ?? Infinity) + r;
            if (d < way - 1e-6) [way, v1] = [d, v];
          }
          const emit = (c.d * c.d) / (2 * NEAR * NEAR);
          // הנקודות על השביל, והוא ארוך מהקו הישר ביניהן. עודף של עד 15% הוא רגיל
          const move = way === Infinity ? MISS + step / 40 : Math.max(0, way - step * 1.15) / 25;
          const cost = a.cost + move + emit;
          if (cost >= c.cost) continue;
          [c.cost, c.from, c.way, c.v1, c.v0, c.via] = [cost, j, way, v1, -1, []];
          if (v1 >= 0) {
            let v = v1;
            for (let s = net.back.get(v); s; s = net.back.get(v)) {
              c.via.push(s);
              v = s.rev ? g.eb[s.e] : g.ea[s.e];
            }
            c.via.reverse();
            c.v0 = v;
          }
        }
      });
    }
    T.push(now);
    rows.push(p);
  });
  if (T.length < 2) return { line: [], length: 0, gaps: 1, trail: 0, busy: 0 };
  const path: Cand[] = [];
  let j = T.at(-1)!.reduce((b, c, k, a) => (c.cost < a[b].cost ? k : b), 0);
  for (let i = T.length - 1; i >= 0; i--) {
    path.push(T[i][j]);
    j = T[i][j].from;
  }
  path.reverse();
  const line: P[] = [];
  const push = (x: number, y: number) => { const z = line.at(-1); if (!z || Math.hypot(z[0] - x, z[1] - y) > 0.5) line.push([x, y]); };
  /** חלק מקטע, בין שני מרחקים מתחילתו */
  const cut = (e: number, a: number, b: number) => {
    const { X, Y, S } = shape(e);
    const pt = (o: number) => { let k = 1; while (k < S.length - 1 && S[k] < o) k++; const f = S[k] > S[k - 1] ? Math.min(1, Math.max(0, (o - S[k - 1]) / (S[k] - S[k - 1]))) : 0; push(X[k - 1] + (X[k] - X[k - 1]) * f, Y[k - 1] + (Y[k] - Y[k - 1]) * f); };
    pt(a);
    if (a < b) S.forEach((s, k) => s > a && s < b && push(X[k], Y[k]));
    else for (let k = S.length - 1; k >= 0; k--) if (S[k] < a && S[k] > b) push(X[k], Y[k]);
    pt(b);
  };
  let miss = 0;
  // המעברים על קטעי הרשת: [קטע, ממטר, עד מטר]. קודם מאחדים המשך באותו כיוון, ורק אז מחפשים פנייה לאחור
  type Move = [e: number, a: number, b: number];
  const moves: Move[] = [];
  const go = (e: number, a: number, b: number) => {
    const z = moves.at(-1);
    if (Math.abs(a - b) < 0.01) return;
    if (z && z[0] === e && Math.abs(z[2] - a) < 0.01 && z[2] > z[1] === b > a) z[2] = b;
    else moves.push([e, a, b]);
  };
  path.forEach((c, i) => {
    if (!i) return;
    const a = path[i - 1];
    if (c.way === Infinity) return void (miss += Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]));
    if (c.v1 < 0) return go(c.e, a.o, c.o);
    go(a.e, a.o, c.v0 === g.ea[a.e] && (c.v0 !== g.eb[a.e] || a.o < size(a.e) / 2) ? 0 : size(a.e));
    for (const s of c.via) go(s.e, s.rev ? size(s.e) : 0, s.rev ? 0 : size(s.e));
    go(c.e, c.v1 === g.ea[c.e] && (c.v1 !== g.eb[c.e] || c.o < size(c.e) / 2) ? 0 : size(c.e), c.o);
  });
  // פנייה לאחור אחרי פחות מ-60 מטר היא רעש של הנקודה. חזרה ארוכה באותה דרך היא חלק מהמסלול ונשארת
  for (let i = 1; i < moves.length; i++) {
    const [x, y] = [moves[i - 1], moves[i]];
    if (x[0] !== y[0] || Math.abs(x[2] - y[1]) > 0.01 || Math.min(Math.abs(x[2] - x[1]), Math.abs(y[2] - y[1])) >= 60) continue;
    if (Math.abs(x[1] - y[2]) < 0.01) moves.splice(i - 1, 2);
    else moves.splice(i - 1, 2, [x[0], x[1], y[2]]);
    i = Math.max(0, i - 2);
  }
  const by = [0, 0, 0, 0, 0, 0, 0];
  for (const m of moves) {
    cut(...m);
    by[g.kind[m[0]]] += Math.abs(m[2] - m[1]);
  }
  let length = 0;
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return { line: line.map(([x, y]) => [x / kx / 1e5, y / M_LAT / 1e5]), length, gaps: miss / length + lost / at.length, trail: (by[KIND.PATH] + by[KIND.TRACK]) / length, busy: by[KIND.BUSY] };
}

if (process.argv[1]?.endsWith("sparse.ts")) {
  const [, , net, src, dst, out] = process.argv;
  const dir = pathToFileURL(`${net}/`);
  const index = JSON.parse(readFileSync(new URL("index.json", dir), "utf8")) as { tiles: string[]; tileSize: number };
  const has = new Set(index.tiles);
  const cache = new Map<string, Tile>();
  mkdirSync(dst, { recursive: true });
  const rows: Record<string, unknown>[] = [];
  for (const f of readdirSync(src).filter((x) => x.endsWith(".gpx")).sort()) {
    // רק קואורדינטות. הקובץ כבר עבר את read() של tracks.py
    const pts = [...readFileSync(`${src}/${f}`, "utf8").matchAll(/<(?:trkpt|rtept)\b([^>]*)>/g)].map((m) => [1e5 * +/\blon\s*=\s*["'](-?[\d.]+)/.exec(m[1])![1], 1e5 * +/\blat\s*=\s*["'](-?[\d.]+)/.exec(m[1])![1]] as P);
    const names = new Set<string>();
    for (const [x, y] of pts) for (const u of [-1500, 0, 1500]) for (const v of [-1500, 0, 1500]) {
      const n = `${Math.floor((x + u) / index.tileSize)}_${Math.floor((y + v) / index.tileSize)}`;
      if (has.has(n)) names.add(n);
    }
    if (!names.size) { rows.push({ id: f.slice(0, -4), km: 0, gaps: 1, trail: 0, busy: 0 }); continue; }
    if (cache.size > 200) cache.clear();
    const g = new Graph([...names].map((n) => {
      if (!cache.has(n)) {
        const b = readFileSync(new URL(`${n}.bin`, dir));
        cache.set(n, placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize));
      }
      return cache.get(n)!;
    }));
    const r = sparse(g, pts);
    rows.push({ id: f.slice(0, -4), km: Math.round(r.length / 10) / 100, gaps: Math.round(1000 * r.gaps) / 1000, trail: Math.round(100 * r.trail), busy: Math.round(r.busy) });
    if (r.line.length > 1) writeFileSync(`${dst}/${f}`, `<gpx>${r.line.map(([x, y]) => `<trkpt lat="${y.toFixed(6)}" lon="${x.toFixed(6)}"></trkpt>`).join("\n")}</gpx>`);
  }
  if (out) writeFileSync(out, JSON.stringify(rows));
  console.log(rows.length, "files");
}
