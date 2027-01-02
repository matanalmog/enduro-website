// שלב ב של ספריית המסלולים: מצמיד את השבילים המסומנים (routes.py) לרשת של המחולל, חותך, מחלק, מסנן ומחשב נתונים.
//   node scripts/trail-map/library.ts <WORK/routes.json> [WORK/report.md] [WORK/sites.json] [WORK/singles.json] [WORK/israel.json] [WORK/lines.json] [WORK/names.json]
// sites.json: מסלולים שאתרים אחרים פרסמו כקובץ (tracks.py). מבנה: [{ key, name, url, tracks, show: [מספרי קבצים], hold: תיקייה מחוץ לריפו }]
// שם האתר והקישור שלו נשארים ב-sites.json, מחוץ לריפו, ולא נכתבים לנתונים של האתר (החלטה של תומר, 24.12.2026).
// singles.json: מסלולי אופניים מהמפה (singles.py). סינגל שעובר בשטח אש, ביהודה ושומרון או קרוב לגבול נכנס שלם לקובץ של האזהרות, על אותה רשת עזר.
// israel.json: שביל ישראל כולו, לפי המקטעים המקובלים (israel.py). בלי הקובץ הזה ההרצה נעצרת אם המקטעים כבר בספרייה.
// lines.json (lines.py): מסלולים שפורסמו ולא עוברים את הסינון. לא פוסלים אותם (החלטה של תומר, 24.12.2026): הם נכנסים שלמים, על הקו שפורסם,
// לקובץ של האזהרות, וההערות נכתבות אחר כך ב-annotate.py. בחוץ נשארים רק כפילות, ואורך מחוץ לטווח. names.json: שמות שנכתבו ידנית.
// --add: הוספה בלבד. המסלולים שכבר בספרייה נקראים ונכתבים כמו שהם, ורק הקווים שב-lines.json נוספים, שלמים ועם הערות. ככה כתובת קיימת לא יכולה להשתנות.
// add.json, ליד lines.json: לפי מספר הקובץ, source של מסלול שחושב מהמפה או של שביל מסומן שלא נמצא בה עדיין.
// marked: מסלולים שמציגים שלמים, עם אזהרה, גם כשהם עוברים בשטח אש. הם נבנים על רשת העזר (open: התיקייה של il-open, מחוץ לריפו),
// ונכתבים לקובץ נפרד, src/data/trail-warned.json, שמוצג רק כשהמתג WARNED ב-src/data/trail-library.ts פתוח.
// מסלול שלא ב-show ולא ב-marked נכתב רק ל-hold, ולא נכנס לספרייה.
// כותב את src/data/trail-library.json (הדפים), את public/trail-data/il/routes.json (המפה הכללית)
// ואת public/trail-data/il/routes/<מזהה>.json (מפה וקובץ לשעון של כל מסלול).
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Graph, M_LAT, mLon } from "../../src/lib/trail/graph.ts";
import { pathToFileURL } from "node:url";
import { describe, steepRuns, type Route, type Step } from "../../src/lib/trail/metrics.ts";
import { pack, unpack, type Packed } from "../../src/lib/trail/pack.ts";
import { connect, edgeCosts, generate, radiusFor } from "../../src/lib/trail/router.ts";
import { tilesAround } from "../../src/lib/trail/load.ts";
import type { Entry } from "../../src/lib/trail/library.ts";
import { levelOf, regionOf } from "../../src/lib/trail/library.ts";
import { CROSS, decodeTile, KIND, placeTile, type Tile } from "../../src/lib/trail/tiles.ts";
import { nearTraining, type Rings } from "../../src/lib/trail/training.ts";
import { longestDry, waterAlong, type WaterRow } from "../../src/lib/trail/water.ts";
import type { Cand } from "./loops.ts";
import { index } from "./try.ts";
import { match, type Match } from "./match.ts";
import { matchTrack } from "./track.ts";

type Pt = [number, number];
type Detour = { step: Step; m: number; why: string };
type Run = { steps: Step[]; from: number; to: number; detours: Detour[] };
type Raw = { id: number; part: number; parts: number; tags: Record<string, string>; km: number; comp: number; odd: number; xy: Pt[]; why: number[] };
type Place = [name: string, label: string, lon: number, lat: number, rank: number, also?: string];

/** הוספה בלבד: כל מה שכבר בספרייה נשאר */
const ADD = process.argv.includes("--add");
if (ADD) process.argv.splice(process.argv.indexOf("--add"), 1);
const MIN = 10_000;
/** מטר, לפי המדידה שלנו ובלי עיגול. מסלולים של 7 עד 10 ק"מ נכנסים בסבב נפרד, אחרי כל השאר, ולכן לא דוחקים מסלול קיים */
const LEAST = 7_000;
/** הכלל מ-2.1.2027 (תומר): כל מסלול מ-5 ק"מ, ובלי גבול עליון. חל על מסלולים שלמים עם הערות */
const LEAST_WHOLE = 5_000;
const MIN_BIKE = 5_000;
const SAME_BIKE = 0.8; // מתוך הארוך מבין השניים: לולאה קטנה של סינגל גדול נשארת
const MAX = 100_000;
const DETOUR = 600; // מטר. קטע אסור קצר מזה: מנסים לעקוף אותו בדרך אחרת ברשת
const LONG_TRAIL = 100; // ק"מ. שביל ארוך מזה מחולק למקטעים של כ-SECTION
const SECTION = 24_000;
const MIN_TRAIL = 0.6; // פחות שביל ודרך עפר מזה: עירוני
const MAX_BUSY = 1000; // כמו במחולל
const BUSY_CUT = 300; // מטר ברצף לאורך כביש ראשי: חותכים שם את המסלול
const SAME = 0.6; // חופף למסלול שכבר בספרייה
const SAME_SITE = 0.9; // מסלול שאתר אחר פרסם עובר לרוב על שבילים מסומנים. רק אם הוא כמעט זהה למסלול קיים הוא מיותר

const data = new URL("../../public/trail-data/il/", import.meta.url);
const json = <T>(u: string) => JSON.parse(readFileSync(new URL(u, data), "utf8")) as T;
const { why: WHY, routes: raws, dropped } = JSON.parse(readFileSync(process.argv[2], "utf8")) as {
  why: string[];
  routes: Raw[];
  dropped: { id: number; tags: Record<string, string>; km: number }[];
};
let water = json<WaterRow[]>("water.json");
const rings = json<Rings>("training.json");
let places = json<Place[]>("places.json").filter((p) => p[4] < 8);
const starts = json<[string, number, number, number, number][]>("starts.json");
let has = new Set<string>(index.tiles);
let tiles = data; // מאיפה קוראים את הרשת

// ---------- רשת סביב קו ----------
const cache = new Map<string, Tile>();
function graphAlong(pts: Pt[]): Graph {
  const names = new Set<string>();
  for (const [x, y] of pts)
    for (const dx of [-900, 0, 900]) for (const dy of [-900, 0, 900]) {
      const n = `${Math.floor((x + dx) / index.tileSize)}_${Math.floor((y + dy) / index.tileSize)}`;
      if (has.has(n)) names.add(n);
    }
  if (cache.size > 150) cache.clear();
  return new Graph([...names].map((n) => {
    if (!cache.has(n)) {
      const b = readFileSync(new URL(`${n}.bin`, tiles));
      cache.set(n, placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize));
    }
    return cache.get(n)!;
  }));
}

// ---------- שמות ----------
const clean = (s: string) => s.replace(/\s*[–—]\s*/g, "-").replace(/־/g, "-").replace(/\s+/g, " ").trim();
const KM = (a: number, b: number, c: number, d: number) => Math.hypot((a - c) * 111.3 * Math.cos((b * Math.PI) / 180), (b - d) * 110.9);
// כמה מקום מתאים לתאר איפה מתחילים. יישוב ופארק מוכרים יותר מפסגה
const NAME_COST: Record<string, number> = { "": 1, "פארק": 1.6, "יער": 1.3, "שמורה או גן": 1.4, "חניון": 1.2, "חניון לילה": 1.2, "נחל": 2.2, "מעיין": 1.5, "תצפית": 1.6, "פסגה": 1.9, "אתר עתיק": 3, "אתר": 1.5, "מבצר": 1.2, "חניה": 1.5 };
const POOR = /\d|לא רשמי|גינה|גינת|^גן יד|^בית בד$|דרך החשמל|^נהר הירדן$|מאגורה|קמפינג|^ספריית|^(בריכה|מעיין|תצפית|חניון|פארק|חניה|מצפור|מצפה|נקודת תצפית|פארק כלבים|גן משחקים|גינה|מערה|חורבה|בור|באר)$/;
const goodName = (p: Place) => p[0].length > 2 && p[0].length < 32 && !POOR.test(p[0]);
function nameAt(lon: number, lat: number, not = ""): string {
  let best = Infinity;
  let out = "";
  for (const p of places) {
    const cost = NAME_COST[p[1]];
    if (!cost || !goodName(p) || clean(p[0]) === not) continue;
    const d = KM(lon, lat, p[2], p[3]);
    if (d > 6) continue;
    // עיר נקבעת לפי המרכז שלה, ולכן היא רחוקה יותר ממה שנראה
    const s = cost * (0.4 + d) * (p[1] === "" ? (p[4] <= 1 ? 0.55 : p[4] <= 3 ? 0.8 : 2) : 1);
    if (s < best) [best, out] = [s, clean(p[0])];
  }
  return out;
}

// ---------- מה עוברים בדרך ----------
const POI = new Set(["פסגה", "תצפית", "אתר עתיק", "אתר", "מבצר", "מערה", "חניון", "חניון לילה"]);
function poisAlong(line: Route["line"]): Entry["pois"] {
  const kx = mLon(line[0][1] * 1e5) * 1e5;
  const ky = M_LAT * 1e5;
  const box = line.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [99, 99, 0, 0]);
  const out: { at: number; name: string; kind: string; d: number }[] = [];
  for (const p of places) {
    if (!POI.has(p[1]) || !goodName(p) || p[2] < box[0] - 0.002 || p[2] > box[2] + 0.002 || p[3] < box[1] - 0.002 || p[3] > box[3] + 0.002) continue;
    let d = 120;
    let at = -1;
    for (const q of line) {
      const v = Math.hypot((q[0] - p[2]) * kx, (q[1] - p[3]) * ky);
      if (v < d) [d, at] = [v, q[3]];
    }
    if (at >= 0) out.push({ at: Math.round(at), name: clean(p[0]), kind: p[1], d });
  }
  out.sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  return out.filter((o) => !seen.has(o.name) && seen.add(o.name)).map(({ at, name, kind }) => ({ at, name, kind }));
}

