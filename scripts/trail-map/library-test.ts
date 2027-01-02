// בדיקת ספריית המסלולים: הנתונים שבדפים מול הקווים שבקבצים, ומול השבילים המקוריים.
//   node scripts/trail-map/library-test.ts <WORK/routes.json> [תיקיית פלט] [WORK/tracks.json,עוד קובץ] [WORK/singles.json]
// tracks.json (tracks.py): אם יש, בודקים גם שמסלול מאתר אחר נשאר קרוב לקובץ שפורסם
// כותב library-routes.json ל-verify.py, שבודק את אותם קווים מול קובץ המפה הגולמי.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { toGpx } from "../../src/lib/trail/gpx.ts";
import { REGIONS, STAGES, type Entry, type LinkCard } from "../../src/lib/trail/library.ts";
import { backText, bikeText, cutText, describeRoute, fireText, isRed, jsText, labelOf, markTexts, metaText, nomapText, roadText, stripText, unmarked, unmarkedText, warnedLabels } from "../../src/lib/trail/library-text.ts";
import { inArea } from "../../src/lib/trail/load.ts";
import { totalClimb } from "../../src/lib/trail/metrics.ts";
import { ackText, routeZone, waterLead } from "../../src/lib/trail/notes.ts";
import { unpack, type Packed } from "../../src/lib/trail/pack.ts";
import { waterAlong, type WaterRow } from "../../src/lib/trail/water.ts";
import { index } from "./try.ts";
import { metres } from "./test.ts";

