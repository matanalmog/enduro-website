// בדיקת המחולל משורת הפקודה, על אותם קבצים ואותו קוד שרצים בדפדפן.
//   node scripts/trail-map/try.ts                      כל מסלולי הבדיקה
//   node scripts/trail-map/try.ts edge                 נקודות ליד גבולות
//   node scripts/trail-map/try.ts 35.16 31.77 10 loop medium
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { decodeTile, placeTile } from "../../src/lib/trail/tiles.ts";
import { Graph } from "../../src/lib/trail/graph.ts";
import { generate, radiusFor, type Climb, type Shape } from "../../src/lib/trail/router.ts";
import { inArea, tilesAround } from "../../src/lib/trail/load.ts";

const dir = new URL("../../public/trail-data/il/", import.meta.url);
export const index = JSON.parse(readFileSync(new URL("index.json", dir), "utf8"));

export const CASES: [string, number, number, number, Shape, Climb][] = [
  ["הרי ירושלים, סטף", 35.127, 31.772, 10, "loop", "hilly"],
  ["הרי ירושלים, יער אשתאול", 35.02, 31.785, 15, "loop", "medium"],
  ["כרמל, חי בר", 35.012, 32.755, 12, "loop", "hilly"],
  ["כרמל, רמת הנדיב", 34.945, 32.555, 8, "loop", "gentle"],
  ["גליל, הר מירון", 35.43, 32.99, 10, "loop", "hilly"],
  ["גליל, אחיהוד", 35.18, 32.91, 20, "loop", "medium"],
  ["גולן, קצרין", 35.69, 32.99, 15, "loop", "gentle"],
  ["גולן, אודם", 35.755, 33.195, 10, "loop", "medium"],
  ["שרון, פארק השרון", 34.88, 32.39, 10, "loop", "gentle"],
  ["שרון, פולג", 34.845, 32.27, 5, "loop", "gentle"],
  ["נגב, מצפה רמון", 34.8, 30.61, 12, "loop", "medium"],
  ["נגב, יער להב", 34.87, 31.37, 25, "loop", "medium"],
  ["ערבה, פארק תמנע", 34.96, 29.78, 10, "outback", "medium"],
  ["יער בן שמן", 34.96, 31.955, 5, "loop", "gentle"],
  ["תל אביב, פארק הירקון", 34.81, 32.1, 10, "loop", "gentle"],
  ["גלבוע, מעיין חרוד", 35.355, 32.55, 15, "outback", "hilly"],
];

// נקודות צמודות לגבול או לקו יהודה ושומרון: או שאין מסלול, או שהוא לא חוצה
export const EDGE: typeof CASES = [
  ["לטרון", 34.99, 31.835, 12, "loop", "medium"],
  ["מודיעין מזרח", 35.03, 31.9, 15, "loop", "medium"],
  ["ראש העין", 34.975, 32.09, 15, "loop", "gentle"],
  ["מיתר", 34.94, 31.325, 20, "loop", "medium"],
  ["ירושלים, גילה", 35.185, 31.73, 15, "loop", "medium"],
  ["גלבוע, מלכישוע", 35.41, 32.44, 15, "loop", "medium"],
  ["מצדה", 35.35, 31.32, 15, "loop", "medium"],
  ["מטולה", 35.575, 33.265, 10, "loop", "medium"],
  ["ניצנה", 34.43, 30.88, 15, "loop", "gentle"],
  ["אילת", 34.91, 29.58, 20, "loop", "hilly"],
  ["שדרות", 34.6, 31.52, 20, "loop", "gentle"],
  ["חרמון", 35.77, 33.3, 15, "loop", "hilly"],
];

export function graphOf({ lon, lat, km, shape }: { lon: number; lat: number; km: number; shape: Shape }) {
  return new Graph(tilesAround(index, lon, lat, radiusFor(km, shape)).map((n) => {
    const b = readFileSync(new URL(`${n}.bin`, dir));
    return placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize);
  }));
}

export function run(lon: number, lat: number, km: number, shape: Shape, climb: Climb) {
  if (!inArea(index, lon, lat)) return { res: { fail: "outside" } as const, kb: 0, load: 0, search: 0, nodes: 0 };
  const names = tilesAround(index, lon, lat, radiusFor(km, shape));
  const t0 = performance.now();
  const kb = names.reduce((s, n) => s + readFileSync(new URL(`${n}.bin`, dir)).length, 0) / 1024;
  const g = graphOf({ lon, lat, km, shape });
  const t1 = performance.now();
  const res = generate(g, { lon, lat, km, shape, climb });
  return { res, kb: Math.round(kb), load: Math.round(t1 - t0), search: Math.round(performance.now() - t1), nodes: g.n };
}

if (process.argv[1]?.endsWith("try.ts")) {
  const a = process.argv.slice(2);
  const cases = a.length >= 3 ? [["בדיקה", +a[0], +a[1], +a[2], a[3] ?? "loop", a[4] ?? "medium"] as (typeof CASES)[number]] : a[0] === "edge" ? EDGE : CASES;
  const all: unknown[] = [];
  for (const [name, lon, lat, km, shape, climb] of cases) {
    const r = run(lon, lat, km, shape, climb);
    const head = `${name} | ${km} ${shape} ${climb} | ${r.kb}KB ${r.nodes}n load ${r.load}ms search ${r.search}ms`;
    if ("fail" in r.res) {
      console.log(head, "| FAIL", r.res.fail);
      continue;
    }
    console.log(head, `| start ${Math.round(r.res.startDist)}m`);
    for (const x of r.res.routes) {
      console.log(
        `   ${x.line.every(([lo, la]) => inArea(index, lo, la)) ? "" : "OUTSIDE! "}off ${Math.round((100 * x.off.reduce((s, [p, q]) => s + q - p, 0)) / x.length)}% ${(x.length / 1000).toFixed(1)}km +${Math.round(x.up)}/-${Math.round(x.down)} trail ${Math.round((100 * x.trail) / x.length)}% street ${Math.round((100 * x.street) / x.length)}% busy ${Math.round(x.busy)}m marked ${Math.round((100 * x.marked) / x.length)}% repeat ${Math.round((100 * x.repeated) / x.length)}% ${x.reserves.join(", ")}`,
      );
    }
    all.push({ name, km, shape, climb, routes: r.res.routes.map(({ steps, ...o }) => o) });
  }
  if (existsSync("scratch-out")) writeFileSync("scratch-out/routes.json", JSON.stringify(all));
}