// ---------- חלוקת שביל ארוך למקטעים, במקומות שאפשר להגיע אליהם ----------
const towns = places.filter((p) => p[1] === "" || p[1] === "חניון" || p[1] === "חניון לילה");
function sections(g: Graph, steps: Step[]): Step[][] {
  const at: number[] = [0];
  for (const s of steps) at.push(at[at.length - 1] + g.len[s.e]);
  const L = at[at.length - 1];
  const n = Math.round(L / SECTION);
  if (L < 40_000 || n < 2) return [steps];
  const cost = (i: number, want: number) => {
    const v = steps[i].rev ? g.eb[steps[i].e] : g.ea[steps[i].e]; // הצומת שלפני צעד i
    let road = false;
    for (let k = g.head[v]; k < g.head[v + 1]; k++) road ||= g.kind[g.adjE[k]] === KIND.STREET || g.kind[g.adjE[k]] === KIND.ROAD;
    const near = towns.reduce((m, p) => Math.min(m, KM(g.x[v] / 1e5, g.y[v] / 1e5, p[2], p[3]) + (p[1] ? 0.3 : 0)), 6);
    return Math.abs(at[i] - want) / 1000 + (road ? 0 : 7) + 1.5 * near;
  };
  const out: Step[][] = [];
  let from = 0;
  for (let j = 1; j < n; j++) {
    const want = at[from] + (L - at[from]) / (n - j + 1);
    let best = -1;
    let bc = Infinity;
    for (let i = from + 1; i < steps.length; i++) {
      if (Math.abs(at[i] - want) > 8000 || L - at[i] < 12_000 * (n - j) || at[i] - at[from] < 12_000) continue;
      const c = cost(i, want);
      if (c < bc) [bc, best] = [c, i];
    }
    if (best < 0) break;
    out.push(steps.slice(from, best));
    from = best;
  }
  out.push(steps.slice(from));
  return out;
}

// ---------- הכללים ----------
const report: { name: string; id: number; km: number; why: string }[] = [];
type Made = Entry & { route: Route & { fire?: [number, number][] }; cells: Set<string>; group: string };
const made: Made[] = [];
const REASON: Record<string, string> = {
  border: "מחוץ לאזור הנתמך או צמוד לגבול", military: "שטח צבאי", mines: "שדה מוקשים", pit: "מחצבה או מטמנה", closed: "שטח סגור או פרטי", water: "מקווה מים",
  motorway: "חציית כביש מהיר בלי מעבר, או קטע על כביש מהיר", rail: "מסילה בלי מעבר", fence: "גדר בלי שער", river: "נהר בלי מעבר", gate: "שער סגור", access: "דרך סגורה או פרטית", scramble: "קטע הררי שדורש ניסיון (sac_scale)", reserve: "בלי שביל במפה בתוך שמורה", none: "קטע בלי דרך במפה", busy: "קטע לאורך כביש ראשי", "": "לא נמצא ברשת",
};
const COLOUR = ["", "אדום", "כחול", "ירוק", "שחור", "כתום", ""];
const end = (g: Graph, s: Step) => (s.rev ? g.ea[s.e] : g.eb[s.e]);
const begin = (g: Graph, s: Step) => (s.rev ? g.eb[s.e] : g.ea[s.e]);

function cells(line: Route["line"]): Set<string> {
  const out = new Set<string>();
  for (const [x, y] of line) out.add(`${Math.round(x * 1000)},${Math.round(y * 1100)}`);
  return out;
}

function add(g: Graph, steps: Step[], o: { base: string; id: number; group: string; source: Entry["source"]; cut: Entry["cut"]; detours: Detour[]; long?: boolean; named: boolean; whole: boolean; signed: boolean; credit?: Entry["credit"]; /** רק לחשב, בלי לפסול ובלי להוסיף לספרייה */ hold?: boolean; /** מציגים שלם, עם אזהרה: לא פוסלים */ warned?: boolean; /** אתר עם הרבה מסלולים: כל הסינון חל, גם על מסלול עם אזהרה */ strict?: boolean; /** מסלול שפורסם ונכנס שלם: בלי אף סינון, ובלי להוסיף לספרייה הרגילה */ note?: boolean }): Made | undefined {
  const loop = KM(g.x[begin(g, steps[0])] / 1e5, g.y[begin(g, steps[0])] / 1e5, g.x[end(g, steps[steps.length - 1])] / 1e5, g.y[end(g, steps[steps.length - 1])] / 1e5) < 0.08;
  const r = describe(g, steps, loop ? "loop" : "oneway");
  const say = (why: string) => {
    report.push({ name: o.base, id: o.id, km: r.length / 1000, why: o.hold ? `לא מוצג, ${o.group}: ${why}` : why });
    return undefined;
  };
  const trail = r.trail / r.length;
  const none = (r.nomap ?? []).reduce((s, [a, b]) => s + b - a, 0) / r.length;
  const free = o.hold || o.note || (o.warned && !o.strict);
  if (!free && trail + none < MIN_TRAIL) return say(`עירוני או סלול: רק ${Math.round(100 * trail)}% שביל ודרך עפר`);
  if (!free && r.busy > MAX_BUSY) return say(`${(r.busy / 1000).toFixed(1)} ק"מ לאורך כביש ראשי`);
  // מסלול שאתר אחר פרסם הלוך ושוב הוא בחירה של מי שפרסם. אומרים בדף כמה חוזרים
  if (!o.note && o.source !== "site" && r.repeated / r.length > 0.35) return say(`${Math.round((100 * r.repeated) / r.length)}% מהדרך חוזרת על עצמה`);
  // לשביל אין סימון משלו במפה: הוא נחשב מסומן רק אם הוא עובר על שבילים שמסומנים בצבע
  const marked = o.signed ? r.marked : r.marked - (r.colours[6] ?? 0);
  if (!o.note && o.source === "marked" && marked / r.length < 0.75) return say(`רק ${Math.round((100 * marked) / r.length)}% על שביל שהמפה אומרת שהוא מסומן`);
  const c = cells(r.line);
  if (!o.note) for (const m of made) {
    if (m.group === o.group && (o.long || m.long)) continue; // הקטע הארוך והמקטעים שלו הם אותו שביל בכוונה
    let both = 0;
    for (const k of c) if (m.cells.has(k)) both++;
    if (o.source === "bike") {
      if ((!free || m.source === "bike") && both / Math.max(c.size, m.cells.size) > SAME_BIKE) return say(`חופף ב-${Math.round((100 * both) / Math.max(c.size, m.cells.size))}% ל"${m.title}"`);
      continue;
    }
    if (!free && both / c.size > (o.source === "site" && !o.strict ? SAME_SITE : SAME)) return say(`חופף ב-${Math.round((100 * both) / c.size)}% ל"${m.title}"`);
    if (o.source === "site" && both / c.size > 0.5) console.log("  =", o.group, `${Math.round((100 * both) / c.size)}% על "${m.title}"`);
  }
  if (!o.note && trailCells.size && o.source === "marked" && o.id !== INT && (!o.named || o.id === GOLANI)) {
    const both = [...c].filter((k) => trailCells.has(k)).length / c.size;
    if (both > SAME_TRAIL) return say(`חופף ב-${Math.round(100 * both)}% לשביל ישראל`);
  }
  const [a, b] = [r.line[0], r.line[r.line.length - 1]];
  const from = nameAt(a[0], a[1]);
  const to = loop ? from : nameAt(b[0], b[1], KM(a[0], a[1], b[0], b[1]) > 1.5 ? from : "");
  const span = loop ? `סביב ${from}` : from === to ? `ליד ${from}` : `מ${from} ל${to}`;
  const title = o.source === "site" ? (loop ? `מסלול מ${from} וחזרה` : from === to ? `מסלול ליד ${from}` : span.slice(0, 1) === "מ" ? `מסלול ${span}` : span) : o.source === "computed" ? `מסלול מעגלי מ${from}` : o.whole && o.named ? o.base : `${o.base}: ${span}`;
  const stops = waterAlong(r.line, water);
  const dry = longestDry(stops, r.length);
  const steep = steepRuns(r.profile);
  // איפה כל עקיפה, לפי הצעד הראשון שלה
  const pos = new Map<Step, number>();
  let d = 0;
  for (const s of steps) {
    pos.set(s, d);
    d += g.len[s.e];
  }
  const near = nearTraining(r.line, rings);
  const m = Math.round;
  const regions = regionOf(r.line);
  const every = Math.max(1, Math.floor(r.profile.length / 48));
  const e: Entry = {
    slug: "", title, trail: o.base, from, to, source: o.source, osm: o.id || undefined, credit: o.credit, long: o.long || undefined,
    km: m(r.length / 100) / 10, up: m(r.up), down: m(r.down), min: m(r.minEle), max: m(r.maxEle),
    trailPct: m(100 * trail), pavedPct: m((100 * r.paved) / r.length), streetPct: m((100 * r.street) / r.length), markedPct: m((100 * r.marked) / r.length),
    busy: m(r.busy), shape: loop ? "loop" : "oneway", apart: m(1000 * KM(a[0], a[1], b[0], b[1])), regions,
    colours: Object.entries(r.colours).filter(([k, v]) => +k < 6 && v > 0.1 * r.length).sort((x, y) => y[1] - x[1]).map(([k]) => +k),
    level: levelOf(r, steep), steep: { pct: m(r.steep.pct), at: m(r.steep.at) }, steepRuns: steep.map((s) => ({ from: m(s.from), to: m(s.to), pct: m(s.pct) })),
    tech: r.techAt.filter(([x, y]) => y - x > 15).map(([x, y]) => [m(x), m(y)]),
    nomap: r.nomap?.filter(([x, y]) => y - x > 15).map(([x, y]) => [m(x), m(y)]),
    water: stops.map(({ at, dist, kind, name, n }) => ({ at: m(at), dist: m(dist), kind, name, n })), dry: [m(dry.from), m(dry.to)],
    pois: poisAlong(r.line), reserves: r.reserves, crossings: r.crossings.filter((x) => x.type === CROSS.ROAD).map((x) => m(x.at)), marked: r.crossings.filter((x) => x.type !== CROSS.ROAD).length,
    near: near ? { dist: m(near.dist), at: m(near.at) } : null,
    detours: o.detours.filter((x) => pos.has(x.step) && x.m > 60).map((x) => ({ at: m(pos.get(x.step)!), m: m(x.m), why: x.why })),
    cut: o.cut, start: [a[0], a[1]], end: [b[0], b[1]], repeated: m((100 * r.repeated) / r.length),
    spark: r.profile.filter((_, i) => i % every === 0).map(([, z]) => m(z)),
  };
  const out: Made = { ...e, route: { ...r, water: stops } as Route, cells: c, group: o.group };
  if (!o.hold && !o.note) made.push(out);
  return out;
}

