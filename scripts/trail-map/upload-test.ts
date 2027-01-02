// בודק את ניקוי הקובץ שרץ מעלה (src/lib/trail/upload.ts). רק קבצים מומצאים: הקלטות של אנשים לא נכנסות לריפו.
//   node scripts/trail-map/upload-test.ts [קובץ.gpx ...]   קבצים מהמחשב נבדקים באותן בדיקות, ולא נשלחים לשום מקום
import { readFileSync } from "node:fs";
import { Bad, clean, decode, encode, KM, lengthOf, MAX_LINE, newShift, readGpx, type Hide, type Pt } from "../../src/lib/trail/upload.ts";

const { bounds } = JSON.parse(readFileSync(new URL("../../public/trail-data/il/index.json", import.meta.url), "utf8")) as { bounds: [number, number, number, number] };
let [ok, n] = [0, 0];
const check = (name: string, pass: boolean, more = "") => {
  n++;
  if (pass) ok++;
  else console.log("  נכשל:", name, more);
};
const why = (f: () => unknown) => {
  try {
    f();
    return "ok";
  } catch (e) {
    return e instanceof Bad ? e.why : `? ${e}`;
  }
};
const M = 110_900;
const HOME: Pt = [35.0, 32.0];
const at = (x: number, y: number): Pt => [HOME[0] + x / (111_320 * Math.cos((32 * Math.PI) / 180)), HOME[1] + y / M];
const dist = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * M);
/** המרחק הקטן ביותר מהקו עצמו, לא רק מהנקודות שלו */
const nearest = (pieces: Pt[][], h: Pt) => {
  let m = Infinity;
  for (const p of pieces)
    for (let i = 1; i < p.length; i++) {
      const k = Math.max(1, Math.ceil(dist(p[i - 1], p[i]) / 5));
      for (let j = 0; j <= k; j++) m = Math.min(m, dist([p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * j) / k, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * j) / k], h));
    }
  return m;
};
const gpx = (pts: Pt[], extra = (i: number) => `<ele>${100 + i}</ele><time>2026-01-02T03:04:${String(i % 60).padStart(2, "0")}Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>151</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`) =>
  `<?xml version="1.0"?><gpx creator="SecretWatch 9"><metadata><name>Morning run from home</name></metadata><wpt lat="32.0" lon="35.0"><name>home</name></wpt><trk><name>Morning run</name><trkseg>${pts.map((p, i) => `<trkpt lat="${p[1]}" lon="${p[0]}">${extra(i)}</trkpt>`).join("\n")}</trkseg></trk></gpx>`;
/** שתי לולאות מהבית: יוצאים, חוזרים ועוברים ליד הדלת, ויוצאים שוב */
const loop = (r: number, side: number): Pt[] => Array.from({ length: 361 }, (_, i) => at(side * (r - r * Math.cos((i * Math.PI) / 180)), r * Math.sin((i * Math.PI) / 180)));
const eight = [...loop(3000, 1), ...loop(3000, -1)];
const ends = (t: Pt[][], radius: number, shift = newShift()): Hide[] => [
  { at: t[0][0], radius, shift },
  { at: t[t.length - 1][t[t.length - 1].length - 1], radius, shift },
];

const t = readGpx(gpx(eight));
check("כל הנקודות נקראו", t.length === 1 && t[0].length === 721 - 0, String(t[0].length));
for (const radius of [300, 500, 1000])
  for (let i = 0; i < 300; i++) {
    const out = clean(t, ends(t, radius), bounds);
    const d = nearest(out.pieces, HOME);
    check(`הבית באמצע הדרך, ${radius}`, d >= radius, d.toFixed(0));
    check("הקו נחתך לשתי לולאות", out.pieces.length === 2, String(out.pieces.length));
  }
// ברירת המחדל בדף: בלי הסתרה, והקו מתחיל ומסתיים בנקודות של הקובץ (עיגול של כמטר)
const whole = clean(t, ends(t, 0), bounds).pieces;
check("בלי הסתרה ההתחלה והסוף הם של הקובץ", dist(whole[0][0], t[0][0]) < 2 && dist(whole.at(-1)!.at(-1)!, t.at(-1)!.at(-1)!) < 2);
check("בלי הסתרה הקו נשאר שלם", clean(t, ends(t, 0), bounds).pieces.length === 1 && Math.abs(clean(t, ends(t, 0), bounds).length / lengthOf(t) - 1) < 0.01);
// מרכז העיגול שאפשר לשחזר מקצות הקו הוא לא הבית
const guess = Array.from({ length: 300 }, () => newShift()).map((s) => 300 * s.by);
check("הבית לא במרכז האזור המוסתר", Math.min(...guess) >= 60 && Math.max(...guess) <= 181);
const far = at(6000, 0);
const more = clean(t, [...ends(t, 300), { at: far, radius: 300, shift: newShift() }], bounds);
check("עוד מקום שהרץ הסתיר", nearest(more.pieces, far) >= 300);
// קטע ישר וארוך, בלי נקודות ליד הבית
const sparse = readGpx(gpx([at(-450, 5), ...Array.from({ length: 14 }, (_, i) => at(450 + i * 900, 5))]));
check("קו דליל שעובר ליד הבית", nearest(clean(sparse, [{ at: HOME, radius: 300, shift: newShift() }], bounds).pieces, HOME) >= 300);

