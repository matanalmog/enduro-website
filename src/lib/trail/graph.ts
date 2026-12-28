// איחוד אריחים לגרף אחד, והצמדת נקודת ההתחלה לשביל הקרוב.
import { ELE_STEP, KIND, type Tile } from "./tiles.ts";

export const M_LAT = 1.109; // מטרים ליחידה של 1e-5 מעלה, לאורך קו האורך
export const mLon = (y: number) => 1.1132 * Math.cos((y * Math.PI) / 1.8e7);

const CELL = 20; // יחידות של כמטר
const BUCKETS = 1 << 17;
const cellKey = (cx: number, cy: number) => (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) | 0;

export interface Edge {
  tile: Tile;
  i: number;
}

/** קטע שנחתך בנקודת ההתחלה: נקודות וגבהים משלו, במקום ההפניה לאריח. */
interface Cut {
  xs: number[];
  ys: number[];
  zs: number[]; // דגימות גובה במרווחים שווים, כולל הקצוות
}

export class Graph {
  n = 0;
  x: number[] = [];
  y: number[] = [];
  z: number[] = [];
  cross: number[] = [];
  ea: number[] = [];
  eb: number[] = [];
  len: number[] = [];
  up: number[] = []; // עלייה מ-a ל-b
  dn: number[] = [];
  kind: number[] = [];
  colour: number[] = [];
  tech: number[] = [];
  reserve: string[] = [];
  private ref: Edge[] = [];
  private cuts = new Map<number, Cut>();
  private dead = new Set<number>();
  head!: Int32Array;
  adjE!: Int32Array;
  comp!: Int32Array;
  compLen!: Float64Array;

  constructor(tiles: Tile[]) {
    const ids = new Map<number, number>();
    for (const t of tiles) {
      const map = new Int32Array(t.nx.length);
      for (let i = 0; i < t.nx.length; i++) {
        const key = t.ny[i] * 4e7 + t.nx[i];
        let id = ids.get(key);
        if (id === undefined) {
          id = this.addNode(t.nx[i], t.ny[i], t.nz[i]);
          ids.set(key, id);
        }
        if (t.cross[i]) this.cross[id] = Math.max(this.cross[id], t.cross[i]);
        map[i] = id;
      }
      for (let i = 0; i < t.a.length; i++) {
        this.ea.push(map[t.a[i]]);
        this.eb.push(map[t.b[i]]);
        this.len.push(t.len[i]);
        this.kind.push(t.kind[i]);
        this.colour.push(t.colour[i]);
        this.tech.push(t.tech[i]);
        this.reserve.push(t.reserve[i] ? t.reserves[t.reserve[i] - 1] : "");
        this.ref.push({ tile: t, i });
        const [u, d] = climb(this.profile(this.ea.length - 1));
        this.up.push(u);
        this.dn.push(d);
      }
    }
    this.index();
  }

  addNode(x: number, y: number, z: number) {
    this.x.push(x);
    this.y.push(y);
    this.z.push(z);
    this.cross.push(0);
    return this.n++;
  }

  /** נקודות הקטע מ-a ל-b, כולל הקצוות. */
  points(e: number): { xs: number[]; ys: number[] } {
    const c = this.cuts.get(e);
    if (c) return c;
    const { tile: t, i } = this.ref[e];
    const xs = [this.x[this.ea[e]]];
    const ys = [this.y[this.ea[e]]];
    for (let k = t.gOff[i]; k < t.gOff[i + 1]; k++) {
      xs.push(t.gx[k]);
      ys.push(t.gy[k]);
    }
    xs.push(this.x[this.eb[e]]);
    ys.push(this.y[this.eb[e]]);
    return { xs, ys };
  }

  /** קטע שפוצל בנקודת התחלה, ושני חלקיו באו במקומו. */
  isDead(e: number): boolean {
    return this.dead.has(e);
  }

  /** גבהים במרווחים שווים לאורך הקטע, כולל הקצוות. */
  profile(e: number): number[] {
    const c = this.cuts.get(e);
    if (c) return c.zs;
    const { tile: t, i } = this.ref[e];
    const zs = [this.z[this.ea[e]]];
    for (let k = t.zOff[i]; k < t.zOff[i + 1]; k++) zs.push(t.z[k]);
    zs.push(this.z[this.eb[e]]);
    return zs;
  }

  // ---------- קטעים מקבילים ----------
  private cellHead?: Int32Array;
  private cellKey!: Int32Array;
  private cellEdge!: Int32Array;
  private cellsOf!: Uint16Array;