/** מחבר חלקים שיש ביניהם קטע אסור קצר: מחפשים דרך עוקפת ברשת, שגם היא עומדת בכללים */
function joinRuns(g: Graph, pieces: { steps: Step[]; from: number; to: number }[], why: (a: number, b: number) => string): Run[] {
  const costs = edgeCosts(g, "medium");
  for (const e of g.nomap) costs[e] = 1e12; // קטע בלי דרך במפה הוא חלק מהמסלול שפורסם, ולא עקיפה
  const runs: Run[] = [];
  for (const p of pieces) {
    const last = runs[runs.length - 1];
    if (last) {
      const gap = p.from - last.to;
      const [a, b] = [end(g, last.steps[last.steps.length - 1]), begin(g, p.steps[0])];
      const way = a === b ? [] : gap <= DETOUR ? connect(g, a, b, 2 * Math.max(0, gap) + 250, costs) : null;
      if (way && way.every((s) => !g.nomap.has(s.e) && (g.kind[s.e] !== KIND.BUSY || g.len[s.e] < 60))) {
        const len = way.reduce((s, x) => s + g.len[x.e], 0);
        if (way.length) last.detours.push({ step: way[0], m: len, why: why(last.to, p.from) });
        last.steps.push(...way, ...p.steps);
        last.to = p.to;
        continue;
      }
    }
    runs.push({ steps: [...p.steps], from: p.from, to: p.to, detours: [] });
  }
  return runs;
}
type Part = { steps: Step[]; detours: Detour[]; before?: string; after?: string };
/** קטע ארוך לאורך כביש ראשי: חותכים שם, ומשאירים את מה שלפניו ואחריו */
function cutBusy(g: Graph, runs: Run[], length: number, why: (a: number, b: number) => string): Part[] {
  const parts: Part[] = [];
  runs.forEach((run, i) => {
    let cur: Part = { steps: [], detours: run.detours, before: run.from > 100 ? why(runs[i - 1]?.to ?? 0, run.from) || "none" : undefined };
    for (let a = 0; a < run.steps.length; ) {
      const busy = g.kind[run.steps[a].e] === KIND.BUSY;
      let b = a;
      let len = 0;
      while (b < run.steps.length && (g.kind[run.steps[b].e] === KIND.BUSY) === busy) len += g.len[run.steps[b++].e];
      if (busy && len > BUSY_CUT) {
        if (cur.steps.length) parts.push({ ...cur, after: "busy" });
        cur = { steps: [], detours: run.detours, before: "busy" };
      } else cur.steps.push(...run.steps.slice(a, b));
      a = b;
    }
    if (cur.steps.length) parts.push({ ...cur, after: run.to < length - 100 ? why(run.to, runs[i + 1]?.from ?? length) || "none" : undefined });
  });
  return parts;
}

// ---------- מסלולים שאתר אחר פרסם כקובץ: ההגדרות ----------
interface Site { key: string; name: string; /** תחילת הכתובת, ברירת המחדל desert */ slug?: string; /** רק מסלולים שלמים, וכל הסינון חל */ strict?: boolean; /** קטע אסור קצר עוקפים בדרך מותרת, גם במסלול עם אזהרה. אין עקיפה: המסלול לא נכנס */ detour?: boolean; url: string; tracks: string; show: number[]; /** מציגים את כולו, עם אזהרה */ marked: number[]; /** רשת העזר */ open: string; hold: string; /** שמות שנתנו ביד, לפי מספר הקובץ */ names?: Record<string, Partial<Pick<Entry, "title" | "from" | "to">>> }
const sites: Site[] = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], "utf8")) : [];

// ---------- קו שלם על הרשת ----------
interface Track { id: string; km: number; xy: Pt[]; z: number[]; why: number[]; base: number[] }
const warned: Made[] = [];
function holds(rings: Rings, x: number, y: number) {
  let odd = false;
  for (const r of rings)
    for (let i = 0; i + 3 < r.length; i += 2) if (r[i + 1] > y !== r[i + 3] > y && x < r[i] + ((y - r[i + 1]) / (r[i + 3] - r[i + 1])) * (r[i + 2] - r[i])) odd = !odd;
  return odd;
}
/** איפה הקו בתוך השטח: [ממטר, עד מטר]. רווח קצר מ-150 מטר נחשב חלק מהקטע */
function within(line: Route["line"], rings: Rings): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(1, Math.ceil((b[3] - a[3]) / 10));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      if (!holds(rings, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)) continue;
      const [lo, hi] = [a[3] + ((b[3] - a[3]) * k) / n, a[3] + ((b[3] - a[3]) * (k + 1)) / n];
      const last = out[out.length - 1];
      if (last && lo - last[1] < 150) last[1] = hi;
      else out.push([lo, hi]);
    }
  }
  return out.map(([a, b]) => [Math.round(a), Math.round(b)]);
}
const BARRIER = new Set(["motorway", "rail", "river", "fence", "border", "mines"]); // גם נגיעה אחת פוסלת
/** מה שלא ממלאים מהקובץ כשמותר לעקוף: רווח בלי סיבה, מחסום, שטח סגור, או בלי שביל בתוך שמורה */
const HARD = new Set(["motorway", "rail", "river", "fence", "mines", "gate", "water", "closed", "pit", "reserve", "access"]);
/** מניח קו שלם על הרשת. all: קטע שלא עובר את הסינון נשאר, על הקו המקורי, ונרשם ב-marks. אחרת הקו נחתך שם. */
function lay(t: Track, words: string[], all: boolean, tag: string, detour = false) {
  const reasons = all ? t.base : t.why;
  const pts = t.xy.map(([x, y]) => [x / 100, y / 100] as Pt);
  const g = graphAlong(pts);
  const kx = mLon(pts[0][1]);
  const far = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * M_LAT);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + far(pts[i], pts[i - 1]));
  const m = matchTrack(g, pts);
  /** מה יש בקובץ בין a ל-b: כמה מטרים מכל סיבה */
  const inside = (a: number, b: number) => {
    const c = new Map<string, number>();
    for (let i = 1; i < S.length; i++) {
      const d = Math.min(b, S[i]) - Math.max(a, S[i - 1]);
      if (d > 0) c.set(words[reasons[i - 1]], (c.get(words[reasons[i - 1]]) ?? 0) + d);
    }
    return c;
  };
  const why = (a: number, b: number): string => {
    const c = [...inside(a, b)].filter(([w, d]) => w && w !== "none" && (d > 30 || BARRIER.has(w))).sort((x, y) => y[1] - x[1]);
    return c[0]?.[0] ?? (inside(a, b).has("none") ? "none" : "");
  };
  const at = (s: number): [number, number, number] => {
    let i = 1;
    while (i < S.length - 1 && S[i] < s) i++;
    const f = S[i] > S[i - 1] ? Math.min(1, Math.max(0, (s - S[i - 1]) / (S[i] - S[i - 1]))) : 0;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f, t.z[i - 1] + (t.z[i] - t.z[i - 1]) * f];
  };
  const marks = new Map<Step, string>();
  /** הקו מהקובץ, בין שני צמתים. בלי צומת (קצה המסלול): צומת חדש */
  const fill = (a: number, b: number, v: number, w: number, note: string): Step[] => {
    const node = (s: number) => { const p = at(s); return g.addNode(Math.round(p[0]), Math.round(p[1]), p[2]); };
    const from = v < 0 ? node(a) : v;
    const to = w < 0 ? node(b) : w;
    const line: Pt[] = [[g.x[from], g.y[from]]];
    for (let i = 0; i < S.length; i++) if (S[i] > a && S[i] < b && far(pts[i], line[line.length - 1]) > 10) line.push([Math.round(pts[i][0]), Math.round(pts[i][1])]);
    if (line.length > 1 && far(line[line.length - 1], [g.x[to], g.y[to]]) < 10) line.pop();
    line.push([g.x[to], g.y[to]]);
    const n = Math.max(1, Math.round((b - a) / 40));
    const zs = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? g.z[from] : i === n ? g.z[to] : at(a + ((b - a) * i) / n)[2]));
    const jump = Math.max(far(line[0], at(a).slice(0, 2) as Pt), far(line[line.length - 1], at(b).slice(0, 2) as Pt));
    if (jump > 45) console.log("  !", tag, `קפיצה של ${Math.round(jump)} מטר בק"מ ${(a / 1000).toFixed(1)}`);
    const s: Step = { e: g.addPath(from, to, line.map((p) => p[0]), line.map((p) => p[1]), zs), rev: false };
    marks.set(s, note);
    return [s];
  };
  const src = m.pieces;
  const pieces: Match["pieces"] = [];
  const notes: string[] = [];
  let holes = 0; // רווח בלי סיבה: שתי דרכים שלא מחוברות במפה
  let last = 0;
  for (let i = 0; i <= src.length; i++) {
    const p = src[i];
    const [a, b] = [last, p ? p.from : m.length];
    if (b - a > 15 || (i > 0 && p && end(g, src[i - 1].steps.at(-1)!) !== begin(g, p.steps[0]))) {
      const w = why(a, b);
      if (b - a > 60) notes.push(`${(a / 1000).toFixed(1)}-${(b / 1000).toFixed(1)}: ${REASON[w]}`);
      if (all && !detour && !w && b - a > 15 && i && p) holes++;
      if ((all ? !(detour && (!w || HARD.has(w))) : w === "none") && (i === 0 ? b - a > 60 : p ? true : b - a > 60))
        pieces.push({ steps: fill(a, b, i ? end(g, src[i - 1].steps.at(-1)!) : -1, p ? begin(g, p.steps[0]) : -1, w), from: a, to: b });
    }
    if (p) {
      pieces.push(p);
      last = p.to;
    }
  }
  const runs = joinRuns(g, pieces, why);
  if (all && !detour && runs.length !== 1) throw new Error(`${tag}: יצא ב-${runs.length} חלקים`);
  return { g, m, pts, far, why, runs, marks, notes, holes };
}

