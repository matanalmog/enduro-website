// בדיקת הדיוק של המחולל על כל הארץ, על אותם קבצים ואותו קוד שרצים בדפדפן.
//   node scripts/trail-map/test.ts [תיקיית פלט]
// כותב report.md (טבלה) ו-routes.json (קווי המסלולים, ל-verify.py), ומחזיר שגיאה אם תנאי חובה נשבר.
import { mkdirSync, writeFileSync } from "node:fs";
import { toGpx } from "../../src/lib/trail/gpx.ts";
import { inArea } from "../../src/lib/trail/load.ts";
import { CLIMB_RANGE, inClimbRange, longest, type Climb, type Shape } from "../../src/lib/trail/router.ts";
import { graphOf, index, run } from "./try.ts";

// [שם, קו אורך, קו רוחב, סוג המקום]
export const POINTS: [string, number, number, string?][] = [
  ["מטולה", 35.578, 33.277, "גבול"], ["קריית שמונה", 35.572, 33.207], ["תל חי", 35.578, 33.234], ["מירון", 35.44, 32.99], ["צפת", 35.496, 32.965],
  ["ראש הנקרה", 35.105, 33.09, "גבול"], ["חניתה", 35.17, 33.085, "גבול"], ["מונפורט", 35.226, 33.045], ["כרמיאל", 35.3, 32.915], ["ארבל", 35.5, 32.822],
  ["כינרת מזרח", 35.65, 32.8], ["קצרין", 35.69, 32.99], ["מגדל שמס", 35.77, 33.27, "גבול"], ["קונייטרה מערב", 35.79, 33.12, "גבול"], ["חספין", 35.79, 32.845],
  ["חיפה דניה", 35.0, 32.775], ["עוספיה", 35.06, 32.715], ["זכרון יעקב", 34.955, 32.57], ["גלבוע", 35.42, 32.47, "גבול"], ["בית שאן", 35.5, 32.5],
  ["נתניה חוף", 34.852, 32.33, "ים"], ["רמת השרון", 34.84, 32.145, "עיר"], ["תל אביב מרכז", 34.78, 32.08, "עיר"], ["ראש העין", 34.96, 32.09, "גבול"], ["מודיעין", 35.01, 31.9],
  ["בן שמן", 34.96, 31.955], ["לטרון", 34.98, 31.835, "גבול"], ["סטף", 35.127, 31.772], ["ירושלים עין כרם", 35.16, 31.767], ["בית שמש", 34.99, 31.745],
  ["אשקלון חוף", 34.55, 31.67, "ים"], ["שדרות", 34.6, 31.525], ["בארי", 34.49, 31.42, "גבול"], ["להב", 34.87, 31.37], ["ערד", 35.215, 31.255],
  ["מצדה", 35.36, 31.31, "מדבר"], ["עין גדי", 35.39, 31.46, "מדבר"], ["דימונה", 35.03, 31.07, "ליד שטח צבאי"], ["ירוחם", 34.93, 30.985, "מדבר"], ["צאלים", 34.53, 31.2, "ליד שטח צבאי"],
  ["שדה בוקר", 34.79, 30.86, "מדבר"], ["מצפה רמון", 34.8, 30.61, "מדבר"], ["פארן", 35.15, 30.36, "גבול"], ["תמנע", 34.96, 29.78, "מדבר"], ["אילת", 34.935, 29.56, "גבול"],
  ["ים מול תל אביב", 34.6, 32.05, "בים"], ["אריאל", 35.17, 32.105, "מחוץ לאזור"], ["עמק חפר", 34.92, 32.38],
  ["שבטה", 34.63, 30.88, "ליד שטח צבאי"], ["פלמחים", 34.71, 31.93, "ליד שטח צבאי"], ["נחל פארן", 34.9, 30.1, "בלי שבילים"], ["הר חריף", 34.56, 30.5, "בלי שבילים"],
  ["חרמון", 35.77, 33.3, "גבול"], ["ביריה", 35.5, 32.995], ["חצבה", 35.26, 30.77, "גבול"], ["באר שבע", 34.79, 31.25, "עיר"],
  ["נצרת", 35.3, 32.7, "עיר"], ["טבריה", 35.53, 32.79, "עיר"], ["עכו", 35.075, 32.925, "עיר"], ["אשתאול", 35.02, 31.785],
  ["פארק השרון", 34.88, 32.39], ["פארק הירקון", 34.81, 32.1, "עיר"], ["אודם", 35.755, 33.195], ["הר תבור", 35.39, 32.687],
];
const VARIANTS: [number, Shape, Climb][] = [[10, "loop", "medium"], [20, "loop", "gentle"], [6, "loop", "hilly"], [12, "outback", "medium"], [50, "loop", "medium"], [100, "loop", "medium"], [100, "outback", "gentle"]];

