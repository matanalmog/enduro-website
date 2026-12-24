// בדיקת תקינות לכל האריחים ולקובץ GPX לדוגמה: node scripts/trail-map/check.ts [קובץ gpx לכתיבה]
import { readFileSync, writeFileSync } from "node:fs";
import { Graph } from "../../src/lib/trail/graph.ts";
import { toGpx } from "../../src/lib/trail/gpx.ts";
import { tilesAround, type RegionIndex } from "../../src/lib/trail/load.ts";
import { generate, radiusFor, type Request } from "../../src/lib/trail/router.ts";
import { decodeTile, placeTile } from "../../src/lib/trail/tiles.ts";

const dir = "public/trail-data/il/";
const read = (f: string) => {
  const b = readFileSync(dir + f);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const index = JSON.parse(readFileSync(`${dir}index.json`, "utf8")) as RegionIndex;
let lo = Infinity;
let hi = -Infinity;
let edges = 0;
let steep = 0;
for (const n of index.tiles) {
  const t = decodeTile(read(`${n}.bin`));
  for (const z of t.nz) (lo = Math.min(lo, z)), (hi = Math.max(hi, z));
  for (const z of t.z) (lo = Math.min(lo, z)), (hi = Math.max(hi, z));
  edges += t.a.length;
  for (let i = 0; i < t.a.length; i++) if (Math.abs(t.nz[t.a[i]] - t.nz[t.b[i]]) > Math.max(20, t.len[i])) steep++;
}
console.log({ tiles: index.tiles.length, edges, lo, hi, steep });
if (lo < -440 || hi > 2300 || steep > edges / 1000) throw new Error("גבהים לא סבירים");

if (process.argv[2]) {
  const req: Request = { lon: 35.0705, lat: 31.7605, km: 10, shape: "loop", climb: "medium" };
  const names = tilesAround(index, req.lon, req.lat, radiusFor(req.km, req.shape));
  const res = generate(new Graph(names.map((n) => placeTile(decodeTile(read(`${n}.bin`)), n, index.tileSize))), req);
  if ("fail" in res) throw new Error(res.fail);
  writeFileSync(process.argv[2], toGpx(res.routes[0], `בדיקה "10 ק"מ" & עוד`, "בדיקה"));
  console.log("gpx", res.routes[0].length, res.routes[0].up);
}