// ---------- שביל ישראל, במקטעים המקובלים ----------
const INT = 282071;
/** כל המקטעים יחד. קטע של שביל צבוע או של שביל גולני שרובו שביל ישראל הוא כפילות, גם כשהוא מתחלק בין שני מקטעים */
const trailCells = new Set<string>();
const SAME_TRAIL = 0.65;
/** איפה השביל עובר ליד שטח צבאי, בלי להיכנס אליו. הסינון מרחיק את המסלולים כ-100 מטר מכל שטח צבאי, ולכן זו סיבה בפני עצמה */
function beside(line: Route["line"], t: Track, words: string[], fire: [number, number][]): [number, number, string][] {
  const hot = t.xy.slice(1).filter((_, i) => words[t.why[i]] === "military").map(([x, y]) => [x / 1e7, y / 1e7]);
  if (!hot.length) return [];
  const kx = mLon(line[0][1] * 1e5) * 1e5;
  const out: [number, number, string][] = [];
  for (let i = 1; i < line.length; i++) {
    const [x, y] = [(line[i][0] + line[i - 1][0]) / 2, (line[i][1] + line[i - 1][1]) / 2];
    if (!hot.some(([a, b]) => Math.hypot((a - x) * kx, (b - y) * 110900) < 40)) continue;
    const last = out[out.length - 1];
    if (last && line[i - 1][3] - last[1] < 150) last[1] = line[i][3];
    else out.push([line[i - 1][3], line[i][3], "beside"]);
  }
  // מה שבתוך שטח האש או צמוד לו כבר כתוב שם, והתיאום הוא על כל המסלול
  let left = out;
  for (const [a, b] of fire) left = left.flatMap(([x, y, w]) => (b <= x || a >= y ? [[x, y, w]] : [[x, a, w], [b, y, w]].filter(([p, q]) => +q > +p)) as [number, number, string][]);
  return left.filter(([a, b]) => b - a > 150 && !fire.some((f) => f[1] === a || f[0] === b)).map(([a, b, w]) => [Math.round(a), Math.round(b), w]);
}
/** מקטע שעובר את הסינון כולו נכנס לספרייה הרגילה. מקטע שלא עובר נשאר שלם, עם אזהרה, ונכנס רק לקובץ של האזהרות. */
function israelTrail(raw: Raw) {
  const { why: words, zones, tracks } = JSON.parse(readFileSync(process.argv[6], "utf8")) as { why: string[]; zones: Record<"fire" | "strip" | "js", Rings>; tracks: (Track & { to: [string, string]; road: [number, number] })[] };
  const mine = [tiles, has, water, places] as const;
  const dir = pathToFileURL(`${sites[0].open}/`);
  const other = <T>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const open = [dir, new Set(other<{ tiles: string[] }>("index.json").tiles), other<WaterRow[]>("water.json"), other<Place[]>("places.json").filter((p) => p[4] < 8)] as const;
  const put = (t: (typeof tracks)[number], l: ReturnType<typeof lay>, all: boolean) => {
    const [run] = l.runs;
    const e = add(l.g, run.steps, { base: "שביל ישראל", id: INT, group: `${INT}`, source: "marked", cut: {}, detours: run.detours, named: true, whole: false, signed: true, warned: true })!;
    e.stage = Number(t.id);
    e.slug = `israel-trail-${t.id}`;
    [e.from, e.to] = t.to;
    e.title = `שביל ישראל, מקטע ${t.id}: ${t.to[0]} עד ${t.to[1]}`;
    e.road = t.road;
    if (!all) return;
    let d = 0;
    const bad: [number, number, string][] = [];
    for (const s of run.steps) {
      const w = l.marks.get(s) ?? (l.g.kind[s.e] === KIND.BUSY ? "busy" : "");
      const [a, b] = [Math.round(d), Math.round((d += l.g.len[s.e]))];
      const last = bad[bad.length - 1];
      if (w && w !== "none") last?.[2] === w && a - last[1] < 60 ? (last[1] = b) : bad.push([a, b, w]);
    }
    e.marks = bad.filter(([a, b, w]) => b - a > (w === "busy" ? BUSY_CUT : 15));
    e.fire = within(e.route.line, zones.fire);
    e.strip = within(e.route.line, zones.strip);
    e.marks = [...e.marks, ...beside(e.route.line, t, words, e.fire)].sort((x, y) => x[0] - y[0]);
    const js = within(e.route.line, zones.js);
    if (js.length) {
      e.js = js;
      e.regions = [...e.regions.slice(0, 1), "יהודה ושומרון"];
    }
    for (const k of ["fire", "strip", "marks"] as const) if (!e[k]!.length) delete e[k];
    // יש שם שביל במפה. הוא רק לא עבר את הסינון, וזה כתוב ב-marks
    delete e.nomap;
    delete e.route.nomap;
    e.route.fire = e.fire;
    warned.push(e);
  };
  const onTrail = (e: Made) => e.cells.forEach((k) => trailCells.add(k));
  const later: typeof tracks = [];
  for (const t of tracks) {
    const l = lay(t, words, false, `שביל ישראל ${t.id}`);
    const [run] = l.runs;
    const whole = l.runs.length === 1 && run.from < 40 && run.to > l.m.length - 40 && cutBusy(l.g, l.runs, l.m.length, l.why).length === 1;
    if (whole) put(t, l, false);
    else {
      later.push(t);
      report.push({ name: `שביל ישראל, מקטע ${t.id}: ${t.to.join(" - ")}`, id: raw.id, km: t.km, why: `רק עם אזהרה. ${l.notes.join("; ") || "נעצר בכביש ראשי"}` });
    }
  }
  cache.clear();
  [tiles, has, water, places] = open;
  for (const t of later) put(t, lay(t, words, true, `שביל ישראל ${t.id}`), true);
  for (const e of made) if (e.stage) onTrail(e);
  cache.clear();
  [tiles, has, water, places] = mine;
}

// ---------- שבילים מסומנים ----------
const named = (r: Raw) => clean(r.tags["name:he"] ?? (/[א-ת]/.test(r.tags.name ?? "") ? r.tags.name : "") ?? "");
// שביל גולני חופף בחלקו לשבילים אחרים, ולכן הוא אחרון
const GOLANI = 11123868;
const order = (r: Raw) => (r.id === GOLANI ? 3 : r.id === 282071 ? 1 : named(r) ? 0 : 2);
raws.sort((a, b) => order(a) - order(b) || b.km - a.km);
let considered = 0;
/** שבילים שנשאר מהם קטע רציף של 7 עד 10 ק"מ */
const brief: Raw[] = [];
function marked(raw: Raw, short: boolean) {
  if (raw.id === INT && process.argv[6]) {
    israelTrail(raw);
    considered++;
    return;
  }
  const pts = raw.xy.map(([x, y]) => [x / 100, y / 100] as Pt);
  const g = graphAlong(pts);
  const closed = Math.hypot((pts[0][0] - pts[pts.length - 1][0]) * mLon(pts[0][1]), (pts[0][1] - pts[pts.length - 1][1]) * M_LAT) < 30;
  const m = match(g, pts, closed);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * mLon(pts[0][1]), (pts[i][1] - pts[i - 1][1]) * M_LAT));
  /** הסיבה העיקרית לאורך קטע שחסר ברשת */
  const why = (a: number, b: number): string => {
    const c = new Map<string, number>();
    for (let i = 1; i < S.length; i++) {
      const [lo, hi] = [Math.max(a - 3, S[i - 1]), Math.min(b + 3, S[i])];
      const w = WHY[raw.why[i - 1]];
      if (hi >= lo && w) c.set(w, (c.get(w) ?? 0) + Math.max(1, hi - lo));
    }
    return [...c].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
  };
  const name = named(raw);
  const colour = COLOUR[Math.min(6, g.colour[m.pieces[0]?.steps[0]?.e] ?? 0)];
  const base = name || (colour ? `שביל ${colour}` : "שביל מסומן");
  if (!short) considered++;
  if (!m.pieces.length) {
    report.push({ name: name || `שביל ${raw.id}`, id: raw.id, km: m.length / 1000, why: REASON[why(0, m.length)] });
    return;
  }
  // מעגל שנחתך: הסוף ממשיך להתחלה
  const pieces = m.pieces.map((p) => ({ ...p }));
  if (closed && pieces.length > 1 && pieces[0].from < 30 && pieces[pieces.length - 1].to > m.length - 30) {
    const last = pieces.pop()!;
    pieces[0] = { steps: [...last.steps, ...pieces[0].steps], from: last.from, to: pieces[0].to };
  }
  const parts = cutBusy(g, joinRuns(g, pieces, why), m.length, why);
  const size = (r: Part) => r.steps.reduce((s, x) => s + g.len[x.e], 0);
  const kept = parts.filter((r) => (short ? size(r) >= LEAST && size(r) < MIN : size(r) >= MIN));
  if (!short && parts.some((r) => size(r) >= LEAST && size(r) < MIN)) brief.push(raw);
  if (!short && !kept.length && brief.at(-1) === raw) return;
  const lost = m.gaps.reduce((s, [a, b]) => s + b - a, 0);
  if (!kept.length) {
    const c = new Map<string, number>();
    for (const [a, b] of m.gaps) c.set(why(a, b), (c.get(why(a, b)) ?? 0) + b - a);
    if (parts.some((x) => x.before === "busy" || x.after === "busy")) c.set("busy", 1e3);
    const top = [...c].sort((x, y) => y[1] - x[1]).map(([k]) => REASON[k]).slice(0, 2).join(", ");
    report.push({ name: name || `שביל ${raw.id}`, id: raw.id, km: m.length / 1000, why: m.length >= LEAST || lost > 200 ? `לא נשאר קטע רציף של 7 ק"מ. ${top}` : `קצר מ-7 ק"מ` });
    return;
  }
  const big = raw.km > LONG_TRAIL && !short;
  for (const run of kept) {
    const len = run.steps.reduce((s, x) => s + g.len[x.e], 0);
    const cut: Entry["cut"] = { ...(run.before ? { before: run.before } : {}), ...(run.after ? { after: run.after } : {}) };
    const whole = raw.parts === 1 && !cut.before && !cut.after && len > 0.85 * raw.km * 1000;
    const opt = { base, id: raw.id, group: `${raw.id}`, source: "marked" as const, detours: run.detours, named: !!name, signed: !!(raw.tags["osmc:symbol"] || raw.tags.colour) };
    if (!big) {
      const e = add(g, run.steps, { ...opt, cut, whole });
      // האורך הסופי נמדד על הקו שמוצג, והוא יכול לצאת מעט קצר מסכום הקשתות
      if (short && e && e.route.length < LEAST) {
        made.splice(made.indexOf(e), 1);
        report.push({ name: e.title, id: raw.id, km: e.route.length / 1000, why: `קצר מ-7 ק"מ` });
      }
      continue;
    }
    const secs = sections(g, run.steps);
    secs.forEach((s, k) => add(g, s, { ...opt, whole: false, cut: { before: k ? undefined : cut.before, after: k < secs.length - 1 ? undefined : cut.after } }));
    // וגם הקטע הרציף כולו, למי שמחפש 50 עד 100 ק"מ
    if (secs.length > 1 && len >= 45_000 && len <= MAX) add(g, run.steps, { ...opt, cut, whole: false, long: true });
  }
}
if (!ADD) for (const raw of raws) marked(raw, false);
if (!ADD) for (const d of dropped) report.push({ name: clean(d.tags["name:he"] ?? d.tags.name ?? "") || `שביל ${d.id}`, id: d.id, km: d.km, why: "מקוטע במפה: אין חלק רציף של 7 ק\"מ" });
const markedCount = made.length;

