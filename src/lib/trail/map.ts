// המפה עצמה. נטענת רק כשהגולש פותח מפה, מחפש מקום או מבקש מסלול.
import { AttributionControl, Map as GlMap, Marker, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Route } from "./metrics.ts";
import { CROSS } from "./tiles.ts";
import { WATER, type Stop } from "./water.ts";

// ספק הרקע: OpenFreeMap. מותר לשימוש מסחרי, בלי מפתח ובלי עלות (https://openfreemap.org/tos/).
// החלפת ספק = שינוי הכתובת כאן ועדכון connect-src ב-public/_headers. בלי קשר לחישוב המסלול.
const STYLE = "https://tiles.openfreemap.org/styles/bright";
export const COLOUR = { marked: "#c1502e", off: "#6a2c91", none: "#14202e", site: "#1d5a8c", bike: "#1f6f43", fire: "#e0301e" };

const LAYERS = ["tr-fire", "tr-all", "tr-on", "tr-off", "tr-none"];

setWorkerUrl(workerUrl);

const HEBREW = {
  "Map.Title": "מפה",
  "NavigationControl.ZoomIn": "התקרבות",
  "NavigationControl.ZoomOut": "התרחקות",
  "CooperativeGesturesHandler.WindowsHelpText": "להגדלת המפה: Ctrl וגלגלת, או כפתורי הפלוס והמינוס",
  "CooperativeGesturesHandler.MacHelpText": "להגדלת המפה: ⌘ וגלילה, או כפתורי הפלוס והמינוס",
  "CooperativeGesturesHandler.MobileHelpText": "מזיזים את המפה בשתי אצבעות",
};

/** שמות בעברית, וגופן אחד במקום שלושה (חוסך כ-180KB הורדה). אם הרקע לא זמין: רקע חלק, והמסלול עדיין מוצג. */
async function loadStyle(): Promise<{ style: StyleSpecification; ok: boolean }> {
  try {
    const r = await fetch(STYLE, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(String(r.status));
    const style = (await r.json()) as StyleSpecification;
    for (const l of style.layers) {
      if (l.type !== "symbol" || !l.layout?.["text-field"]) continue;
      if (/name/.test(JSON.stringify(l.layout["text-field"]))) {
        const name: ExpressionSpecification = ["coalesce", ["get", "name:he"], ["get", "name"], ["get", "name:latin"]];
        // בטיוטה בלבד, עד שתומר יחליט. לביטול: להחזיר רק את name
        l.layout["text-field"] = ["case", ["==", name, "השטחים הפלסטיניים"], "", name];
      }
      l.layout["text-font"] = ["Noto Sans Regular"];
    }
    return { style, ok: true };
  } catch {
    return { style: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#eef0ea" } }] }, ok: false };
  }
}

const pin = (cls: string, text = "") => {
  const d = document.createElement("div");
  d.className = `tr-pin ${cls}`;
  d.textContent = text;
  return d;
};
type Pt = [number, number];
const lines = (parts: Pt[][]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "MultiLineString" as const, coordinates: parts } });

