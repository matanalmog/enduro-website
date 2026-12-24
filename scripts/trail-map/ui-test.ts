// בודק את קוד הדף עצמו (src/lib/trail/app.ts) בלי דפדפן: נקודת התחלה ישנה לא נשארת כשהטקסט משתנה.
//   node scripts/trail-map/ui-test.ts
// המסלולים מחושבים באמת, מאותם קבצים. דמה הם רק הדף, ה-worker והמפה (שלא נטענת כאן, כמו בדפדפן בלי WebGL).
import { readFileSync } from "node:fs";
import { generate, longest, type Request } from "../../src/lib/trail/router.ts";
import { inArea } from "../../src/lib/trail/load.ts";
import { nearTraining } from "../../src/lib/trail/training.ts";
import { graphOf, index } from "./try.ts";

type Fn = (e: Record<string, unknown>) => void;
let active: El | null = null;
class El {
  id = ""; hidden = false; disabled = false; checked = false; value = ""; href = ""; download = ""; className = ""; dir = ""; type = "";
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  attrs = new Map<string, string>();
  children: El[] = [];
  on = new Map<string, Fn[]>();
  #text = "";
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  get textContent(): string { return this.#text + this.children.map((c) => c.textContent).join(""); }
  set textContent(t: string) { this.#text = String(t); this.children = []; }
  set innerHTML(_: string) {}
  append(...n: (El | string)[]) { for (const x of n) { if (typeof x === "string") { const t = new El("#"); t.textContent = x; this.children.push(t); } else this.children.push(x); } }
  replaceChildren(...n: (El | string)[]) { this.#text = ""; this.children = []; this.append(...n); }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  addEventListener(t: string, f: Fn) { this.on.set(t, [...(this.on.get(t) ?? []), f]); }
  fire(t: string, more = {}) { for (const f of this.on.get(t) ?? []) f({ preventDefault() {}, currentTarget: this, ...more }); }
  focus() { if (active !== this) { active = this; this.fire("focus"); } }
  select() {} scrollIntoView() {} remove() {}
  click() { if (this.tag === "a" && this.download) downloads.push(this.download); this.fire("click"); }
  requestSubmit() { this.fire("submit"); }
  getBoundingClientRect() { return { top: 0 }; }
  querySelector(q: string) { return radios[q.match(/value="(\w+)"/)![1]]; }
}
const downloads: string[] = [];
const files: Blob[] = [];
const radios: Record<string, El> = { loop: new El("input"), outback: new El("input") };
// כמו קבוצת כפתורי בחירה בדפדפן: סימון של אחד מבטל את השני
let shape = "loop";
for (const k of ["loop", "outback"]) Object.defineProperty(radios[k], "checked", { get: () => shape === k, set: (v) => v && (shape = k) });
const ids = new Map<string, El>();
const src = (f: string) => readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
const page = src("pages/trail-running/generator.astro") + ["Zone", "Water", "Profile"].map((f) => src(`components/trail/${f}.astro`)).join("");
for (const [tag, name, id] of page.matchAll(/<(\w+)\b[^>]*?\sid="([\w-]+)"[^>]*>/g)) {
  const e = new El(name);
  e.id = id;
  e.hidden = /\shidden\b/.test(tag);
  ids.set(id, e);
}
ids.set("tr-svg-at", new El("line"));
const $ = (id: string) => ids.get(id) ?? (() => { throw new Error(`אין בדף ${id}`); })();
$("tr-app").dataset = { base: "/trail-data/il/", bounds: JSON.stringify(index.bounds) };
$("tr-km").value = "10";
$("tr-pace").value = "390";
$("tr-start-note").textContent = page.match(/id="tr-start-note"[^>]*>([^<]*)/)![1];

const rings = JSON.parse(readFileSync(new URL("../../public/trail-data/il/training.json", import.meta.url), "utf8"));
let busy = 0;
const g = globalThis as unknown as Record<string, unknown>;
g.document = { getElementById: (id: string) => ids.get(id) ?? null, createElement: (t: string) => new El(t), body: new El("body"), get activeElement() { return active; } };
g.window = globalThis;
g.location = { href: "https://test.local/trail-running/generator/" };
g.matchMedia = () => ({ matches: true });
g.scrollBy = () => {};
g.FormData = class { get(k: string) { return k === "climb" ? "medium" : shape; } };
g.fetch = async (u: string) => new Response(readFileSync(new URL(`../../public${new URL(u).pathname}`, import.meta.url)));
URL.createObjectURL = (b) => (files.push(b as Blob), "blob:x");
URL.revokeObjectURL = () => {};
g.Worker = class {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  terminate() {}
  async postMessage({ id, req }: { id: number; req: Request }) {
    busy++;
    const post = (data: object) => this.onmessage?.({ data: { id, ...data } });
    await new Promise((ok) => setTimeout(ok, 30)); // כמו בדפדפן: התשובה לא מגיעה מיד
    if (!inArea(index, req.lon, req.lat)) post({ type: "fail", reason: "outside" });
    else {
      const res = generate(graphOf(req), req);
      if ("fail" in res) post({ type: "fail", reason: res.fail, options: await longest(async (r) => graphOf(r), req) });
      else post({ type: "done", ...res, routes: res.routes.map((r) => ({ ...r, near: nearTraining(r.line, rings) })) });
    }
    busy--;
  }
};

await import("../../src/lib/trail/app.ts");

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const settle = async () => { do await wait(60); while (busy); await wait(20); };
const input = $("tr-place");
async function type(t: string) { input.focus(); input.value = t; input.fire("input"); await settle(); }
async function pick(t: string) { await type(t); const li = $("tr-options").children[0]; li.fire("click"); await settle(); }
async function go() { $("tr-form").requestSubmit(); await settle(); }
const errors: string[] = [];
let n = 0;
const ok = (cond: unknown, what: string) => { n++; if (!cond) { errors.push(what); console.log("  ✗", what); } };
const noRoute = (when: string) => {
  ok($("tr-result").hidden, `${when}: המסלול הישן עדיין מוצג`);
  ok($("tr-ahead").hidden && $("tr-count").hidden, `${when}: ההודעות של המסלול הישן עדיין מוצגות`);
  const before = files.length;
  $("tr-ack").checked = true;
  $("tr-gpx").click();
  ok(files.length === before, `${when}: אפשר להוריד קובץ של מסלול ישן`);
};
const noStart = (when: string) => {
  ok($("tr-start-note").textContent.includes("עדיין לא נבחרה"), `${when}: נקודת ההתחלה הישנה נשארה`);
  ok(!$("tr-place-err").hidden && $("tr-place-err").textContent, `${when}: אין שגיאה ליד השדה`);
  ok(input.getAttribute("aria-invalid") === "true", `${when}: השדה לא מסומן כשגוי`);
};

// לחיצה בלי שבחרו כלום
await go();
noStart("בלי נקודה");
noRoute("בלי נקודה");

// הבאג המקורי: עין גדי, מסלול, ואז טקסט אחר בלי לבחור מהרשימה
await pick("עין גדי");
ok($("tr-place-err").hidden, "בחירה מהרשימה מנקה את השגיאה");
await go();
ok(!$("tr-result").hidden && $("tr-title").textContent.includes("ק\"מ"), "עין גדי: אמור להימצא מסלול");
$("tr-ack").checked = true;
$("tr-gpx").click();
ok(files.length === 1 && (await files[0].text()).includes("עין גדי"), "עין גדי: הקובץ אמור לרדת עם שם המקום");
for (const text of ["לטרון", "מקום שלא קיים", "עין גד", ""]) {
  await pick("עין גדי");
  await go();
  await type(text);
  noRoute(`הקלדת "${text}" אחרי מסלול`);
  await go();
  noRoute(`לחיצה עם "${text}"`);
  noStart(`לחיצה עם "${text}"`);
  if (text === "מקום שלא קיים") ok($("tr-place-err").textContent.includes("לא מצאנו"), "אין תוצאות: ההודעה מפנה לרשימה ריקה");
}

// שינוי הטקסט בזמן שהחישוב רץ: התשובה המאוחרת לא מוצגת
await pick("עין גדי");
$("tr-form").requestSubmit();
input.value = "לטרון";
input.fire("input");
ok(!$("tr-go").disabled, "הכפתור נשאר נעול אחרי ביטול");
await settle();
noRoute("שינוי בזמן חישוב");

// בחירת מקום אחר מבטלת את המסלול הקודם, והמסלול החדש יוצא מהמקום החדש
await pick("עין גדי");
await go();
await pick("לטרון");
noRoute("בחירת מקום אחר");
await go();
$("tr-gpx").click();
const latrun = (await files[files.length - 1].text()).match(/lat="([\d.]+)" lon="([\d.]+)"/)!;
ok(Math.abs(+latrun[1] - 31.83) < 0.02 && Math.abs(+latrun[2] - 34.98) < 0.02, `המסלול מלטרון מתחיל ב-${latrun[1]}, ${latrun[2]}`);

// מקום צמוד לגבול: הסבר והצעות, ולא "לא נמצא"
await pick("מטולה");
noStart("מטולה");
ok($("tr-place-err").textContent.includes("גבול"), "מטולה: ההסבר לא מזכיר את הגבול");
ok(!$("tr-out").hidden && $("tr-out-list").children.length > 0, "מטולה: אין הצעות קרובות");
await go();
noRoute("לחיצה עם מטולה");
ok($("tr-place-err").textContent.includes("גבול"), "מטולה: אחרי לחיצה ההסבר על הגבול נעלם");
ok(!$("tr-out").hidden, "מטולה: אחרי לחיצה ההצעות נעלמו");
$("tr-out-list").children[0].click();
await go();
ok(!$("tr-result").hidden, "מטולה: מהנקודה המוצעת לא נמצא מסלול");

// ירוחם, 20 ק"מ: מציעים את המרחק הארוך שאפשר, והלחיצה מוצאת מסלול
const places = JSON.parse(readFileSync(new URL("../../public/trail-data/il/places.json", import.meta.url), "utf8"));
const far = places.find((p: string[]) => p[0] === "שבטה") ?? places.find((p: string[]) => p[0] === "ירוחם");
await pick(far[0]);
$("tr-km").value = "30";
await go();
if ($("tr-result").hidden) {
  const offer = $("tr-error-list").children;
  ok(!$("tr-error").hidden && offer.length > 0, `${far[0]} 30 ק"מ: אין הצעה למרחק אחר`);
  offer[0]?.click();
  await settle();
  ok(!$("tr-result").hidden, `${far[0]}: ההצעה "${offer[0]?.textContent}" לא מצאה מסלול`);
} else console.log(`  (מ${far[0]} נמצא מסלול של 30 ק"מ, ההצעה למרחק אחר לא נבדקה)`);

// שטחי אש: בצפון מחוץ לגולן מופיע מוקד פיקוד הצפון, וליד שטח אימונים ממופה כתוב במפורש שהוא קרוב
shape = "loop"; // ההצעה מירוחם יכולה להחליף ל"הלוך וחזור"
const fire = () => $("tr-warn-list").children.map((li) => li.textContent).find((x) => x.startsWith("שטחי אש")) ?? "";
$("tr-km").value = "10";
for (const [name, north, near] of [["בת שלמה", true, true], ["הר מירון", true, null], ["סטף", false, false], ["קצרין", null, null], ["עין גדי", null, null]] as const) {
  await pick(name);
  await go();
  if (!$("tr-result").hidden) {
    const t = fire();
    if (north === null) ok(!t && !$("tr-zone").hidden, `${name}: אמורה להופיע רק האזהרה במסגרת האדומה`);
    else {
      ok(t.includes("073-348-3007") === north && t.includes("3 ימים מראש") === north, `${name}: טלפון פיקוד הצפון, קיבלנו "${t}"`);
      if (near !== null) ok(t.includes("עובר ליד שטח אימונים") === near, `${name}: קרבה לשטח אימונים, קיבלנו "${t}"`);
    }
    if (near) console.log(`  ${t}`);
  } else ok(false, `${name}: לא נמצא מסלול`);
}
ok(!/מחירון 20\d\d/.test(readFileSync(new URL("../../src/lib/trail/notes.ts", import.meta.url), "utf8")), "שנה בנוסח המחירון: היא מתיישנת");

// מים: הטבלה מתאימה למסלול שמוצג, וההערה שהמידע לא נבדק תמיד בדף
await pick("סטף");
await go();
const lead = $("tr-water-lead").textContent;
ok(lead.startsWith("לפי המפה"), `סטף: משפט המים הוא "${lead}"`);
ok($("tr-water-table").hidden === !$("tr-water-body").children.length, "סטף: טבלת המים לא מתאימה לשורות");
ok(src("components/trail/Water.astro").includes("{WATER_NOTE}") && src("lib/trail/notes.ts").includes("אף אחד לא בדק אותו"), "חסרה ההערה שהמידע על המים לא נבדק");
console.log(`  ${lead}`);

// עד 100 ק"מ: מספר מחוץ לטווח מתוקן, ובמסלול ארוך כתוב מה לתכנן מראש
$("tr-km").value = "500";
$("tr-km").fire("change");
ok($("tr-km").value === "100" && $("tr-km-range").value === "100", `500 ק"מ: השדה מראה ${$("tr-km").value}`);
ok(!$("tr-km-note").hidden, "100 ק\"מ: חסרה ההערה על כמות הנתונים");
await go();
const longKm = Number($("tr-f-km").textContent);
ok(!$("tr-result").hidden && longKm >= 90 && longKm <= 110, `סטף 100 ק"מ: יצא ${$("tr-f-km").textContent}`);
ok($("tr-ahead-list").children.some((li) => li.textContent.startsWith("מסלול ארוך")), "100 ק\"מ: חסרה ההודעה על מסלול ארוך");
$("tr-km").value = "";
$("tr-km").fire("change");
ok($("tr-km").value === "10" && $("tr-km-note").hidden, "שדה ריק: אמור לחזור ל-10");
$("tr-km-range").value = "25";
$("tr-km-range").fire("input");
ok($("tr-km").value === "25", "הפס לא מעדכן את המספר");
await go();
ok(!$("tr-ahead-list").children.some((li) => li.textContent.startsWith("מסלול ארוך")), "25 ק\"מ: הודעה על מסלול ארוך בלי סיבה");

console.log(`בדיקות דף: ${n - errors.length} מתוך ${n} עברו`);
process.exit(errors.length ? 1 : 0);