// ---------- מסלולים מעגליים שהמחולל חישב: כמעט אין שביל מסומן שחוזר להתחלה ----------
// המועמדים מגיעים מ-loops.ts, באותה תיקייה של routes.json. כאן בוחרים, מחשבים שוב ומכניסים.
const startPct = new Map(starts.map((s) => [`${s[1]},${s[2]}`, s[3]]));
const cands = ADD ? [] : (JSON.parse(readFileSync(new URL("loops.json", pathToFileURL(process.argv[2])), "utf8")) as Cand[]).map((c) => ({ ...c, head: c.name.startsWith("תחילת שביל"), region: regionOf([[c.lon, c.lat, 0, 0], [c.lon, c.lat, 0, 1]])[0] })).filter((c) => !POOR.test(c.name.replace(/^תחילת שביל מסומן ליד /, "")));
const rank = (c: Cand) => c.trail + c.marked - 2 * c.rep;
const loopRuns = new Map<string, { g: Graph; routes: Route[] }>();
function loopOf(c: Cand) {
  const k = `${c.lon},${c.lat},${c.ask}`;
  let r = loopRuns.get(k);
  if (!r) {
    const g = new Graph(tilesAround(index, c.lon, c.lat, radiusFor(c.ask, "loop")).map((n) => {
      const b = readFileSync(new URL(`${n}.bin`, data));
      return placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize);
    }));
    const res = generate(g, { lon: c.lon, lat: c.lat, km: c.ask, shape: "loop", climb: c.climb });
    if ("fail" in res) throw new Error(`${c.name} ${c.ask}: loops.json לא מתאים לרשת. להריץ שוב את loops.ts`);
    loopRuns.clear(); // זיכרון: רשת אחת בכל פעם
    loopRuns.set(k, (r = { g, routes: res.routes }));
  }
  if (Math.abs(r.routes[c.i].length / 1000 - c.km) > 0.05) throw new Error(`${c.name} ${c.ask}: loops.json לא מתאים לרשת. להריץ שוב את loops.ts`);
  return r;
}
const taken = new Map<string, number>();
const perStart = new Map<string, number>();
const chosen: (typeof cands)[number][] = [];
/** כבר יש מסלול באורך דומה שיוצא מאותה סביבה */
const nearby = (c: Cand) => chosen.some((o) => Math.abs(o.km - c.km) < 0.15 * c.km && KM(o.lon, o.lat, c.lon, c.lat) < 4);
function addLoop(c: (typeof cands)[number], k: string) {
  const { g, routes } = loopOf(c);
  const r = routes[c.i];
  const e = add(g, r.steps, { base: "מסלול מחושב", id: 0, group: `loop ${c.name}`, source: "computed", cut: {}, detours: [], named: false, whole: false, signed: true });
  if (!e) return;
  // נקודה ליד מקום היא לא המקום עצמו
  const at = clean(c.name.replace(/^תחילת שביל מסומן ליד /, ""));
  e.from = e.to = c.head ? `ליד ${at}` : at;
  e.title = c.head ? `מסלול מעגלי ליד ${at}` : `מסלול מעגלי מ${at}`;
  taken.set(k, (taken.get(k) ?? 0) + 1);
  perStart.set(c.name, (perStart.get(c.name) ?? 0) + 1);
  chosen.push(c);
}
// סבב ראשון: אחד בכל אזור ובכל מרחק, הטוב ביותר
const strict = cands.filter((c) => c.i === 0 && [12, 20, 30].includes(c.ask) && !c.head && startPct.get(`${c.lon},${c.lat}`)! >= 85 && c.trail >= 0.85 && c.marked >= 0.5 && c.rep <= 0.15 && c.busy <= 50 && !c.open);
for (const c of strict.sort((a, b) => rank(b) - rank(a))) {
  const k = `${c.region} ${c.ask}`;
  if (!taken.get(k)) addLoop(c, k);
}
// סבב שני: עוד מעגליים בכל טווח מרחקים. בשרון יותר, כי אין בו כמעט שביל ארוך מסומן
type Band = [from: number, to: number, each: number, busy: number];
const BANDS: Band[] = [[10, 15, 2, 50], [15, 22, 2, 50], [22, 35, 2, 50], [35, 50, 2, 100], [50, 70, 2, 150], [70, 100, 1, 150]];
function loops([lo, hi, each, busy]: Band) {
  const pool = cands.filter((c) => c.km >= lo && c.km < hi && c.km <= 100 && c.trail >= 0.8 && c.marked >= (c.region === "השרון" ? 0.35 : 0.5) && c.rep <= 0.12 && c.busy <= busy && !c.open);
  for (const c of pool.sort((a, b) => rank(b) - rank(a))) {
    const k = `${c.region} ${lo}+`;
    if ((taken.get(k) ?? 0) >= (c.region === "השרון" && hi <= 50 ? 3 : each) || (perStart.get(c.name) ?? 0) >= 3 || nearby(c)) continue;
    addLoop(c, k);
  }
}
BANDS.forEach(loops);

// ---------- מסלולים שאתר אחר פרסם כקובץ ----------
const siteReport: Record<string, unknown>[] = [];
for (const site of ADD ? [] : sites) {
  const { why: words, zones, tracks } = JSON.parse(readFileSync(site.tracks, "utf8")) as { why: string[]; zones: Record<"fire" | "strip" | "js", Rings>; tracks: Track[] };
  const mine = [tiles, has, water, places] as const;
  const dir = pathToFileURL(`${site.open}/`);
  const other = <T>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const open = [dir, new Set(other<{ tiles: string[] }>("index.json").tiles), other<WaterRow[]>("water.json"), other<Place[]>("places.json").filter((p) => p[4] < 8)] as const;
  let wasAll = false;
  for (const t of tracks.sort((a, b) => Number(site.marked.includes(+a.id)) - Number(site.marked.includes(+b.id)))) {
    const id = Number(t.id);
    const all = site.marked.includes(id);
    const show = all || site.show.includes(id);
    if (all !== wasAll) cache.clear();
    wasAll = all;
    [tiles, has, water, places] = all ? open : mine;
    const { g, m, pts, far, why, marks, notes, holes, runs: laid } = lay(t, words, all, `${site.key} ${id}`, site.detour);
    let runs = laid;
    // מעגל שנחתך: הסוף ממשיך להתחלה
    if (runs.length > 1 && runs[0].from < 60 && runs.at(-1)!.to > m.length - 60 && far(pts[0], pts[pts.length - 1]) < 100) {
      const [first, tail] = [runs[0], runs.at(-1)!];
      const [j] = joinRuns(g, [{ ...tail, from: 0, to: 0 }, { ...first, from: 100, to: 200 }], why);
      if (j.to === 200) runs = [{ steps: j.steps, from: tail.from, to: first.to, detours: [...tail.detours, ...first.detours, ...j.detours] }, ...runs.slice(1, -1)];
    }
    const wrapped = runs.length > 0 && runs[0].from > runs[0].to;
    const parts = all ? runs.map((x): Part => ({ steps: x.steps, detours: x.detours, ...(site.detour ? { before: x.from > 100 ? why(0, x.from) || "none" : undefined, after: x.to < m.length - 100 ? why(x.to, m.length) || "none" : undefined } : {}) })) : cutBusy(g, wrapped ? [{ ...runs[0], to: m.length }] : runs, m.length, why);
    if (wrapped && parts.length) {
      const [f, l] = [parts[0], parts.at(-1)!];
      const [g0, g1] = [m.pieces.find((p) => p.from >= runs[0].from - 1), runs[0].to];
      f.before ??= why(g1, g0?.from ?? m.length) || "none";
      l.after ??= why(g1, runs[1]?.from ?? runs[0].from) || "none";
    }
    const long = (p: Part) => p.steps.reduce((s, x) => s + g.len[x.e], 0);
    const broken = site.strict && show && (holes > 0 || parts.length !== 1 || !!parts[0].before || !!parts[0].after);
    const kept = broken ? [] : parts.filter((p) => all || long(p) >= MIN);
    kept.forEach((p, i) => {
      const e = add(g, p.steps, {
        base: `${site.name} ${id}`, id: 0, group: `${site.key} ${id}`, source: "site", detours: p.detours, named: false, whole: false, signed: true, hold: !show, warned: all, strict: site.strict,
        cut: { ...(p.before ? { before: p.before } : {}), ...(p.after ? { after: p.after } : {}) },
      });
      if (!e) return;
      e.trail = "";
      Object.assign(e, site.names?.[id]);
      e.osm = undefined;
      e.slug = `${site.slug ?? "desert"}-${id}${kept.length > 1 ? `-${i + 1}` : ""}`;
      const bad: { from: number; to: number; why: string }[] = [];
      let d = 0;
      for (const s of p.steps) {
        const w = marks.get(s);
        if (w) bad.push({ from: Math.round(d), to: Math.round(d + g.len[s.e]), why: w });
        d += g.len[s.e];
      }
      if (all) {
        e.fire = within(e.route.line, zones.fire);
        e.strip = within(e.route.line, zones.strip);
        const js = within(e.route.line, zones.js);
        if (js.length) {
          e.js = js;
          e.regions = [...e.regions.slice(0, 1), "יהודה ושומרון"];
        }
        e.marks = bad.filter((x) => x.why && x.why !== "none" && x.to - x.from > 15).map((x) => [x.from, x.to, x.why]);
        for (const k of ["fire", "strip", "marks"] as const) if (!e[k]!.length) delete e[k];
        e.route.fire = e.fire;
        warned.push(...made.splice(made.indexOf(e), 1));
      }
      siteReport.push({ site: site.key, file: id, show, slug: e.slug, title: e.title, fileKm: t.km, km: e.km, up: e.up, down: e.down, shape: e.shape, repeated: e.repeated, level: e.level, trailPct: e.trailPct, nomap: e.nomap ?? [], fire: e.fire, strip: e.strip, js: e.js, cut: e.cut, detours: e.detours, near: e.near, crossings: e.crossings.length, busy: e.busy, reserves: e.reserves, regions: e.regions, notes, marks: bad });
      if (!show) {
        const { route, cells: _c, group: _g, ...plain } = e;
        mkdirSync(site.hold, { recursive: true });
        writeFileSync(`${site.hold}/${e.slug}.json`, JSON.stringify({ entry: plain, marks: bad, notes, route: pack(route) }));
      }
    });
    if (!kept.length) siteReport.push({ site: site.key, file: id, show, fileKm: t.km, title: "", km: Math.round(Math.max(0, ...parts.map(long)) / 100) / 10, notes, none: true, gaps: m.gaps.map((x) => x.map(Math.round)), parts: parts.map((p) => [Math.round(long(p)), p.before, p.after]) });
  }
}
[tiles, has, water, places] = [data, new Set<string>(index.tiles), json<WaterRow[]>("water.json"), json<Place[]>("places.json").filter((p) => p[4] < 8)];
if (sites.length && !ADD) writeFileSync(process.argv[4].replace(/\.json$/, "") + "-report.json", JSON.stringify(siteReport, null, 1));

const slugify = (s: string) => s.toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");

