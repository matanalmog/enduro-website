// טעינת האריחים והחישוב רצים כאן, כדי שהדף לא ייתקע בזמן החיפוש.
// נקודת ההתחלה מגיעה לכאן מהדף ולא יוצאת מהדפדפן: מהאתר מורידים רק קובצי מפה של האזור.
import { Graph } from "./graph.ts";
import { inArea, tilesAround, type RegionIndex } from "./load.ts";
import { generate, longest, radiusFor, type Failure, type Option, type Request } from "./router.ts";
import type { Route } from "./metrics.ts";
import { nearTraining, type Near, type Rings } from "./training.ts";
import { decodeTile, placeTile, type Tile } from "./tiles.ts";

/** near: שטח אימונים קרוב, null כשאין, ו-undefined כשהרשימה לא נטענה */
export type OutRoute = Omit<Route, "steps"> & { near?: Near | null };
export type WorkerOut =
  | { id: number; type: "progress"; value: number }
  | { id: number; type: "done"; routes: OutRoute[]; startDist: number }
  | { id: number; type: "fail"; reason: Failure | "outside" | "network"; options?: Option[] };

const cache = new Map<string, Tile>();
let index: RegionIndex | undefined;
let base = "";
let training: Promise<Rings | null> | undefined;

async function get(url: string) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      return r;
    } catch (e) {
      if (i >= 1) throw e;
      await new Promise((ok) => setTimeout(ok, 800));
    }
  }
}

async function tilesFor(names: string[], onTile: (f: number) => void = () => {}): Promise<Tile[]> {
  let done = 0;
  return Promise.all(
    names.map(async (n) => {
      let t = cache.get(n);
      if (!t) {
        const buf = await (await get(`${base}${n}.bin?v=${index!.built}`)).arrayBuffer();
        t = placeTile(decodeTile(buf), n, index!.tileSize);
        cache.set(n, t);
      }
      onTile(++done / names.length);
      return t;
    }),
  );
}
const namesFor = (req: Request) => tilesAround(index!, req.lon, req.lat, radiusFor(req.km, req.shape));

async function run(id: number, req: Request) {
  const post = (m: WorkerOut) => self.postMessage(m);
  let tiles: Tile[];
  try {
    index ??= (await (await get(`${base}index.json`)).json()) as RegionIndex;
    // מעבר לגבול או לקו יהודה ושומרון לא מצמידים לשביל הקרוב: זה היה מחייב לחצות אותו ברגל
    if (!inArea(index, req.lon, req.lat)) return post({ id, type: "fail", reason: "outside" });
    // תוספת לאזהרה: בלי הקובץ הזה המסלול עדיין מוצג, עם האזהרה הכללית
    training ??= get(`${base}training.json?v=${index.built}`)
      .then((r) => r.json() as Promise<Rings>)
      .catch(() => ((training = undefined), null));
    const names = namesFor(req);
    if (!names.length) return post({ id, type: "fail", reason: "outside" });
    tiles = await tilesFor(names, (f) => post({ id, type: "progress", value: 0.4 * f }));
    // שומרים בזיכרון רק את האזור האחרון, הטלפון לא צריך להחזיק את כל הארץ
    if (cache.size > 24) for (const k of [...cache.keys()]) if (!names.includes(k)) cache.delete(k);
  } catch {
    return post({ id, type: "fail", reason: "network" });
  }
  const g = new Graph(tiles);
  const res = generate(g, req, (f) => post({ id, type: "progress", value: 0.45 + 0.55 * f }));
  if ("fail" in res) {
    let options: Option[] = [];
    if (res.fail !== "no-trail-near") {
      const alive = () => post({ id, type: "progress", value: 1 });
      // בלי חיבור אין הצעות, אבל התשובה עצמה עדיין נכונה
      options = await longest(async (r) => new Graph(await tilesFor(namesFor(r))), req, alive).catch(() => []);
    }
    return post({ id, type: "fail", reason: res.fail, options });
  }
  const rings = await training;
  post({
    id,
    type: "done",
    startDist: res.startDist,
    routes: res.routes.map(({ steps: _steps, ...r }) => ({ ...r, near: rings ? nearTraining(r.line, rings) : undefined })),
  });
}

self.onmessage = (e: MessageEvent<{ id: number; base: string; req: Request }>) => {
  base = e.data.base;
  run(e.data.id, e.data.req).catch(() => self.postMessage({ id: e.data.id, type: "fail", reason: "no-route" }));
};
