#!/usr/bin/env node
// npm run codes          בודק את src/data/discount-codes.json ומעדכן את הקודים ב-src/data/races.json
// npm run codes -- --check   בדיקה בלבד, בלי כתיבה (יציאה 1 אם יש שגיאה או שהלוח לא מעודכן)
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ruleForRace, withCode } from "../src/data/discount-code-rules.mjs";

const file = (p) => fileURLToPath(new URL(`../src/${p}`, import.meta.url));
const read = (p) => fs.readFileSync(file(p), "utf-8");
const checkOnly = process.argv.includes("--check");
const errors = [], warnings = [];
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

let codes;
try {
  codes = JSON.parse(read("data/discount-codes.json"));
} catch (e) {
  console.error(`❌ discount-codes.json לא תקין: ${e.message}`);
  process.exit(1);
}
codes.races.forEach((r, i) => {
  const at = `races[${i}] ${r.code ?? ""}`;
  if (!r.code?.trim() || /\s/.test(r.code)) errors.push(`${at}: חסר קוד, או שיש בו רווח`);
  if (!Array.isArray(r.match) || !r.match.length || r.match.some((m) => m.replace(/[.\s]/g, "").length < 3)) errors.push(`${at}: match ריק או קצר מדי`);
  if (r.until && !isDate(r.until)) errors.push(`${at}: until צריך להיות YYYY-MM-DD`);
});
codes.gear.forEach((g, i) => {
  if (!g.brand || !g.code || !g.discount) errors.push(`gear[${i}] ${g.brand ?? ""}: חסר brand, code או discount`);
});
codes.featured.forEach((f, i) => {
  if (!isDate(f.date)) errors.push(`featured[${i}] ${f.race}: תאריך לא תקין`);
  else if (!ruleForRace(codes.races, f.race, f.date)) errors.push(`featured[${i}] ${f.race}: אין לו קוד ברשימה races`);
});

if (!errors.length) {
  const data = JSON.parse(read("data/races.json"));
  const today = new Date().toISOString().slice(0, 10);
  const changes = [];
  data.israel = data.israel.map((e) => {
    const next = withCode(codes.races, e);
    if ((e.discountCode ?? null) !== next.discountCode) changes.push(`${e.date} ${e.name}: ${e.discountCode ?? "בלי קוד"} ← ${next.discountCode ?? "בלי קוד"}`);
    // "26" בסוף קוד של מרוץ ב-2027: כנראה קוד של השנה שעברה
    const yy = next.discountCode?.match(/(?:^|\D)(2\d)(?=\D*$)/)?.[1];
    if (e.date >= today && yy && Number(yy) < Number(e.date.slice(2, 4))) warnings.push(`${e.date} ${e.name}: הקוד ${next.discountCode} נראה של 20${yy}, כדאי לוודא עם המארגן`);
    return next;
  });
  for (const f of codes.featured) if (f.date < today) warnings.push(`featured ${f.race}: התאריך עבר, אפשר להסיר`);
  const tlv = ruleForRace(codes.races, "מרתון תל אביב", "")?.code;
  if (tlv && !read("pages/tel-aviv-marathon/index.astro").includes(tlv)) warnings.push(`עמוד מרתון תל אביב מציג קוד אחר מ-${tlv}`);

  console.log(changes.length ? `שינויים בלוח:\n  ${changes.join("\n  ")}` : "הקודים בלוח מעודכנים.");
  if (changes.length && checkOnly) errors.push("הלוח לא מעודכן: להריץ npm run codes");
  if (changes.length && !checkOnly) fs.writeFileSync(file("data/races.json"), JSON.stringify(data, null, 2) + "\n");
  console.log(`${data.israel.filter((e) => e.date >= today && e.discountCode).length} מרוצים קרובים עם קוד, ${codes.gear.length} קודים לציוד.`);
}
for (const w of warnings) console.log(`⚠️  ${w}`);
for (const e of errors) console.error(`❌ ${e}`);
process.exitCode = errors.length ? 1 : 0;
