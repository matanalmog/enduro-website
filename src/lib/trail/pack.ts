// המסלול כפי שהוא נשמר בקובץ של ספריית המסלולים: public/trail-data/<אזור>/routes/<מזהה>.json. נכתב ב-scripts/trail-map/library.ts.
import type { Route } from "./metrics.ts";
import type { Stop } from "./water.ts";

/** מה שהמפה, הפרופיל והקובץ לשעון צריכים. שאר הנתונים כבר כתובים בדף. */
export type Shown = Pick<Route, "line" | "profile" | "length" | "up" | "down" | "minEle" | "maxEle" | "shape" | "off" | "nomap" | "crossings" | "steep"> & { water?: Stop[]; /** בשטח אש: [ממטר, עד מטר] */ fire?: [number, number][] };
export interface Packed {
  /** הפרשים: קו אורך וקו רוחב ב-1e-5 מעלה, גובה בדצימטרים, מרחק בדצימטרים */
  p: number[];
  r: Omit<Shown, "line" | "profile">;
}

export function pack(r: Shown): Packed {
  const p: number[] = [];
  let q = [0, 0, 0, 0];
  for (const [lon, lat, z, d] of r.line) {
    const v = [Math.round(lon * 1e5), Math.round(lat * 1e5), Math.round(z * 10), Math.round(d * 10)];
    p.push(...v.map((x, i) => x - q[i]));
    q = v;
  }
  const m = Math.round;
  return {
    p,
    r: {
      length: m(r.length), up: m(r.up), down: m(r.down), minEle: m(r.minEle), maxEle: m(r.maxEle), shape: r.shape,
      off: r.off.map(([a, b]) => [m(a), m(b)]),
      ...(r.nomap?.length ? { nomap: r.nomap.map(([a, b]) => [m(a), m(b)] as [number, number]) } : {}),
      ...(r.fire?.length ? { fire: r.fire } : {}),
      crossings: r.crossings.map((c) => ({ ...c, at: m(c.at) })),
      steep: { pct: m(r.steep.pct), at: m(r.steep.at) },
      ...(r.water ? { water: r.water.map((s) => ({ ...s, at: m(s.at), dist: m(s.dist) })) } : {}),
    },
  };
}

export function unpack({ p, r }: Packed): Shown {
  const line: Shown["line"] = [];
  const q = [0, 0, 0, 0];
  for (let i = 0; i < p.length; i += 4) {
    for (let k = 0; k < 4; k++) q[k] += p[i + k];
    line.push([q[0] / 1e5, q[1] / 1e5, q[2] / 10, q[3] / 10]);
  }
  return { ...r, line, profile: line.map((x) => [x[3], x[2]]) };
}
