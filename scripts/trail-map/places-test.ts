// בודק שהחיפוש בדף מוצא את מקומות השטח המוכרים בארץ, גם בכתיב אחר, ושאפשר לצאת מהם.
//   node scripts/trail-map/places-test.ts
import { readFileSync } from "node:fs";
import { BORDER, find, OUTSIDE, supported, type Place } from "../../src/lib/trail/search.ts";
import { run } from "./try.ts";

const all = JSON.parse(readFileSync(new URL("../../public/trail-data/il/places.json", import.meta.url), "utf8")) as Place[];

// [מה מקלידים, קו אורך, קו רוחב]: התוצאה הראשונה צריכה להיות עד 10 ק"מ משם (סובב כנרת ארוך)
const KNOWN: [string, number, number][] = [
  ["הר מירון", 35.41, 33.0], ["נחל כזיב", 35.23, 33.04], ["מונפורט", 35.226, 33.045], ["נחל עמוד", 35.48, 32.92], ["הר ארבל", 35.5, 32.822],
  ["סובב כנרת", 35.59, 32.8], ["יער ביריה", 35.5, 32.99], ["הר תבור", 35.39, 32.687], ["יהודיה", 35.69, 32.94], ["יער אודם", 35.75, 33.2],
  ["פארק הכרמל", 35.03, 32.73], ["רמת הנדיב", 34.945, 32.555], ["הגלבוע", 35.41, 32.47], ["פארק השרון", 34.88, 32.39], ["יער בן שמן", 34.96, 31.95],
  ["סטף", 35.127, 31.772], ["יער ירושלים", 35.17, 31.78], ["יער אשתאול", 35.02, 31.79], ["לטרון", 34.98, 31.83], ["יער להב", 34.86, 31.37],
  ["יער יתיר", 35.05, 31.35], ["עין גדי", 35.39, 31.46], ["מכתש רמון", 34.85, 30.6], ["תמנע", 34.97, 29.78],
];
// כתיב אחר לאותו מקום
const SPELL: [string, number, number][] = [
  ["מונפור", 35.226, 33.045], ["סובב כינרת", 35.59, 32.8], ["הארבל", 35.5, 32.822], ["קרית שמונה", 35.572, 33.207], ["קריית שמונה", 35.572, 33.207],
  ["יער בן-שמן", 34.96, 31.95], ["נחל קטלב", 35.07, 31.74], ["נחל אורן", 34.99, 32.72], ["נחל כלח", 35.02, 32.74], ["שמורת הכרמל", 35.03, 32.73],
  ["מצדה", 35.36, 31.31], ["פארק בריטניה", 34.93, 31.69], ["המכתש הגדול", 34.98, 30.94], ["עין חמד", 35.125, 31.796], ["עין חרוד", 35.39, 32.56],
];
// קיימים, אבל אי אפשר לצאת מהם: הדף צריך להסביר למה
const NO: [string, number][] = [["מטולה", BORDER], ["אריאל", OUTSIDE], ["פארק קנדה", OUTSIDE]];

const errors: string[] = [];
let km = 0;
for (const [list, title] of [[KNOWN, "מקומות מוכרים"], [SPELL, "כתיב אחר"]] as const) {
  let good = 0;
  for (const [q, lon, lat] of list) {
    const p = find(all, q)[0];
    const d = p ? Math.hypot((p[2] - lon) * 94.5, (p[3] - lat) * 110.9) : NaN;
    // המקום נמצא, אפשר לצאת ממנו, ומשם באמת יש מסלול
    const route = p && supported(p) && [10, 6, 5].some((k) => "routes" in run(p[2], p[3], k, "loop", "medium").res || "routes" in run(p[2], p[3], k, "outback", "medium").res);
    if (p && d < 10 && route) good++;
    else errors.push(`${q}: ${p ? `${p[0]} (${p[1]}), ${d.toFixed(1)} ק"מ מהצפוי${route ? "" : ", בלי מסלול"}` : "לא נמצא"}`);
    km = Math.max(km, d || 0);
  }
  console.log(`${title}: ${good} מתוך ${list.length}`);
}
for (const [q, rank] of NO) if (find(all, q)[0]?.[4] !== rank) errors.push(`${q}: אמור להימצא עם הסבר, ונמצא ${find(all, q)[0]}`);
if (find(all, "מקום שלא קיים").length) errors.push("שם שלא קיים מחזיר תוצאות");
console.log(`מקומות עם הסבר למה אי אפשר: ${NO.length}. ברשימה: ${all.length} מקומות, המרחק הגדול מהצפוי ${km.toFixed(1)} ק"מ`);
for (const e of errors) console.log("  ✗", e);
process.exitCode = errors.length ? 1 : 0;