/** חותך את קו המסלול לחלקים בין המרחקים הנתונים. */
function cut(line: Route["line"], from: number, to: number): Pt[] {
  const at = (i: number, d: number): Pt => {
    const [a, b] = [line[i - 1], line[i]];
    const t = b[3] > a[3] ? (d - a[3]) / (b[3] - a[3]) : 0;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const out: Pt[] = [];
  for (let i = 0; i < line.length; i++) {
    const d = line[i][3];
    if (i && line[i - 1][3] < from && d > from) out.push(at(i, from));
    if (d >= from && d <= to) out.push([line[i][0], line[i][1]]);
    if (i && line[i - 1][3] < to && d > to) out.push(at(i, to));
  }
  return out;
}

export async function createMap(el: HTMLElement, bounds: [number, number, number, number], onPick: (lon: number, lat: number) => void, onTileError: () => void) {
  const { style, ok } = await loadStyle();
  if (!ok) onTileError();
  const map = new GlMap({
    container: el,
    style,
    bounds,
    fitBoundsOptions: { padding: 10 },
    locale: HEBREW,
    // באצבע אחת גוללים את הדף, ובשתיים מזיזים את המפה. בעכבר גוררים כרגיל.
    cooperativeGestures: true,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxZoom: 18,
    fadeDuration: 0,
    attributionControl: false,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new AttributionControl({ compact: false }), "bottom-right");
  map.addControl(new NavigationControl({ showCompass: false }), "top-left");
  let failed = 0;
  map.on("error", () => {
    if (ok && ++failed === 4) onTileError();
  });
  map.on("click", (e) => onPick(e.lngLat.lng, e.lngLat.lat));

  // שכבות המסלול נוצרות פעם אחת, ואחר כך רק מחליפים בהן נתונים
  const ready = new Promise<void>((done) => {
    const add = () => {
      if (map.getSource("tr-on")) return;
      for (const id of LAYERS) map.addSource(id, { type: "geojson", data: lines([]) });
      const round = { "line-cap": "round", "line-join": "round" } as const;
      // פס אדום רחב מתחת לקו: המסלול בתוך שטח אש
      map.addLayer({ id: "tr-fire", type: "line", source: "tr-fire", layout: round, paint: { "line-color": COLOUR.fire, "line-width": 19, "line-opacity": 0.55 } });
      map.addLayer({ id: "tr-all", type: "line", source: "tr-all", layout: round, paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 } });
      map.addLayer({ id: "tr-on", type: "line", source: "tr-on", layout: round, paint: { "line-color": COLOUR.marked, "line-width": 5 } });
      map.addLayer({ id: "tr-off", type: "line", source: "tr-off", layout: { "line-join": "round" }, paint: { "line-color": COLOUR.off, "line-width": 5, "line-dasharray": [2, 0.8] } });
      // נקודות: אין שם דרך במפה, רק הקו של המסלול שפורסם
      map.addLayer({ id: "tr-none", type: "line", source: "tr-none", layout: round, paint: { "line-color": COLOUR.none, "line-width": 6, "line-dasharray": [0.1, 1.6] } });
      done();
    };
    if (map.isStyleLoaded()) add();
    else map.once("style.load", add);
  });
  const put = (id: string, parts: Pt[][]) => (map.getSource(id) as GeoJSONSource).setData(lines(parts));

  let start: Marker | null = null;
  let marks: Marker[] = [];
  let drops: Marker[] = [];
  let cursor: Marker | null = null;
  let current: object | null = null;
  const mark = (lon: number, lat: number, node: HTMLElement) => new Marker({ element: node }).setLngLat([lon, lat]).addTo(map);
  const clear = () => {
    for (const m of [...marks, ...drops]) m.remove();
    drops = [];
    cursor?.remove();
    marks = [];
    cursor = null;
    current = null;
  };

  return {
    map,
    ready,
    setStart(lon: number, lat: number, fly: boolean) {
      start?.remove();
      start = mark(lon, lat, pin("tr-pin-start"));
      if (fly) map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 11.5) });
    },
    clearStart() {
      start?.remove();
      start = null;
    },
    clearRoute() {
      clear();
      void ready.then(() => {
        if (!current) for (const id of LAYERS) put(id, []);
      });
    },
    /** סימון המים. מי שתייה לפי המפה בכחול מלא, וכל השאר בעיגול ריק. */
    setWater(stops: Pick<Stop, "lon" | "lat" | "kind">[]) {
      for (const m of drops) m.remove();
      drops = stops.map((s) => mark(s.lon, s.lat, pin(s.kind === WATER.DRINK ? "tr-pin-water" : "tr-pin-water is-maybe")));
    },
    async setRoute(r: Pick<Route, "line" | "length" | "shape" | "off" | "nomap" | "crossings"> & { fire?: [number, number][] }) {
      clear();
      current = r;
      await ready;
      if (current !== r) return;
      // הסימן עובר למקום שבו המסלול באמת מתחיל, שלפעמים רחוק קצת מהנקודה שנבחרה
      start?.setLngLat([r.line[0][0], r.line[0][1]]);
      // בהלוך־חזור מציירים רק את ההלוך: שני קווים מקווקווים זה על זה נראים כקו רציף
      const end = r.shape === "outback" ? r.length / 2 : r.length;
      const none = r.nomap ?? [];
      const off = r.off.filter(([a]) => a < end).map(([a, b]) => [a, Math.min(b, end)]).flatMap(([a, b]) => {
        const out: number[][] = [];
        for (const [x, y] of none) {
          if (y <= a || x >= b) continue;
          if (x > a) out.push([a, x]);
          a = Math.min(b, y);
        }
        return a < b ? [...out, [a, b]] : out;
      });
      const on: Pt[][] = [];
      let at = 0;
      for (const [a, b] of [...off, ...none].sort((x, y) => x[0] - y[0])) {
        if (a > at) on.push(cut(r.line, at, a));
        at = b;
      }
      if (at < end) on.push(cut(r.line, at, end));
      put("tr-fire", (r.fire ?? []).map(([a, b]) => cut(r.line, a, b)).filter((p) => p.length > 1));
      put("tr-all", [r.line.map(([x, y]) => [x, y])]);
      put("tr-on", on.filter((p) => p.length > 1));
      put("tr-none", none.map(([a, b]) => cut(r.line, a, b)).filter((p) => p.length > 1));
      put("tr-off", off.map(([a, b]) => cut(r.line, a, b)).filter((p) => p.length > 1));

      // סימון קילומטרים: גם מראה את כיוון הריצה. בהלוך־חזור רק בהלוך.
      const every = end > 40000 ? 10 : end > 16000 ? 5 : end > 8000 ? 2 : 1;
      let k = every;
      for (const [x, y, , d] of r.line) {
        if (d >= k * 1000 && d < end - 250) {
          marks.push(mark(x, y, pin("tr-pin-km", String(k))));
          k += every;
        }
        if (d >= end) break;
      }
      for (const c of r.crossings) if (c.type === CROSS.ROAD && c.at <= end) marks.push(mark(c.lon, c.lat, pin("tr-pin-cross", "!")));
      if (r.shape === "outback") {
        const t = r.line.find((p) => p[3] >= end - 1);
        if (t) marks.push(mark(t[0], t[1], pin("tr-pin-turn", "↺")));
      }
      if (r.shape === "oneway") {
        const t = r.line[r.line.length - 1];
        marks.push(mark(t[0], t[1], pin("tr-pin-end", "סוף")));
      }
      const lon = r.line.map((p) => p[0]);
      const lat = r.line.map((p) => p[1]);
      const low = (a: number[]) => a.reduce((m, v) => Math.min(m, v));
      const high = (a: number[]) => a.reduce((m, v) => Math.max(m, v));
      map.resize();
      map.fitBounds([low(lon), low(lat), high(lon), high(lat)], { padding: 34, animate: false });
    },
    /** קו בחלקים, בלי שום מידע נוסף: מה שרץ עומד לשלוח */
    async setPieces(parts: Pt[][]) {
      clear();
      current = parts;
      await ready;
      if (current !== parts) return;
      put("tr-all", parts);
      put("tr-on", parts);
      if (!parts.length) return;
      const all = parts.flat();
      const end = (k: 0 | 1, f: (a: number, b: number) => number) => all.reduce((m, p) => f(m, p[k]), all[0][k]);
      map.resize();
      map.fitBounds([end(0, Math.min), end(1, Math.min), end(0, Math.max), end(1, Math.max)], { padding: 34, animate: false });
    },
    setCursor(lon: number, lat: number) {
      if (!current) return;
      if (cursor) cursor.setLngLat([lon, lat]);
      else cursor = mark(lon, lat, pin("tr-pin-cursor"));
    },
  };
}

export type TrailMap = Awaited<ReturnType<typeof createMap>>;
