// בודק שזיהוי החציות לא מפספס ולא ממציא, על צמתים קטנים שבנויים כאן ביד.
//   node scripts/trail-map/crossings-test.ts
// כביש ראשי ממערב למזרח, ושביל שמגיע מצפון או מדרום.
import { describe, type Step } from "../../src/lib/trail/metrics.ts";
import { Graph } from "../../src/lib/trail/graph.ts";
import { CROSS, KIND, type Tile } from "../../src/lib/trail/tiles.ts";

type Edge = [a: number, b: number, kind: number];
/** צמתים ביחידות של כ-1 מטר (1e-5 מעלה) סביב נקודה בארץ. */
function graph(nodes: [x: number, y: number, cross?: number][], edges: Edge[]): Graph {
  const n = edges.length;
  const len = edges.map(([a, b]) => Math.hypot((nodes[a][0] - nodes[b][0]) * 0.945, (nodes[a][1] - nodes[b][1]) * 1.109));
  const counts = len.map((l) => Math.max(1, Math.floor(l / 40 + 0.5)) - 1);
  const zOff = [0];
  for (const c of counts) zOff.push(zOff[zOff.length - 1] + c);
  return new Graph([
    {
      nx: Int32Array.from(nodes, (p) => 3500000 + p[0]), ny: Int32Array.from(nodes, (p) => 3200000 + p[1]), nz: new Int16Array(nodes.length),
      cross: Uint8Array.from(nodes, (p) => p[2] ?? 0),
      a: Uint32Array.from(edges, (e) => e[0]), b: Uint32Array.from(edges, (e) => e[1]), kind: Uint8Array.from(edges, (e) => e[2]),
      colour: new Uint8Array(n), reserve: new Uint16Array(n), tech: new Uint8Array(n), len: Float64Array.from(len),
      gOff: new Uint32Array(n + 1), gx: new Int32Array(0), gy: new Int32Array(0), zOff: Uint32Array.from(zOff), z: new Int16Array(zOff[n]), reserves: [],
    } as unknown as Tile,
  ]);
}
const { PATH, BUSY, ROAD } = KIND;
const R = CROSS.ROAD;
const M = CROSS.ROAD_MARKED;
/** צמתים: 0 מערב, 1 ו-2 על הכביש במרחק gap, 3 מזרח, 4 שביל אל 1, 5 שביל אל 2. */
const staggered = (y1: number, y2: number, gap = 30, c1: number = R, c2: number = R) =>
  graph([[-500, 0], [0, 0, c1], [gap, 0, c2], [500, 0], [0, y1], [gap, y2]], [[0, 1, BUSY], [1, 2, BUSY], [2, 3, BUSY], [4, 1, PATH], [2, 5, PATH]]);
const along: Step[] = [{ e: 3, rev: false }, { e: 1, rev: false }, { e: 4, rev: false }];
const back: Step[] = [{ e: 4, rev: true }, { e: 1, rev: true }, { e: 3, rev: true }];
/** צומת אחד: 0 מערב, 1 הצומת, 2 מזרח, 3 ו-4 שבילים. */
const plain = (y3: number, y4: number, kinds = [BUSY, BUSY, PATH, PATH] as number[]) =>
  graph([[-500, 0], [0, 0, R], [500, 0], [-100, y3], [100, y4]], [[0, 1, kinds[0]], [1, 2, kinds[1]], [3, 1, kinds[2]], [1, 4, kinds[3]]]);
const through: Step[] = [{ e: 2, rev: false }, { e: 3, rev: false }];

const CASES: [string, Graph, Step[], number[]][] = [
  ["חצייה ישרה", plain(300, -300), through, [R]],
  ["נוגעים בכביש וחוזרים לאותו צד", plain(300, 300), through, []],
  ["חצייה מדורגת, 30 מטר לאורך הכביש", staggered(300, -300), along, [R]],
  ["אותה חצייה בכיוון ההפוך", staggered(300, -300), back, [R]],
  ["חצייה מדורגת מדרום לצפון", staggered(-300, 300), along, [R]],
  ["חצייה מדורגת ארוכה, 300 מטר", staggered(300, -300, 300), along, [R]],
  ["לאורך הכביש ויציאה לאותו צד", staggered(300, 300), along, []],
  ["חצייה מדורגת עם מעבר חציה", staggered(300, -300, 30, R, M), along, [M]],
  ["הכביש הראשי נגמר, וממשיכים על הכביש הקטן", plain(-1, 300, [BUSY, ROAD, PATH, PATH]), [{ e: 2, rev: false }, { e: 1, rev: false }], []],
];
let bad = 0;
for (const [name, g, steps, want] of CASES) {
  const got = describe(g, steps, "loop").crossings.map((c) => c.type);
  if (String(got) !== String(want)) {
    bad++;
    console.log(`  ✗ ${name}: יצא [${got}], אמור להיות [${want}]`);
  }
}
console.log(`זיהוי חציות: ${CASES.length - bad} מתוך ${CASES.length}`);
process.exitCode = bad ? 1 : 0;