const dir = new URL("../../public/trail-data/il/", import.meta.url);
const read = (u: URL | string) => JSON.parse(readFileSync(u, "utf8"));
const { routes } = read(new URL("../../src/data/trail-library.json", import.meta.url)) as { routes: Entry[] };
const { links } = read(new URL("../../src/data/trail-links.json", import.meta.url)) as { links: LinkCard[] };
// מסלולים שמוצגים שלמים עם אזהרה: לא עומדים בכללי הסינון, ולכן בודקים שהם לא התערבבו עם השאר ושהאזהרה מלאה
const warned = new Map((read(new URL("../../src/data/trail-warned.json", import.meta.url)).routes as { entry: Entry; line: number[]; route: Packed }[]).map((w) => [w.entry.slug, w]));
const tracks = new Map<string, [number, number][]>((process.argv[4]?.split(",") ?? []).flatMap((f) => read(f).tracks.map((t: { id: string; xy: [number, number][] }) => [t.id, t.xy])));
const raws = read(process.argv[2]).routes as { id: number; xy: [number, number][] }[];
if (process.argv[5]) raws.push(...read(process.argv[5]).routes);
const water = read(new URL("water.json", dir)) as WaterRow[];
const over = read(new URL("routes.json", dir)) as Record<string, number[]>;
const errors: string[] = [];
let n = 0;
const slugs = new Set<string>();
const titles = new Set<string>();
const dump: unknown[] = [];
let farMax = 0;
const all = [...routes, ...[...warned.values()].map((w) => w.entry)];
const ends = new Map<number, number[][]>();
for (const e of all) {
  const own = warned.get(e.slug);
  const must = (ok: boolean, what: string) => void (n++, ok || errors.push(`${e.slug} (${e.title}): ${what}`));
  must(/^[a-z0-9-]+$/.test(e.slug) && !slugs.has(e.slug), "כתובת כפולה או לא תקינה");
  must(!titles.has(e.title), "כותרת כפולה");
  slugs.add(e.slug);
  titles.add(e.title);
  const f = new URL(`routes/${e.slug}.json`, dir);
  if (own) must(!existsSync(f) && !(e.slug in over), "מסלול עם אזהרה נמצא גם בקבצים הציבוריים");
  else if (!existsSync(f)) {
    errors.push(`${e.slug}: אין קובץ`);
    continue;
  }
  const r = unpack(own ? own.route : read(f));
  const pts = [...toGpx(r, "x", "x").matchAll(/lat="([\d.]+)" lon="([\d.]+)"><ele>([-\d.]+)/g)].map((m) => [+m[2], +m[1], +m[3]]);
  let L = 0;
  let jump = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = metres(pts[i - 1], pts[i]);
    L += d;
    jump = Math.max(jump, d);
  }
  // שלם, עם הערות: מ-5 ק"מ ובלי גבול עליון (תומר, 2.1.2027). מה שהסינון בנה נשאר 7 עד 100
  must(own ? r.length >= 4950 && e.km >= 5 : (e.source === "bike" ? e.km >= 5 : r.length >= 7000 && e.km >= 7) && e.km <= 100, `אורך ${e.km}`);
  // המספר בדף מעוגל למאה מטר, ובמסלול של 5 ק"מ העיגול לבדו מגיע לאחוז
  must(Math.abs(L / 1000 - e.km) < Math.max(0.01 * e.km, 0.05 + 0.005 * e.km), `הקובץ לשעון ${(L / 1000).toFixed(2)} ק"מ, בדף ${e.km}`);
  must(jump < 60, `קפיצה של ${Math.round(jump)} מטר`);
  const c = totalClimb(r.profile.map((p) => p[1]), 0, 3);
  // מסלול שמוצג שלם לא נפסל על סטייה קטנה: המספר מוצג כמחושב
  const near = own ? [10, 0.05] : [8, 0.035];
  must(Math.abs(c.up - e.up) <= Math.max(near[0], near[1] * e.up) && Math.abs(c.down - e.down) <= Math.max(near[0], near[1] * e.down), `טיפוס בדף ${e.up}/${e.down}, מהקובץ ${Math.round(c.up)}/${Math.round(c.down)}`);
  must(!!own || pts.every(([x, y]) => inArea(index, x, y)), "יוצא מהאזור הנתמך");
  must(!!own || (e.busy <= 1000 && (e.trailPct >= 60 || !!e.stage)), `כביש ראשי ${e.busy} מטר, שביל ${e.trailPct}%`);
  must(!!own || e.source !== "marked" || e.markedPct >= 75, `מסומן רק ${e.markedPct}%`);
  must(["marked", "computed", "bike", "site"].includes(e.source), "מסלול שאף אחד לא רץ קיבל תווית אחרת");
  if (e.stage) ends.set(e.stage, [r.line[0], r.line[r.line.length - 1]]);
  must(e.source === "runner" ? true : !e.credit && !("website" in e), "כתוב מקור של מסלול");
  must(e.source !== "bike" || (!!e.osm && bikeText(e).includes("תנו להם לעבור") && labelOf(e).includes("אופניים")), "מסלול אופניים בלי תווית או בלי אזהרה");
  must((e.nomap?.length ?? 0) === (r.nomap?.length ?? 0) && (!!own || e.source === "site" || !e.nomap), "קטע בלי שביל במפה לא מסומן בדף או במפה");
  const gap = metres(pts[0], pts[pts.length - 1]);
  must(e.shape === "loop" ? gap < 100 : Math.abs(gap - e.apart) < 30 + 0.006 * gap, `צורה ${e.shape}, ${Math.round(gap)} מטר בין ההתחלה לסיום`);
  // נקודות המים מחושבות מחדש מהקו שבקובץ. הקו שם מעוגל למטר, ולכן נקודה אחת על הגבול של 150 מטר יכולה להשתנות
  const w = waterAlong(r.line, water);
  must(!!own || Math.abs(w.length - e.water.length) <= 1 && e.water.filter((s) => !w.some((x) => x.kind === s.kind && Math.abs(x.at - s.at) < 30)).length <= 1, `מים: ${e.water.length} בדף, ${w.length} מהקו`);
  must(e.water.every((s) => s.dist <= 150 && s.at <= r.length + 1), "נקודת מים רחוקה מדי");
  must((own ? own.line : (over[e.slug] ?? [])).length >= 4, "חסר במפה הכללית");
  // הקו מול השביל המקורי ב-OpenStreetMap, חוץ מהעקיפות
  const own1 = tracks.get(e.slug.replace("route-", ""));
  // שביל שהקו שלו נלקח מקובץ, כי במפה הוא מקוטע: משווים לקובץ
  const original = e.osm && e.slug.startsWith("route-") && own1 ? [own1] : e.osm ? raws.filter((q) => q.id === e.osm).map((q) => q.xy) : e.source === "site" ? [own1 ?? tracks.get(e.slug.split("-")[1]) ?? []].filter((q) => q.length) : [];
  if (original.length) {
    // קובץ מאתר אחר זז מהמפה בעשרות מטרים, שביל מהמפה עצמה לא
    const W = e.osm ? 3000 : 5000;
    const cell = new Set<string>();
    for (const xy of original)
      for (let i = 1; i < xy.length; i++) {
        const [a, b] = [xy[i - 1], xy[i]];
        const k = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 1000));
        for (let t = 0; t <= k; t++) cell.add(`${Math.round((a[0] + ((b[0] - a[0]) * t) / k) / W)},${Math.round((a[1] + ((b[1] - a[1]) * t) / k) / W)}`);
      }
    let far = 0;
    for (let i = 1; i < r.line.length; i++) {
      const [cx, cy] = [Math.round((r.line[i][0] * 1e7) / W), Math.round((r.line[i][1] * 1e7) / W)];
      let near = false;
      for (let dx = -1; dx <= 1 && !near; dx++) for (let dy = -1; dy <= 1; dy++) near ||= cell.has(`${cx + dx},${cy + dy}`);
      if (!near) far += r.line[i][3] - r.line[i - 1][3];
    }
    const allowed = e.detours.reduce((s, d) => s + d.m, 0) + 150;
    farMax = Math.max(farMax, far / r.length);
    must(far <= allowed, `${Math.round(far)} מטר רחוק מהשביל המקורי, עקיפות מוצהרות ${Math.round(allowed - 150)}`);
  }
  const text = [e.title, ...describeRoute(e), backText(e), ...cutText(e), nomapText(e), fireText(e), jsText(e), stripText(e), ...markTexts(e), unmarkedText(e), ...warnedLabels(e), metaText(e), waterLead(e.water, r.length), bikeText(e), roadText(e)].join(" ");
  must(!/undefined|NaN|null|—|–|(?<![א-ת])(?:קשה|קשים|קושי)/.test(text), `טקסט: ${text.match(/.{0,20}(undefined|NaN|null|—|–|(?<![א-ת])(?:קשה|קשים|קושי)).{0,20}/)?.[0]}`);
  must(/[א-ת]/.test(e.from) && /[א-ת]/.test(e.to), `אין שם להתחלה או לסיום: "${e.from}" "${e.to}"`);
  must(!e.next || all.some((x) => x.slug === e.next && x.prev === e.slug), "המקטע הבא לא מחזיר לכאן");
  if (!own) must(!e.fire && !e.strip && !e.js && !e.marks && !r.fire, "אזהרה של שטח אש במסלול רגיל");
  else {
    const z = routeZone(r, e);
    const inside = (l?: [number, number, ...unknown[]][]) => (l ?? []).every(([a, b], i) => a >= 0 && b > a && b <= r.length + 60 && (!i || a >= l![i - 1][1]));
    const noted = !!(e.fire || e.marks || e.js || e.strip || e.shut || e.nomap);
    must(!noted || warnedLabels(e).length > 0, "יש הערות, ואין תווית בכרטיס");
    must(markTexts(e).every((t) => /ק"מ \d/.test(t)) && markTexts(e).length === new Set(e.marks?.filter((m) => m[2] !== "reserve").map((m) => `${m[2]}|${m[3] ?? ""}`)).size, "הערה בלי ק\"מ, או סוג הערה שלא נכתב");
    must(inside(e.fire) && inside(e.strip) && inside(e.js) && [...new Set(e.marks?.map((m) => `${m[2]}|${m[3]}`))].every((w) => inside(e.marks!.filter((m) => `${m[2]}|${m[3]}` === w))), "קטעים לא מסודרים או מחוץ למסלול");
    must(JSON.stringify(e.fire) === JSON.stringify(r.fire), "שטח האש בדף שונה מזה שבמפה");
    must(!isRed(e) || (!!z && !!ackText(z)), "אפשר להוריד בלי לאשר");
    must(JSON.stringify(e.nomap) === JSON.stringify(r.nomap), "הקטעים שלא במפה שונים בין הדף למפה");
    const bare = !!e.marks?.some((m) => m[2] === "reserve");
    must(bare === unmarkedText(e).includes("בלי שביל במפה") && bare === warnedLabels(e).some((t) => t.includes("בלי שביל מסומן")) && (!bare || ackText(z!).includes("קק\"ל")), "קטע בשמורה בלי שביל: חסרה ההערה בדף, בכרטיס או באישור");
    must(unmarked(e).every(([a, b]) => r.nomap?.some((x) => x[0] === a && x[1] === b)), "הק\"מ של הקטע בלי שביל שונה מזה שבמפה");
    must(!e.fire || (!!z?.army && metaText(e).includes("לא יוצאים בלי אישור מהצבא")), "חסרה אזהרה על שטח אש");
    // לכל קטע אש: ברמת הגולן פיקוד הצפון, בנגב ובמדבר יהודה פיקוד הדרום. ביהודה ושומרון ובמקום אחר אין לנו טלפון בדוק, ולא כותבים מספר
    if (e.fire) {
      const TEL = { "פיקוד הצפון": "073-348-3007", "פיקוד הדרום": "08-9902926" } as Record<string, string>;
      const sum = (l: [number, number, ...unknown[]][]) => l.reduce((s, [a, b]) => s + b - a, 0);
      const calls = z?.calls ?? [];
      must(Math.abs(sum(calls.flatMap((c) => c.where)) - sum(e.fire)) < 1, "קטע אש בלי תשובה על תיאום");
      for (const c of calls) {
        must(c.command ? TEL[c.command] === c.fire : !c.fire, `טלפון לתיאום: ${c.command} ${c.fire}`);
        for (const [a, b] of c.where)
          for (const p of r.line) {
            if (p[3] < a || p[3] > b) continue;
            const js = !!e.js?.some(([u, v]) => p[3] > u && p[3] < v);
            const who = p[0] > 35.6 && p[1] > 32.68 ? "פיקוד הצפון" : p[1] < 31.4 || (p[1] < 31.6 && p[0] > 35.1) ? "פיקוד הדרום" : undefined;
            if (c.fire) must(!js && who === c.command, `ק"מ ${p[3]}: טלפון של ${c.command} במקום הלא נכון`);
          }
      }
      must(!z?.fire === !calls.some((c) => c.fire), "יש טלפון לחלק מהקטעים, והוא לא מוצג");
    }
    must(!e.js || warnedLabels(e).some((t) => t.includes("ביהודה ושומרון")), "בכרטיס לא כתוב יהודה ושומרון");
    must(!e.strip || warnedLabels(e).some((t) => t.includes("קרוב לגבול")), "בכרטיס לא כתוב קרוב לגבול");
    must(!e.js || e.regions.includes("יהודה ושומרון"), "חסר האזור יהודה ושומרון");
    must(!routes.some((x) => x.slug === e.slug), "גם ברשימה הרגילה");
    continue;
  }
  // קטע בלי שביל במפה לא נבדק מול הדרכים שבה, ולכן verify.py מקבל את החלקים שביניהם
  let from = 0;
  for (const [a, b] of [...(r.nomap ?? []), [r.length + 1, 0]]) {
    const line = r.line.filter((p) => p[3] >= from && p[3] <= a).map(([x, y]) => [x, y]);
    if (line.length > 1) dump.push({ name: e.slug, km: e.km, shape: e.shape, climb: "", routes: [{ line }] });
    from = b;
  }
}
// ---------- שמות נוספים ----------
const { names } = read(new URL("../../src/data/trail-names.json", import.meta.url)) as { names: Record<string, string[]> };
for (const [slug, list] of Object.entries(names)) {
  const e = all.find((x) => x.slug === slug);
  n++;
  if (!e || !list.length || list.some((t) => t.trim() !== t || !/[א-ת]/.test(t) || titles.has(t))) errors.push(`שם נוסף: ${slug} (${list.join(", ")}): אין מסלול כזה, או שהשם ריק או תפוס`);
}
// ---------- שביל ישראל: כל המקטעים, לפי הסדר, בלי חורים ובלי כפילות ----------
const stages = all.filter((e) => e.stage).sort((a, b) => a.stage! - b.stage!);
if (stages.length || all.some((e) => e.trail === "שביל ישראל")) {
  const must = (ok: boolean, what: string) => void (n++, ok || errors.push(`שביל ישראל: ${what}`));
  must(stages.length === STAGES && stages.every((e, i) => e.stage === i + 1), `${stages.length} מקטעים`);
  must(all.every((e) => e.stage || e.trail !== "שביל ישראל" || e.km > 1000), "נשאר מסלול חלקי של השביל");
  must(!stages[0]?.prev && !stages[stages.length - 1]?.next, "יש מקטע לפני הראשון או אחרי האחרון");
  for (const [i, e] of stages.entries()) {
    const next = stages[i + 1];
    must(e.title.includes(`מקטע ${e.stage}:`) && !!e.road, `מקטע ${e.stage}: כותרת או מרחק מכביש`);
    if (!next) continue;
    const gap = metres(ends.get(e.stage!)![1] as [number, number], ends.get(next.stage!)![0] as [number, number]);
    must(gap < 60 && e.to === next.from && e.next === next.slug && next.prev === e.slug, `בין מקטע ${e.stage} ל-${next.stage}: ${Math.round(gap)} מטר, ${e.to} / ${next.from}`);
  }
  const km = stages.reduce((s, e) => s + e.km, 0);
  must(Math.abs(km - 1078.5) < 15, `${km.toFixed(1)} ק"מ`);
}
// ---------- קישורים לאתרים אחרים ----------
const seen = new Set<string>();
for (const l of links) {
  const must = (ok: boolean, what: string) => void (n++, ok || errors.push(`קישור ${l.title}: ${what}`));
  must(/^https:\/\/[^/]+\/./.test(l.url), "כתובת לא תקינה");
  must(!("site" in l) && !/[a-z]/i.test(l.title), "כתוב מאיפה המסלול הגיע");
  must(!/\.(gpx|zip|kml|fit)|download|export/i.test(l.url), "קישור לקובץ ולא לדף");
  must(!seen.has(l.url) && !seen.has(l.title), "כפול");
  seen.add(l.url).add(l.title);
  must(l.km >= 7 && l.km <= 100 && (l.up === undefined || l.up > 0), `מספרים: ${l.km} ${l.up}`);
  must(!l.regions.includes("יהודה ושומרון") || !!l.js, "חסרה האזהרה על יהודה ושומרון");
  must(l.regions.length > 0 && l.regions.every((r) => REGIONS.includes(r)), "אזור לא מוכר");
  must(!/—|–|(?<![א-ת])(?:קשה|קשים|קושי)/.test(l.title), "שם שלא מציגים");
}
n++;
const extra = readdirSync(new URL("routes/", dir)).filter((f) => !slugs.has(f.replace(/\.json$/, "")));
if (extra.length) errors.push(`קבצים בלי דף: ${extra.join(", ")}`);
if (process.argv[3]) {
  mkdirSync(process.argv[3], { recursive: true });
  writeFileSync(`${process.argv[3]}/library-routes.json`, JSON.stringify(dump));
}
for (const e of errors.slice(0, 40)) console.log("  ✗", e);
console.log(`ספרייה: ${routes.length} מסלולים, ${warned.size} עם אזהרה ו-${links.length} קישורים, ${n - errors.length} מתוך ${n} בדיקות עברו. הסטייה הגדולה מהשביל המקורי: ${(100 * farMax).toFixed(1)}%`);
process.exit(errors.length ? 1 : 0);