// ---------- סינגלים ומסלולי אופניים מהמפה ----------
let shortBikes = () => {};
interface Single { id: number; part: number; parts: number; name: string; tags: Record<string, string>; km: number; comp: number; single: number; ride?: "cw" | "ccw" | "oneway"; /** מה שכתוב במפה על המסלול, ואם זה אומר שאסור להיכנס */ shut?: [string, boolean]; xy: Pt[]; why: number[]; base: number[] }
const bikes = process.argv[5] ? (JSON.parse(readFileSync(process.argv[5], "utf8")) as { why: string[]; zones: Record<"fire" | "strip" | "js", Rings>; /** שטחי A ו-B: לא מציעים להתחיל או לסיים ליד יישוב שם */ ab: Rings; routes: Single[]; dropped: { id: number; name: string; km: number; why: string }[] }) : null;
const bikeName = (s: Single) => {
  const n = clean(s.name.replace(/\(סינגל\)\s*/, "").replace(/\s*\(IBT\)/, ""));
  return !/[א-ת]/.test(n) ? "" : /\(IBT\)/.test(s.name) && !n.startsWith("סינגל") ? `שביל ישראל לאופניים, ${n}` : /^(סינגל|שביל|סובב|מעלה|דרך|מסלול|טבעת|טיילת)/.test(n) ? n : `סינגל ${n}`;
};
const bikeSlug = (s: Single) => `bike-${slugify((s.tags["name:en"] ?? "").replace(/single ?(track|trek|trail)?|trail/gi, "")) || s.id}`;
if (bikes && !ADD) {
  const mine = [tiles, has, water, places] as const;
  const dir = pathToFileURL(`${sites[0].open}/`);
  const other = <T>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const open = [dir, new Set(other<{ tiles: string[] }>("index.json").tiles), other<WaterRow[]>("water.json"), other<Place[]>("places.json").filter((p) => p[4] < 8 && !holds(bikes.ab, p[2], p[3]))] as const;
  for (const d of bikes.dropped) report.push({ name: d.name || `מסלול אופניים ${d.id}`, id: d.id, km: d.km, why: `אופניים: ${d.why}` });
  /** החלקים של המסלול על הרשת, באותם כללים של שביל מסומן */
  const fit = (s: Single, reasons: number[]) => {
    const pts = s.xy.map(([x, y]) => [x / 100, y / 100] as Pt);
    const g = graphAlong(pts);
    const kx = mLon(pts[0][1]);
    const far = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * M_LAT);
    const closed = far(pts[0], pts[pts.length - 1]) < 60;
    const m = match(g, pts, closed);
    const S = [0];
    for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + far(pts[i], pts[i - 1]));
    const why = (a: number, b: number): string => {
      const c = new Map<string, number>();
      for (let i = 1; i < S.length; i++) {
        const [lo, hi] = [Math.max(a - 3, S[i - 1]), Math.min(b + 3, S[i])];
        const w = bikes.why[reasons[i - 1]];
        if (hi >= lo && w) c.set(w, (c.get(w) ?? 0) + Math.max(1, hi - lo));
      }
      return [...c].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
    };
    const pieces = m.pieces.map((p) => ({ ...p }));
    if (closed && pieces.length > 1 && pieces[0].from < 60 && pieces[pieces.length - 1].to > m.length - 60) {
      const last = pieces.pop()!;
      if (end(g, last.steps.at(-1)!) === begin(g, pieces[0].steps[0])) pieces[0] = { steps: [...last.steps, ...pieces[0].steps], from: last.from, to: pieces[0].to };
      else pieces.push(last);
    }
    const all = cutBusy(g, joinRuns(g, pieces, why), m.length, why).map((p) => ({ ...p, m: p.steps.reduce((t, x) => t + g.len[x.e], 0) }));
    const c = new Map<string, number>();
    for (const [a, b] of m.gaps) c.set(why(a, b), (c.get(why(a, b)) ?? 0) + b - a);
    return { g, parts: all.filter((p) => p.m >= MIN_BIKE), top: [...c].sort((x, y) => y[1] - x[1]).map(([k]) => REASON[k]).slice(0, 2).join(", ") };
  };
  const wide: Single[] = []; // 7 עד 10 ק"מ, ורובם לא שביל צר: בסבב האחרון
  const put = (s: Single, f: ReturnType<typeof fit>, all: boolean, short = false) => {
    for (const p of short ? f.parts.filter((p) => p.m >= LEAST && p.m < MIN) : f.parts) {
      const cut: Entry["cut"] = { ...(p.before ? { before: p.before } : {}), ...(p.after ? { after: p.after } : {}) };
      const name = bikeName(s);
      const e = add(f.g, p.steps, {
        base: name || "מסלול אופניים", id: s.id, group: `bike ${s.id}${all ? " all" : ""}`, source: "bike", detours: p.detours, named: !!name, signed: true, cut,
        whole: s.parts === 1 && p.m > 0.85 * s.km * 1000, warned: all,
      });
      if (!e) continue;
      // עד 7 ק"מ נכנסים רק סינגלים, ולא שבילי אופניים על דרכי עפר
      if (!short && e.km < MIN / 1000 && s.single < 50 && !e.trail.includes("סינגל")) {
        made.splice(made.indexOf(e), 1);
        if (e.route.length < LEAST) report.push({ name: e.title, id: s.id, km: e.km, why: "אופניים: קצר מ-7 ק\"מ, ורובו לא שביל צר" });
        else if (!wide.includes(s)) wide.push(s);
        continue;
      }
      e.title = e.title.replace(/ המלא: /, ": ");
      e.single = s.single;
      e.ride = s.ride;
      e.route.off = []; // אצל רוכבים אין הבדל בין מסומן ללא מסומן: כל הקו הוא המסלול שלהם
      e.colours = [];
      if (!all) continue;
      e.fire = within(e.route.line, bikes.zones.fire);
      e.strip = within(e.route.line, bikes.zones.strip);
      const js = within(e.route.line, bikes.zones.js);
      if (js.length) {
        e.js = js;
        const most = js.reduce((t, [a, b]) => t + b - a, 0) > e.route.length / 2;
        e.regions = [...(most ? [] : e.regions.slice(0, 1)), "יהודה ושומרון"];
      }
      for (const k of ["fire", "strip"] as const) if (!e[k]!.length) delete e[k];
      made.splice(made.indexOf(e), 1);
      if (!e.fire && !e.strip && !e.js) continue; // החלק הזה עבר את הסינון, והוא כבר בספרייה הרגילה
      e.route.fire = e.fire;
      e.slug = `${bikeSlug(s)}-full${f.parts.length > 1 ? `-${f.parts.indexOf(p) + 1}` : ""}`;
      warned.push(e);
    }
  };
  // מסלולים שנחתכו הרבה בגלל שטח צבאי, גבול או יהודה ושומרון: גם שלמים, עם אזהרה
  const later: Single[] = [];
  const km = new Map<Single, number>();
  cache.clear();
  for (const s of bikes.routes.filter((x) => !x.shut).sort((a, b) => b.comp - a.comp)) {
    const f = fit(s, s.why);
    km.set(s, f.parts.reduce((t, p) => t + p.m, 0));
    const zone = s.why.some((w) => ["border", "military"].includes(bikes.why[w]));
    if (zone && !process.argv[7]) later.push(s);
    else if (!f.parts.length) report.push({ name: bikeName(s) || `מסלול אופניים ${s.id}`, id: s.id, km: s.comp, why: `אופניים: לא נשאר קטע רציף של 5 ק"מ. ${f.top}` });
    put(s, f, false);
  }
  cache.clear();
  [tiles, has, water, places] = open;
  for (const s of later) {
    const f = fit(s, s.base);
    const long = f.parts.reduce((t, p) => t + p.m, 0);
    if (!f.parts.length) report.push({ name: bikeName(s) || `מסלול אופניים ${s.id}`, id: s.id, km: s.comp, why: `אופניים, עם אזהרה: לא נשאר קטע רציף של 5 ק"מ. ${f.top}` });
    else if (km.get(s)! < 0.8 * long) put(s, f, true);
  }
  cache.clear();
  [tiles, has, water, places] = mine;
  shortBikes = () => wide.forEach((s) => put(s, fit(s, s.why), false, true));
}

for (const e of warned) if (made.includes(e)) made.splice(made.indexOf(e), 1);

// ---------- 7 עד 10 ק"מ: אחרי כל השאר, כדי שאף מסלול קיים לא ייצא כי הוא חופף למסלול קצר ----------
const long = made.length;
for (const raw of brief) marked(raw, true);
shortBikes();
cache.clear();
loops([LEAST / 1000, 10, 2, 50]);
cache.clear();
const shorts = new Set(made.slice(long));
console.log("7-10:", tallyOf([...shorts].map((e) => e.source)));

