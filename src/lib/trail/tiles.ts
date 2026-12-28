// קריאת אריחי רשת השבילים שנוצרו ב-scripts/trail-map/build.py. הפורמט מתועד ב-scripts/trail-map/README.md.
// קואורדינטות: מספרים שלמים ביחידות של 1e-5 מעלה (כמטר).

export const KIND = { PATH: 0, TRACK: 1, PAVED: 2, STREET: 3, ROAD: 4, BUSY: 5, STEPS: 6 } as const;
/** סוג החצייה בצומת: כביש ראשי בלי מעבר מסומן, כביש ראשי במעבר, כביש מהיר במעבר, מסילה במעבר. */
export const CROSS = { NONE: 0, ROAD: 1, ROAD_MARKED: 2, MAJOR: 3, RAIL: 4 } as const;
export const ELE_STEP = 40;
export const UNIT = 1e-5;

export interface Tile {
  nx: Int32Array;
  ny: Int32Array;
  nz: Int16Array;
  cross: Uint8Array;
  a: Uint32Array;
  b: Uint32Array;
  kind: Uint8Array;
  colour: Uint8Array;
  /** שביל מצוקי או טכני לפי המפה */
  tech: Uint8Array;
  /** מספר השמורה בתוך reserves, או 0 */
  reserve: Uint16Array;
  len: Float32Array;
  /** תחילת הנקודות הפנימיות של קטע i ב-gx/gy, הסוף הוא gOff[i+1] */
  gOff: Uint32Array;
  gx: Int32Array;
  gy: Int32Array;
  zOff: Uint32Array;
  z: Int16Array;
  reserves: string[];
}

export function decodeTile(buf: ArrayBuffer): Tile {
  const u = new Uint8Array(buf);
  if (u[0] !== 69 || u[1] !== 84 || u[2] !== 82 || u[3] !== 50) throw new Error("bad tile");
  let p = 4;
  const uv = () => {
    let r = 0;
    let m = 1;
    let c: number;
    do {
      c = u[p++];
      r += (c & 127) * m;
      m *= 128;
    } while (c & 128);
    return r;
  };
  const sv = () => {
    const n = uv();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  };

  const N = uv();
  const E = uv();
  const R = uv();
  const td = new TextDecoder();
  const reserves: string[] = [];
  for (let i = 0; i < R; i++) {
    const l = uv();
    reserves.push(td.decode(u.subarray(p, p + l)));
    p += l;
  }

  // כאן הקואורדינטות יחסיות לפינת האריח, שנמצאת בשם הקובץ. ראו placeTile.
  const nx = new Int32Array(N);
  const ny = new Int32Array(N);
  const nz = new Int16Array(N);
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < N; i++) {
    nx[i] = x += sv();
    ny[i] = y += sv();
    nz[i] = z += sv();
  }

  const a = new Uint32Array(E);
  const b = new Uint32Array(E);
  const kind = new Uint8Array(E);
  const colour = new Uint8Array(E);
  const reserve = new Uint16Array(E);
  const len = new Float32Array(E);
  const gOff = new Uint32Array(E + 1);
  const zOff = new Uint32Array(E + 1);
  const gx: number[] = [];
  const gy: number[] = [];
  const zs: number[] = [];
  let pa = 0;
  for (let i = 0; i < E; i++) {
    pa += uv();
    a[i] = pa;
    b[i] = pa + sv();
    const f = u[p++];
    kind[i] = f & 7;
    colour[i] = (f >> 3) & 7;
    if (f & 64) reserve[i] = uv();
    const L = uv();
    len[i] = L;
    const n = uv();
    let qx = nx[pa];
    let qy = ny[pa];
    for (let k = 0; k < n; k++) {
      gx.push((qx += sv()));
      gy.push((qy += sv()));
    }
    gOff[i + 1] = gx.length;
    if (!(f & 128)) {
      // גשר או מנהרה (סיבית 128): אין דגימות, הגובה נמתח בקו ישר בין הקצוות
      const m = Math.max(1, Math.round(L / ELE_STEP)) - 1;
      let q = nz[pa];
      for (let k = 0; k < m; k++) zs.push((q += sv()));
    }
    zOff[i + 1] = zs.length;
  }
  const cross = new Uint8Array(N);
  for (let i = uv(), k = 0; i > 0; i--) {
    k += uv();
    cross[k] = u[p++];
  }
  const tech = new Uint8Array(E);
  for (let i = uv(), k = 0; i > 0; i--) tech[(k += uv())] = 1;
  // הקורא והכותב חייבים להסכים על כל בית. אי-התאמה בלי הבדיקה הזאת נותנת גבהים שגויים בשקט.
  if (p !== u.length) throw new Error("tile length mismatch");
  return {
    nx, ny, nz, cross, a, b, kind, colour, tech, reserve, len, gOff, zOff, reserves,
    gx: Int32Array.from(gx), gy: Int32Array.from(gy), z: Int16Array.from(zs),
  };
}

/** מזיז את האריח לקואורדינטות מוחלטות לפי השם שלו (tx_ty). */
export function placeTile(t: Tile, name: string, tileSize: number): Tile {
  const [tx, ty] = name.split("_").map(Number);
  const ox = tx * tileSize;
  const oy = ty * tileSize;
  for (let i = 0; i < t.nx.length; i++) {
    t.nx[i] += ox;
    t.ny[i] += oy;
  }
  for (let i = 0; i < t.gx.length; i++) {
    t.gx[i] += ox;
    t.gy[i] += oy;
  }
  return t;
}