const sent = clean(t, ends(t, 300), bounds).line;
check("בקו שנשלח יש רק מספרים", /^[-\d,;]+$/.test(sent));
check("קידוד ופענוח", encode(decode(sent)) === sent);
check("הקו לא תלוי בזמנים, בדופק ובגובה", (() => {
  const s = ends(t, 300);
  return clean(t, s, bounds).line === clean(readGpx(gpx(eight, () => "")), s, bounds).line;
})());

const good = gpx(eight);
check("קובץ שנקטע", why(() => readGpx(good.slice(0, good.length / 2))) === "broken");
check("קובץ ריק", why(() => readGpx("")) === "type");
check("לא קובץ מסלול", why(() => readGpx("\u0000\u0001FIT garbage")) === "type");
check("בלי נקודות", why(() => readGpx("<gpx></gpx>")) === "broken");
check("קואורדינטות שבורות", why(() => readGpx(good.replace(/trkpt lat="[^"]+"/, 'trkpt lat="abc"'))) === "broken");
check("DTD לא מפוענח", why(() => readGpx(good.replace("<gpx", '<!DOCTYPE x [<!ENTITY a "aaaa">]><gpx'))) === "ok");
check("יותר מדי נקודות", why(() => readGpx(`<gpx>${'<trkpt lat="32" lon="35">'.repeat(400_001)}</gpx>`)) === "big");
check("0,0 לפני קליטה", readGpx(gpx([[0, 0], ...eight]))[0].length === t[0].length);
check("קפיצה רחוקה לא נספרת", readGpx(gpx([...loop(1200, 1), ...loop(1200, 1).map(([x, y]): Pt => [x, y + 0.1])])).length === 2);
check("מסלול תכנון", readGpx(good.replace(/trkpt/g, "rtept"))[0].length === t[0].length);
check("מירכאות וסדר אחרים", readGpx(good.replace(/lat="([^"]+)" lon="([^"]+)"/g, "lon='$2' lat='$1'"))[0].length === t[0].length);
check("מחוץ לישראל", why(() => clean(readGpx(gpx(eight.map(([x, y]) => [x - 20, y + 10]))), [], bounds)) === "area");
check("קצר מדי", why(() => clean(readGpx(gpx(loop(500, 1))), [], bounds)) === "short");
const ring = (km: number) => why(() => clean(readGpx(gpx(loop((km * 1000) / (2 * Math.PI), 1))), [], bounds));
check("הטווח מתחיל ב-5", ring(4.8) === "short" && ring(5.2) === "ok" && ring(9) === "ok", `${ring(4.8)} ${ring(5.2)} ${ring(9)}`);
check("ארוך מדי", why(() => clean(readGpx(gpx([1, 2, 3].flatMap(() => loop(20_000, 1)))), [], bounds)) === "long");
check("הכול מוסתר", why(() => clean(readGpx(gpx(Array.from({ length: 12 }, () => loop(150, 1)).flat())), ends([loop(150, 1)], 300), bounds)) === "hidden");
// 100 ק"מ מתפתלים: הקו חייב להיכנס למגבלה
const wild = Array.from({ length: 24_000 }, (_, i): Pt => at(i * 1.2 + 25 * Math.sin(i / 3), 6000 * Math.sin(i / 3000) + 25 * Math.cos(i / 4)));
const big = clean(readGpx(gpx(wild.slice(0, 9_500))), [], bounds);
check("מסלול ארוך נכנס למגבלה", big.line.length <= MAX_LINE, `${big.line.length}`);

process.argv.slice(2).forEach((f, i) => {
  const text = readFileSync(f, "utf8");
  const t0 = performance.now();
  const res = why(() => {
    const track = readGpx(text);
    const h = ends(track, 300);
    const raw = lengthOf(track) / 1000;
    console.log(`קובץ ${i + 1}: ${(text.length / 1e6).toFixed(1)} מגה, ${track.flat().length} נקודות, ${raw.toFixed(1)} ק"מ, ${track.length} חלקים`);
    const out = clean(track, h, bounds);
    for (const p of h) check(`קובץ ${i + 1} מוסתר`, nearest(out.pieces, p.at) >= 300);
    check(`קובץ ${i + 1} אורך`, Math.abs(clean(track, ends(track, 0), bounds).length / 1000 / raw - 1) < 0.03, String(clean(track, ends(track, 0), bounds).length / 1000));
    console.log(`   נשלח: ${(out.length / 1000).toFixed(1)} ק"מ, ${out.pieces.length} חלקים, ${out.pieces.flat().length} נקודות, ${(out.line.length / 1000).toFixed(1)} קילובייט`);
  });
  console.log(`   ${res}, ${Math.round(performance.now() - t0)} אלפיות שנייה`);
});
console.log(`ניקוי קובץ: ${ok} מתוך ${n} בדיקות עברו (מרחקים ${KM.join("-")})`);
if (ok < n) process.exit(1);