// ---------- מסלולים שפורסמו ולא עוברים את הסינון: שלמים, עם הערות ----------
const COVER = 0.97; // פחות מזה מהמסלול כבר בספרייה: משהו נחתך ממנו, והוא נכנס גם שלם
const TWIN = 0.9; // כל אחד משני המסלולים עובר לפחות ב-90% מהשני: אותו מסלול
/** הקו בריבועים של 50 מטר, ונקודה כל 25 מטר */
type Fine = { at: string[]; cells: Set<string>; box: number[] };
const fines = new Map<Made, Fine>();
function fine(e: Made): Fine {
  let f = fines.get(e);
  if (!f) {
    const at: string[] = [];
    const cells = new Set<string>();
    const { line } = e.route;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.ceil((b[3] - a[3]) / 25));
      for (let k = 0; k < n; k++) {
        const [x, y] = [Math.round(((a[0] + ((b[0] - a[0]) * k) / n) * 94_800) / 50), Math.round(((a[1] + ((b[1] - a[1]) * k) / n) * 110_900) / 50)];
        at.push(`${x},${y}`);
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) cells.add(`${x + u},${y + v}`);
        box[0] = Math.min(box[0], x), box[1] = Math.min(box[1], y), box[2] = Math.max(box[2], x), box[3] = Math.max(box[3], y);
      }
    }
    fines.set(e, (f = { at, cells, box }));
  }
  return f;
}
function tallyOf(l: string[]) { const c: Record<string, number> = {}; for (const k of l) c[k] = (c[k] ?? 0) + 1; return c; }
const share = (a: Fine, b: Fine[]) => a.at.filter((k) => b.some((x) => x.cells.has(k))).length / a.at.length;
/** החלקים של אותו מסלול שעברו את הסינון ונמצאים בספרייה הרגילה */
const owners = new Map<Made, Made[]>();
let saveWhole = () => {};
const wholeReport: { id: string; km: number; slug?: string; out?: string }[] = [];
/** מה שכבר בספרייה, כמו שהוא. entry ו-line נכתבים בחזרה בלי שינוי */
type Ready = { entry: Entry; line: number[]; route: Packed };
const ready: { lib: string; warned: Ready[] } = { lib: "", warned: [] };
const isReady = new Set<Made>();
if (ADD) {
  const at = (u: string) => readFileSync(new URL(`../../src/data/${u}`, import.meta.url), "utf8");
  const as = (entry: Entry, route: Packed): Made => ({ ...structuredClone(entry), route: unpack(route) as Made["route"], cells: new Set(), group: "ready" });
  ready.lib = at("trail-library.json");
  ready.warned = (JSON.parse(at("trail-warned.json")) as { routes: Ready[] }).routes;
  for (const e of (JSON.parse(ready.lib) as { routes: Entry[] }).routes) made.push(as(e, json<Packed>(`routes/${e.slug}.json`)));
  for (const w of ready.warned) warned.push(as(w.entry, w.route));
  for (const e of [...made, ...warned]) isReady.add(e);
  console.log("already in:", made.length, "+", warned.length);
}
if (process.argv[7]) {
  const { tracks, stop } = JSON.parse(readFileSync(process.argv[7], "utf8")) as { tracks: Track[]; stop: { id: string; km: number }[] };
  const names = process.argv[8] ? (JSON.parse(readFileSync(process.argv[8], "utf8")) as Record<string, Partial<Entry>>) : {};
  const mine = [tiles, has, water, places] as const;
  const dir = pathToFileURL(`${sites[0].open}/`);
  const other = <T>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  cache.clear();
  [tiles, has, water, places] = [dir, new Set(other<{ tiles: string[] }>("index.json").tiles), other<WaterRow[]>("water.json"), other<Place[]>("places.json").filter((p) => p[4] < 8 && !holds(bikes!.ab, p[2], p[3]))];
  for (const x of stop) wholeReport.push({ id: x.id, km: x.km, out: "stop" });
  const extra = ADD ? (JSON.parse(readFileSync(new URL("add.json", pathToFileURL(process.argv[7])), "utf8")) as Record<string, { source: Entry["source"]; osm?: number; name?: string; single?: number }>) : {};
  const taken = new Set(ADD ? [...made, ...warned].map((e) => e.slug) : []);
  const kind = (t: Track) => (/^[a-z]+-/.test(t.id) ? 0 : /^\d/.test(t.id) ? 1 : t.id[0] === "m" ? 2 : 3);
  const ORDER = [0, 3, 2, 1]; // מסלול עם שם מהמפה לפני קובץ בלי שם
  const twins: [(typeof wholeReport)[number], Made][] = [];
  const stageFines = [...made, ...warned].filter((e) => e.stage).map(fine);
  // מי שכבר יש לו דף קודם לחדשים: מסלול חדש שדומה לו הוא הכפילות, ולא להפך
  let pages = new Set<string>();
  try { pages = new Set((JSON.parse(readFileSync(new URL("../../src/data/trail-warned.json", import.meta.url), "utf8")) as { routes: { entry: Entry }[] }).routes.map((w) => w.entry.slug)); } catch { /* הרצה ראשונה */ }
  const fresh = (t: Track) => +(ADD || kind(t) === 1 ? !pages.has(`route-${t.id}`) : kind(t) > 1 && t.km < MIN / 1000 && !(kind(t) === 3 && bikes!.routes.some((q) => `b${q.id}.${q.part}` === t.id && (q.single >= 50 || q.name.includes("סינגל")))));
  for (const t of tracks.sort((a, b) => fresh(a) - fresh(b) || ORDER[kind(a)] - ORDER[kind(b)] || a.km - b.km)) {
    const isNew = !!fresh(t);
    const k = kind(t);
    const [id, part] = t.id.slice(1).split(".").map(Number);
    const raw = k === 2 ? raws.find((q) => q.id === id && q.part === part)! : undefined;
    const single = k === 3 ? bikes!.routes.find((q) => q.id === id && q.part === part)! : undefined;
    const group = raw ? `${id}` : single ? `bike ${id}` : `whole ${t.id}`;
    const pieces = ADD ? (raw || single ? [...made, ...warned].filter((e) => isReady.has(e) && e.osm === id) : []) : k ? made.filter((e) => e.group === group && !e.stage) : made.filter((e) => e.slug === t.id);
    const out = (km: number, why: string) => {
      wholeReport.push({ id: t.id, km: Math.round(km * 10) / 10, out: why });
      report.push({ name: (raw && named(raw)) || (single && bikeName(single)) || t.id, id: raw || single ? id : 0, km, why: `שלם, עם הערות: ${why}` });
    };
    if (t.km < LEAST_WHOLE / 1000 - 0.3) {
      out(t.km, "קצר מדי");
      continue;
    }
    const { g, runs: [run] } = lay(t, [""], true, t.id);
    const long = run.steps.reduce((s, x) => s + g.len[x.e], 0) > MAX;
    const parts = long && raw && !ADD ? sections(g, run.steps) : [run.steps];
    const name = raw ? named(raw) : single ? bikeName(single) : "";
    parts.forEach((steps, i) => {
      const e = add(g, steps, {
        base: name || (raw ? "שביל מסומן" : single ? "מסלול אופניים" : t.id), id: raw || single ? id : 0, group, source: raw ? "marked" : single ? "bike" : "site", cut: {}, detours: [], named: !!name,
        whole: parts.length === 1 && (raw ?? single)?.parts === 1, signed: raw ? !!(raw.tags["osmc:symbol"] || raw.tags.colour) : true, note: true,
      })!;
      const f = fine(e);
      if (single ? e.km < MIN_BIKE / 1000 : e.route.length < LEAST_WHOLE) return out(e.route.length / 1000, "קצר מדי");
      const mine = isNew ? pieces : pieces.filter((p) => !shorts.has(p));
      if (!ADD && mine.length && share(f, mine.map(fine)) >= COVER && !(parts.length === 1 && pieces.some((p) => p.cut.before || p.cut.after || p.detours.length))) return out(e.km, "כבר בספרייה, שלם");
      const near = (o: Made) => { const q = fine(o).box; return q[0] <= f.box[2] && f.box[0] <= q[2] && q[1] <= f.box[3] && f.box[1] <= q[3]; };
      const twin = [...made, ...warned].find((o) => (ADD || !pieces.includes(o)) && (isNew || !shorts.has(o)) && (ADD || !single || o.source === "bike") && near(o) && share(f, [fine(o)]) > TWIN && share(fine(o), [f]) > TWIN);
      if (twin) return out(e.km, `כפילות של "${twin.title}"`), void twins.push([wholeReport.at(-1)!, twin]);
      if (raw && id !== INT && e.km < 100 && share(f, stageFines) > TWIN) return out(e.km, "כפילות של שביל ישראל");
      const n = parts.length > 1 ? `-${i + 1}` : (raw ?? single) && (raw ?? single)!.parts > 1 ? `-${part + 1}` : "";
      e.slug = raw ? `${slugify(raw.tags["name:en"] ?? "") || `marked-${id}`}-full${n}` : single ? `${bikeSlug(single)}-full${n}` : k ? `route-${t.id}` : `${t.id}-full`;
      if (raw && parts.length > 1 && raw.parts > 1) e.slug = e.slug.replace(/-full.*/, `-full-${part + 1}-${i + 1}`);
      // שני שבילים עם אותו שם באנגלית: הכתובת נשארת אצל מי שכבר יש לו דף
      if ((raw || single) && warned.some((o) => o.slug === e.slug)) e.slug = e.slug.replace("-full", `-${id}-full`);
      if (!raw && !single) (e.trail = ""), (e.osm = undefined);
      Object.assign(e, names[t.id]);
      // רק חלקים שהמסלול הזה באמת עובר בהם. לשביל ארוך יש במפה כמה קווים נפרדים
      const inner = ADD ? pieces.filter((p) => near(p) && share(fine(p), [f]) > TWIN) : pieces;
      if (ADD) {
        // כתובת פנויה, שלא הייתה אף פעם של מסלול אחר
        const base = raw ? slugify(raw.tags["name:en"] ?? "") || `marked-${id}` : single ? bikeSlug(single) : `route-${t.id}`;
        const many = (raw ?? single) && (raw ?? single)!.parts > 1 ? `-${part + 1}` : "";
        const full = pieces.length ? "-full" : "";
        e.slug = [`${base}${full}${many}`, `${base}-whole${many}`, `${base}-${id}${many}`, `${base}-${id}-whole${many}`].find((s) => !taken.has(s))!;
        taken.add(e.slug);
        const x = extra[t.id];
        if (x) {
          e.source = x.source;
          if (x.osm) e.osm = x.osm;
          if (x.osm) e.trail = x.name || (x.source === "bike" ? "מסלול אופניים" : "שביל מסומן");
          if (x.name) e.title = x.name;
          if (x.source === "bike") Object.assign(e, { single: x.single, colours: [] }), (e.route.off = []);
          if (x.source === "computed" && e.shape === "loop") e.title = `מסלול מעגלי מ${e.from}`;
        }
        if (e.title === name && inner.some((p) => p.km < e.km * 0.97)) e.title += ", המסלול המלא";
      } else if (pieces.length) {
        e.of = pieces.map((p) => p.slug).filter(Boolean); // לשבילים ולסינגלים הכתובת נקבעת רק בהמשך
        e.title += parts.length > 1 ? ", כולל הקטעים שנחתכו" : ", המסלול המלא";
      }
      // הקו של שביל מסומן הוא השביל עצמו, גם בקטע שהרשת שלנו לא מכירה
      if (raw && e.route.nomap?.length) {
        e.route.off = e.route.nomap.reduce<[number, number][]>((l, [x, y]) => l.flatMap(([a, b]) => ([[a, Math.min(b, x)], [Math.max(a, y), b]] as [number, number][]).filter(([p, q]) => q - p > 30)), e.route.off);
        e.markedPct = Math.round(100 - e.route.off.reduce((s, [a, b]) => s + b - a, 0) / e.km / 10);
      }
      if (single) Object.assign(e, { single: single.single, ride: single.ride, colours: [] }), (e.route.off = []);
      if (single?.shut) e.shut = single.shut;
      e.group = `${group} full`;
      warned.push(e);
      owners.set(e, inner);
      wholeReport.push({ id: t.id, km: e.km, slug: e.slug });
    });
  }
  cache.clear();
  [tiles, has, water, places] = mine;
  // הכתובות של השבילים והסינגלים נקבעות רק בהמשך
  saveWhole = () => {
    for (const [x, o] of twins) x.out += ` (${o.slug})`;
    writeFileSync(process.argv[7].replace(/\.json$/, "") + "-report.json", JSON.stringify(wholeReport, null, 1));
  };
}