const rad = Math.PI / 180;
export function metres(a: number[], b: number[]) {
  const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
const FAIL: Record<string, string> = {
  outside: "מחוץ לאזור הנתמך", "no-trail-near": "אין שביל קרוב", "small-network": "רשת קטנה מדי", "no-route": "אין מסלול מתאים",
};

if (/[\\/]test\.ts$/.test(process.argv[1])) {
  const dir = process.argv[2] ?? "trail-test";
  mkdirSync(dir, { recursive: true });
  const errors: string[] = [];
  const dump: unknown[] = [];
  const rows: string[] = [];
  const S = { asked: 0, ok: 0, routes: 0, err: [] as number[], gpx: [] as number[], inClimb: 0, loops: 0, rep20: 0, urban: 0, steep: 0, ms: 0, cross: 0, busy: 0, alt: 0, stuck: 0, offered: 0 };
  const fails: Record<string, number> = {};
  for (const [name, lon, lat, note = ""] of POINTS) {
    for (const [km, shape, climb] of VARIANTS) {
      S.asked++;
      const ask = `${km} ${shape === "loop" ? "מעגלי" : "הלוך־חזור"} ${{ gentle: "מתון", medium: "בינוני", hilly: "הררי" }[climb]}`;
      const r = run(lon, lat, km, shape, climb);
      S.ms = Math.max(S.ms, r.load + r.search);
      if ("fail" in r.res) {
        const f = r.res.fail!;
        fails[f] = (fails[f] ?? 0) + 1;
        // רשת קטנה או אין מסלול: מה הדף מציע במקום, ושההצעה באמת עובדת
        let offer = "";
        if (f === "small-network" || f === "no-route") {
          S.stuck++;
          const o = await longest(async (q) => graphOf(q), { lon, lat, km, shape, climb });
          S.offered += +(o.length > 0);
          offer = o.length ? `. מציעים ${o.map((x) => `${(x.length / 1000).toFixed(1)} ${x.shape === "loop" ? "מעגלי" : "הלוך־חזור"}`).join(", ")}` : "";
          for (const x of o) if ("fail" in run(lon, lat, x.km, x.shape, climb).res) errors.push(`${name} ${ask}: ההצעה ${x.km} ${x.shape} לא נמצאת`);
        }
        rows.push(`| ${name} | ${note} | ${ask} | ${FAIL[f]}${offer} | | | | | | | |`);
        continue;
      }
      S.ok++;
      const lines: unknown[] = [];
      r.res.routes.forEach((x, i) => {
        S.routes++;
        const id = `${name} ${ask} #${i + 1}`;
        const must = (ok: boolean, what: string) => ok || errors.push(`${id}: ${what}`);
        const pts = [...toGpx(x, "x", "x").matchAll(/lat="([\d.]+)" lon="([\d.]+)"><ele>([-\d.]+)/g)].map((m) => [+m[2], +m[1], +m[3]]);
        let L = 0;
        let gap = 0;
        for (let k = 1; k < pts.length; k++) {
          const d = metres(pts[k - 1], pts[k]);
          L += d;
          gap = Math.max(gap, d);
        }
        const err = 100 * (x.length / 1000 / km - 1);
        const diff = 100 * (L / x.length - 1);
        must(Math.abs(err) <= 10, `מרחק ${err.toFixed(1)}%`);
        must(Math.abs(diff) <= 1, `קובץ מול תצוגה ${diff.toFixed(2)}%`);
        must(gap <= 60, `קפיצה של ${Math.round(gap)} מטר`);
        must(metres(pts[0], pts[pts.length - 1]) <= 5, "לא חוזר להתחלה");
        must(x.line.every(([lo, la]) => inArea(index, lo, la)), "יוצא מהאזור");
        must(x.line.every((p) => p[2] > -440 && p[2] < 2300), "גובה לא סביר");
        const rep = Math.round((100 * x.repeated) / x.length);
        must(shape === "outback" || rep <= 36, `חזרה ${rep}%`);
        must(x.busy <= 1000, `${Math.round(x.busy)} מטר לאורך כביש ראשי`);
        S.err.push(Math.abs(err));
        S.gpx.push(Math.abs(diff));
        const perKm = x.up / (x.length / 1000);
        lines.push({ line: x.line.map(([a, b]) => [a, b]), crossings: x.crossings });
        if (i) return;
        const inRange = perKm >= CLIMB_RANGE[climb][0] && perKm <= CLIMB_RANGE[climb][1];
        S.inClimb += +inRange;
        S.alt += +(!inRange && r.res.routes.some((y) => inClimbRange(y, climb)));
        S.busy += +(x.busy > 300);
        S.urban += +(x.trail / x.length < 0.5);
        S.steep += +(x.steep.pct > 30);
        S.cross += +(x.crossings.some((c) => c.type === 1));
        if (shape === "loop") {
          S.loops++;
          S.rep20 += +(rep > 20);
        }
        const open = x.crossings.filter((c) => c.type === 1).length;
        rows.push(
          `| ${name} | ${note} | ${ask} | ${(x.length / 1000).toFixed(1)} | ${err.toFixed(0)}% | ${Math.round(x.up)}${inRange ? "" : " *"} | ${Math.round((100 * x.trail) / x.length)}% | ${Math.round((100 * x.marked) / x.length)}% | ${shape === "loop" ? `${rep}%` : ""} | ${Math.round(x.steep.pct)}% | ${open}/${x.crossings.length} |`,
        );
      });
      dump.push({ name, km, shape, climb, routes: lines });
    }
  }
  const at = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))].toFixed(2);
  const sum = [
    `נקודות: ${POINTS.length}, בקשות: ${S.asked}, הצליחו: ${S.ok}, מסלולים: ${S.routes}`,
    `לא נמצא מסלול: ${Object.entries(fails).map(([k, v]) => `${FAIL[k]} ${v}`).join(", ")}`,
    `סטיית מרחק: חציון ${at(S.err, 0.5)}%, אחוזון 95 ${at(S.err, 0.95)}%, מקסימום ${at(S.err, 1)}%`,
    `קובץ מול תצוגה: מקסימום ${at(S.gpx, 1)}%`,
    `המסלול הראשון בטווח הטיפוס שביקשו: ${S.inClimb}/${S.ok}. לא בטווח, אבל יש חלופה בטווח (פחות טובה בשביל או בחציות, והדף אומר זאת): ${S.alt}`,
    `אין מסלול במרחק שביקשו, והדף מציע מרחק אחר שעובד: ${S.offered}/${S.stuck}`,
    `יותר מ-300 מטר לאורך כביש ראשי: ${S.busy}/${S.ok}`,
    `מעגלי עם יותר מ-20% חזרה: ${S.rep20}/${S.loops}`,
    `פחות מ-50% שביל: ${S.urban}/${S.ok}, קטע מעל 30% שיפוע: ${S.steep}/${S.ok}, חציית כביש ראשי בלי מעבר מסומן: ${S.cross}/${S.ok}`,
    `זמן חישוב מרבי: ${S.ms} אלפיות שנייה`,
    `תנאי חובה שנשברו: ${errors.length}`,
  ];
  writeFileSync(`${dir}/routes.json`, JSON.stringify(dump));
  writeFileSync(
    `${dir}/report.md`,
    `# בדיקת המחולל\n\n${sum.map((s) => `- ${s}`).join("\n")}\n\n${errors.map((e) => `- שגיאה: ${e}`).join("\n")}\n\n\\* הטיפוס מחוץ לטווח שביקשו, והדף אומר זאת. חציות: בלי מעבר מסומן / סך הכול.\n\n| מקום | סוג | בקשה | ק"מ | סטייה | טיפוס | שביל | מסומן | חזרה | הכי תלול | חציות |\n|---|---|---|---|---|---|---|---|---|---|---|\n${rows.join("\n")}\n`,
  );
  console.log(sum.join("\n"));
  for (const e of errors.slice(0, 20)) console.log("  ✗", e);
  if (errors.length) process.exitCode = 1;
}