  /** התאים (כ-20 מטר) שקטע עובר בהם. */
  private cells(e: number, visit: (cx: number, cy: number) => void) {
    const { xs, ys } = this.points(e);
    for (let k = 1; k < xs.length; k++) {
      const dx = xs[k] - xs[k - 1];
      const dy = ys[k] - ys[k - 1];
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / CELL));
      for (let i = 0; i < n; i++) visit(Math.floor((xs[k - 1] + (dx * i) / n) / CELL), Math.floor((ys[k - 1] + (dy * i) / n) / CELL));
    }
  }

  /** מוסיף ל-set את הקטעים שרצים צמוד אליו, כמו מדרכה ליד שביל אופניים. מבחינת הרץ זו אותה דרך. */
  addParallel(set: Set<number>): Set<number> {
    const E = this.ea.length;
    if (!this.cellHead) {
      const keys: number[] = [];
      const edges: number[] = [];
      this.cellsOf = new Uint16Array(E + 16);
      for (let e = 0; e < E; e++) {
        if (this.dead.has(e)) continue;
        this.cells(e, (cx, cy) => {
          keys.push(cellKey(cx, cy));
          edges.push(e);
          if (this.cellsOf[e] < 65535) this.cellsOf[e]++;
        });
      }
      const head = new Int32Array(BUCKETS + 1);
      for (const k of keys) head[(k & (BUCKETS - 1)) + 1]++;
      for (let i = 0; i < BUCKETS; i++) head[i + 1] += head[i];
      const at = head.slice();
      this.cellKey = new Int32Array(keys.length);
      this.cellEdge = new Int32Array(keys.length);
      for (let i = 0; i < keys.length; i++) {
        const j = at[keys[i] & (BUCKETS - 1)]++;
        this.cellKey[j] = keys[i];
        this.cellEdge[j] = edges[i];
      }
      this.cellHead = head;
    }
    const marked = new Set<number>();
    for (const e of set) {
      this.cells(e, (cx, cy) => {
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) marked.add(cellKey(cx + i, cy + j));
      });
    }
    const hits = new Map<number, number>();
    for (const k of marked) {
      const b = k & (BUCKETS - 1);
      for (let i = this.cellHead[b]; i < this.cellHead[b + 1]; i++) {
        if (this.cellKey[i] === k) hits.set(this.cellEdge[i], (hits.get(this.cellEdge[i]) ?? 0) + 1);
      }
    }
    const out = new Set(set);
    for (const [e, h] of hits) if (h >= 3 && h >= 0.7 * this.cellsOf[e]) out.add(e);
    return out;
  }

  private index() {
    const E = this.ea.length;
    const deg = new Int32Array(this.n + 1);
    for (let e = 0; e < E; e++) {
      if (this.dead.has(e)) continue;
      deg[this.ea[e]]++;
      deg[this.eb[e]]++;
    }
    this.head = new Int32Array(this.n + 1);
    for (let i = 0; i < this.n; i++) this.head[i + 1] = this.head[i] + deg[i];
    const at = this.head.slice();
    this.adjE = new Int32Array(this.head[this.n]);
    for (let e = 0; e < E; e++) {
      if (this.dead.has(e)) continue;
      this.adjE[at[this.ea[e]]++] = e;
      this.adjE[at[this.eb[e]]++] = e;
    }
    // רכיבים מחוברים, כדי לא להצמיד את ההתחלה לשביל מנותק
    const parent = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) parent[i] = i;
    const find = (v: number) => {
      while (parent[v] !== v) v = parent[v] = parent[parent[v]];
      return v;
    };
    for (let e = 0; e < E; e++) {
      if (this.dead.has(e)) continue;
      const a = find(this.ea[e]);
      const b = find(this.eb[e]);
      if (a !== b) parent[a] = b;
    }
    this.comp = new Int32Array(this.n);
    this.compLen = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) this.comp[i] = find(i);
    for (let e = 0; e < E; e++) if (!this.dead.has(e)) this.compLen[this.comp[this.ea[e]]] += this.len[e];
  }

  /**
   * מוצא את הנקודה הקרובה על רשת שיש בה מספיק שבילים, מפצל שם את הקטע ומחזיר את הצומת החדש.
   * null אם אין רשת מתאימה ברדיוס maxM.
   */
  snap(x: number, y: number, minNetwork: number, maxM: number): { node: number; dist: number } | null {
    const kx = mLon(y);
    const best = new Map<number, { d: number; e: number; seg: number; t: number }>();
    const rx = maxM / kx;
    const ry = maxM / M_LAT;
    for (let e = 0; e < this.ea.length; e++) {
      if (this.kind[e] === KIND.BUSY) continue;
      // סינון גס לפי הקצוות והאורך
      const reach = this.len[e];
      if (Math.abs(this.x[this.ea[e]] - x) > rx + reach || Math.abs(this.y[this.ea[e]] - y) > ry + reach) continue;
      const c = this.comp[this.ea[e]];
      if (this.compLen[c] < minNetwork) continue;
      const { xs, ys } = this.points(e);
      for (let k = 1; k < xs.length; k++) {
        const ax = (xs[k - 1] - x) * kx;
        const ay = (ys[k - 1] - y) * M_LAT;
        const dx = (xs[k] - xs[k - 1]) * kx;
        const dy = (ys[k] - ys[k - 1]) * M_LAT;
        const l2 = dx * dx + dy * dy;
        const t = l2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        const b = best.get(c);
        if (d <= maxM && (!b || d < b.d)) best.set(c, { d, e, seg: k, t });
      }
    }
    // הקרוב ביותר, אלא אם יש קרוב כמעט כמוהו ברשת גדולה בהרבה
    let pick: { d: number; e: number; seg: number; t: number } | null = null;
    let pickLen = 0;
    for (const [c, b] of best) {
      const L = this.compLen[c];
      if (!pick || (b.d < pick.d && L * 4 > pickLen) || (b.d < pick.d + 150 && L > pickLen * 4)) {
        pick = b;
        pickLen = L;
      }
    }
    if (!pick) return null;
    return { node: this.split(pick.e, pick.seg, pick.t), dist: pick.d };
  }

  /** מפצל קטע במרחק נתון מתחילתו ומחזיר את הצומת. קרוב מ-15 מטר לקצה: מחזיר את הקצה. */
  splitAt(e: number, metres: number): number {
    const { xs, ys } = this.points(e);
    const kx = mLon(ys[0]);
    let s = 0;
    for (let k = 1; k < xs.length; k++) {
      const d = Math.hypot((xs[k] - xs[k - 1]) * kx, (ys[k] - ys[k - 1]) * M_LAT);
      if (s + d >= metres || k === xs.length - 1) return this.split(e, k, d ? Math.min(1, Math.max(0, (metres - s) / d)) : 0);
      s += d;
    }
    return this.ea[e];
  }

  /** קטעים שאין להם דרך במפה. קיימים רק במסלול שהגיע מקובץ, ונוספים ב-scripts/trail-map/library.ts */
  nomap = new Set<number>();
  /** xs, ys כוללים את שני הצמתים. zs: גבהים במרווחים שווים, כולל הקצוות */
  addPath(a: number, b: number, xs: number[], ys: number[], zs: number[]): number {
    const id = this.ea.length;
    this.ea.push(a);
    this.eb.push(b);
    let len = 0;
    for (let k = 1; k < xs.length; k++) len += Math.hypot((xs[k] - xs[k - 1]) * mLon(ys[0]), (ys[k] - ys[k - 1]) * M_LAT);
    this.len.push(len);
    this.kind.push(KIND.PATH);
    this.colour.push(0);
    this.tech.push(0);
    this.reserve.push("");
    this.ref.push(this.ref[0]);
    this.cuts.set(id, { xs, ys, zs });
    const [u, d] = climb(zs);
    this.up.push(u);
    this.dn.push(d);
    this.nomap.add(id);
    this.cellHead = undefined;
    this.index();
    return id;
  }

  private split(e: number, seg: number, t: number): number {
    const { xs, ys } = this.points(e);
    const zs = this.profile(e);
    const px = Math.round(xs[seg - 1] + t * (xs[seg] - xs[seg - 1]));
    const py = Math.round(ys[seg - 1] + t * (ys[seg] - ys[seg - 1]));
    const kx = mLon(py);
    let before = 0;
    let total = 0;
    for (let k = 1; k < xs.length; k++) {
      const d = Math.hypot((xs[k] - xs[k - 1]) * kx, (ys[k] - ys[k - 1]) * M_LAT);
      if (k < seg) before += d;
      if (k === seg) before += d * t;
      total += d;
    }
    const f = total ? before / total : 0;
    if (f * this.len[e] < 15) return this.ea[e];
    if ((1 - f) * this.len[e] < 15) return this.eb[e];
    const zAt = (g: number) => {
      const q = g * (zs.length - 1);
      const i = Math.min(zs.length - 2, Math.floor(q));
      return zs[i] + (zs[i + 1] - zs[i]) * (q - i);
    };
    const node = this.addNode(px, py, zAt(f));
    const part = (from: number, to: number, a: number, b: number, X: number[], Y: number[]) => {
      const L = (to - from) * this.len[e];
      const m = Math.max(1, Math.round(L / ELE_STEP));
      const Z = Array.from({ length: m + 1 }, (_, i) => zAt(from + ((to - from) * i) / m));
      const id = this.ea.length;
      this.ea.push(a);
      this.eb.push(b);
      this.len.push(L);
      this.kind.push(this.kind[e]);
      this.colour.push(this.colour[e]);
      this.tech.push(this.tech[e]);
      this.reserve.push(this.reserve[e]);
      this.ref.push(this.ref[e]);
      this.cuts.set(id, { xs: X, ys: Y, zs: Z });
      const [u, d] = climb(Z);
      this.up.push(u);
      this.dn.push(d);
    };
    part(0, f, this.ea[e], node, [...xs.slice(0, seg), px], [...ys.slice(0, seg), py]);
    part(f, 1, node, this.eb[e], [px, ...xs.slice(seg)], [py, ...ys.slice(seg)]);
    this.dead.add(e);
    this.cellHead = undefined;
    this.index();
    return node;
  }
}

/** עלייה וירידה גסות של קטע, לשימוש בעלות הניתוב בלבד. הטיפוס שמוצג לגולש מחושב ב-metrics.ts. */
function climb(z: number[]): [number, number] {
  let u = 0;
  let d = 0;
  let ref = z[0];
  for (let i = 1; i < z.length; i++) {
    const last = i === z.length - 1;
    const v = z[i] - ref;
    if (Math.abs(v) >= 3 || last) {
      if (v > 0) u += v;
      else d -= v;
      ref = z[i];
    }
  }
  return [u, d];
}