// ---------- כותרות ומזהים ----------
const english = new Map(raws.map((r) => [r.id, slugify(r.tags["name:en"] ?? "")]));
const outFile = new URL("../../src/data/trail-library.json", import.meta.url);
let old: Entry[] = [];
try { old = (JSON.parse(readFileSync(outFile, "utf8")) as { routes: Entry[] }).routes; } catch { /* הרצה ראשונה */ }
if (!bikes && old.some((e) => e.source === "bike")) throw new Error("בספרייה יש מסלולי אופניים, ובלי singles.json הם יימחקו");
if (!ADD && !process.argv[6] && old.some((e) => e.stage)) throw new Error("בספרייה יש את מקטעי שביל ישראל, ובלי israel.json הם יימחקו");
if (!sites.length && old.some((e) => e.source === "site")) throw new Error("בספרייה יש מסלולים מאתרים אחרים, ובלי sites.json הם יימחקו");
const used = new Set<string>([...made, ...warned].filter((e) => e.slug).map((e) => e.slug));
// רענון של המפה לא משנה כתובת: מסלול מאותו שביל שמתחיל ונגמר באותו מקום שומר על המזהה שלו. קודם התאמה מדויקת, ואז קרובה
for (const [far, dkm] of [[0.05, 0.11], [1, 2]])
  for (const e of made) {
    if (e.slug) continue;
    const same = old.find((o) => o.osm === e.osm && o.source === e.source && !!o.long === !!e.long && !used.has(o.slug) && KM(...o.start, ...e.start) < far && KM(...o.end, ...e.end) < far && Math.abs(o.km - e.km) < dkm);
    if (same) used.add((e.slug = same.slug));
  }
// כתובת של מסלול שיצא מהספרייה לא עוברת למסלול אחר
for (const o of old) used.add(o.slug);
for (const e of made) {
  if (e.slug) continue;
  const base = e.source === "bike" ? bikeSlug(bikes!.routes.find((s) => s.id === e.osm)!) : e.source === "computed" ? `loop-${Math.round(e.km)}km` : `${english.get(e.osm!) || `marked-${e.osm}`}${e.long ? "-long" : ""}`;
  const alone = (e.source === "marked" || e.source === "bike") && made.filter((o) => o.osm === e.osm && !!o.long === !!e.long).length === 1;
  let s = alone ? base : `${base}-1`;
  for (let i = 1; used.has(s); i++) s = `${base}-${i}`;
  used.add((e.slug = s));
}
saveWhole();
for (const [e, own] of owners) if (own.length) e.of = own.map((p) => p.slug);
// מסלול שכבר היה בספרייה שומר על השם שלו, גם אם נכנס אחריו מסלול עם אותו שם
const warnedFile = new URL("../../src/data/trail-warned.json", import.meta.url);
try { old.push(...(JSON.parse(readFileSync(warnedFile, "utf8")) as { routes: { entry: Entry }[] }).routes.map((w) => w.entry)); } catch { /* הרצה ראשונה */ }
const before = new Map(old.map((o) => [o.slug, o]));
const kept = new Set<Made>();
for (const e of [...made, ...warned]) {
  const o = before.get(e.slug);
  if (ADD ? isReady.has(e) : o && o.source === e.source && Math.abs(o.km - e.km) < 0.3) (e.title = o!.title), kept.add(e);
}
const titles = new Map<string, number>();
for (const e of [...made, ...warned]) titles.set(e.title, (titles.get(e.title) ?? 0) + 1);
for (const e of [...made, ...warned]) if (!kept.has(e) && titles.get(e.title)! > 1) e.title += `, ${Math.round(e.km)} ק"מ`;
// אותה התחלה ואותו מרחק: מוסיפים מקום שרק אחד מהם עובר בו, ואם אין כזה את המרחק המדויק
const twins = new Map<string, Made[]>();
for (const e of [...made, ...warned]) twins.set(e.title, [...(twins.get(e.title) ?? []), e]);
for (const group of twins.values()) {
  if (group.length < 2) continue;
  for (const e of group.filter((x) => x.source === "site" && !kept.has(x))) {
    const via = e.pois.find((p) => p.name !== e.from && p.name !== e.to && !group.some((o) => o !== e && o.pois.some((q) => q.name === p.name)));
    e.title = via ? `${e.title}, דרך ${via.name}` : e.title.replace(/, \d+ ק"מ$/, `, ${e.km} ק"מ`);
  }
}
// עדיין אותו שם: המרחק המדויק, ואם גם הוא זהה מספר
const seen = new Set([...made, ...warned].filter((e) => kept.has(e)).map((e) => e.title));
for (const e of [...made, ...warned]) {
  if (kept.has(e)) continue;
  const plain = e.title;
  if (seen.has(e.title) && !/, [\d.]+ ק"מ/.test(e.title)) e.title = `${plain}, ${e.km} ק"מ`;
  for (let i = 2; seen.has(e.title); i++) e.title = `${plain}, מסלול ${i}`;
  seen.add(e.title);
}
const stages = [...made, ...warned].filter((e) => e.stage).sort((a, b) => a.stage! - b.stage!);
stages.forEach((e, i) => ([e.prev, e.next] = [stages[i - 1]?.slug, stages[i + 1]?.slug]));
// מקטע שמתחיל איפה שמקטע אחר של אותו שביל נגמר
for (const e of ADD ? [] : made) {
  if (e.long || e.stage || e.shape === "loop") continue;
  const next = made.find((o) => o !== e && o.osm === e.osm && !o.long && o.osm && KM(...o.start, ...e.end) < 0.05);
  if (next) {
    e.next = next.slug;
    next.prev = e.slug;
  }
}

// ---------- כתיבה ----------
if (ADD) {
  const fresh = warned.filter((e) => !isReady.has(e));
  const rows = fresh.map(({ route, cells: _c, group: _g, ...e }) => JSON.stringify({ entry: e, line: thin(route.line), route: pack(route) }));
  writeFileSync(warnedFile, `{"notes":false,"routes":[\n${[...ready.warned.map((w) => JSON.stringify(w)), ...rows].join(",\n")}\n]}\n`);
  console.log("added", fresh.length, tallyOf(fresh.map((e) => e.source)), tallyOf(fresh.map((e) => (e.km < 7 ? "5-7" : e.km < 10 ? "7-10" : e.km < 100 ? "10-100" : "100+"))), "| out", tallyOf(wholeReport.filter((x) => x.out).map((x) => x.out!.replace(/".*/, ""))));
  process.exit(0);
}
// כתובת שכבר עלתה לאוויר לא נעלמת בשקט. מסלול שנוסף ב---add חוזר רק אם הקו שלו ב-lines.json
{
  const now = new Set([...made, ...warned].map((e) => e.slug));
  const gone = old.filter((o) => !now.has(o.slug)).map((o) => o.slug);
  if (gone.length && !process.env.DROP) throw new Error(`${gone.length} כתובות ייעלמו: ${gone.slice(0, 20).join(", ")}. אם זה בכוונה: DROP=1`);
}
const dir = new URL("routes/", data);
mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) if (f.endsWith(".json") && !made.some((e) => e.slug === f.slice(0, -5))) rmSync(new URL(f, dir));
/** קו דליל למפה הכללית, בדיוק של כ-60 מטר */
function thin(line: Route["line"], tol = 60): number[] {
  const kx = mLon(line[0][1] * 1e5) * 1e5;
  const P = line.map((p) => [p[0] * kx, p[1] * M_LAT * 1e5]);
  const keep = new Set([0, P.length - 1]);
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = tol;
    let at = -1;
    const [dx, dy] = [P[b][0] - P[a][0], P[b][1] - P[a][1]];
    const l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.min(1, Math.max(0, ((P[i][0] - P[a][0]) * dx + (P[i][1] - P[a][1]) * dy) / l2)) : 0;
      const d = Math.hypot(P[a][0] + t * dx - P[i][0], P[a][1] + t * dy - P[i][1]);
      if (d > far) [far, at] = [d, i];
    }
    if (at > 0) keep.add(at), stack.push([a, at], [at, b]);
  }
  return [...keep].sort((a, b) => a - b).flatMap((i) => [Math.round(line[i][0] * 1e4) / 1e4, Math.round(line[i][1] * 1e4) / 1e4]);
}
let bytes = 0;
const over: Record<string, number[]> = {};
const entries: Entry[] = made.map(({ route, cells: _c, group: _g, ...e }) => {
  const s = JSON.stringify(pack(route));
  bytes += s.length;
  writeFileSync(new URL(`${e.slug}.json`, dir), s);
  over[e.slug] = thin(route.line);
  return e;
});
writeFileSync(new URL("routes.json", data), JSON.stringify(over));
writeFileSync(outFile, `{"built":${JSON.stringify(new Date().toISOString().slice(0, 10))},"routes":[\n${entries.map((e) => JSON.stringify(e)).join(",\n")}\n]}\n`);

// notes: false עד ש-annotate.py כותב את ההערות, ובלעדיהן הדפים לא נבנים.
// מסלולים עם אזהרה: הכול בקובץ אחד, כדי שהמתג יסתיר גם את הקו וגם את הקובץ לשעון
if (sites.length)
  writeFileSync(warnedFile, `{"notes":false,"routes":[\n${warned.map(({ route, cells: _c, group: _g, ...e }) => JSON.stringify({ entry: e, line: thin(route.line), route: pack(route) })).join(",\n")}\n]}\n`);

const tally = (f: (e: Entry) => string) => { const c: Record<string, number> = {}; for (const e of entries) c[f(e)] = (c[f(e)] ?? 0) + 1; return c; };
console.log(considered, "trails |", markedCount, "marked +", entries.length - markedCount, "other (", entries.filter((e) => e.source === "bike").length, "bike) +", warned.length, "warned (", warned.filter((e) => e.source === "bike").length, "bike) |", report.length, "rejected |", Math.round(bytes / 1024), "KB routes,", Math.round(JSON.stringify(over).length / 1024), "KB overview");
console.log(tally((e) => e.regions[0]), tally((e) => (e.km < 7 ? "5-7" : e.km < 10 ? "7-10" : e.km < 20 ? "10-20" : e.km < 30 ? "20-30" : e.km < 50 ? "30-50" : "50-100")), tally((e) => e.shape), tally((e) => e.level), tally((e) => (e.water.some((w) => w.kind === 0) ? "מים" : "בלי מים")));
if (process.argv[3]) {
  const row = (a: (string | number)[]) => `| ${a.join(" | ")} |`;
  writeFileSync(process.argv[3], [
    `# ספריית המסלולים: ${entries.length} מסלולים, ${report.length} נפסלו`, "",
    row(["מסלול", "ק\"מ", "עלייה", "ירידה", "שביל ועפר", "מסומן", "רמה", "מים", "הקטע היבש הארוך", "חציות בלי מעבר", "עקיפות", "OSM"]), row(Array(12).fill("---")),
    ...entries.map((e) => row([e.title, e.km, e.up, e.down, `${e.trailPct}%`, `${e.markedPct}%`, e.level, e.water.filter((w) => w.kind === 0).length, ((e.dry[1] - e.dry[0]) / 1000).toFixed(1), e.crossings.length, e.detours.length, e.osm ?? ""])),
    "", "## נפסלו", "", row(["שביל", "ק\"מ", "למה", "OSM"]), row(["---", "---", "---", "---"]),
    ...report.sort((a, b) => b.km - a.km).map((r) => row([r.name, r.km.toFixed(1), r.why, r.id || ""])), "",
  ].join("\n"));
}
