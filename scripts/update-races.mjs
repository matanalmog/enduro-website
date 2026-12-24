#!/usr/bin/env node
// סוכן לוח תחרויות (סעיף 6, סוכן א' באפיון).
//
// מקורות פעילים (כולם נבדקו ידנית שהם באמת מחזירים HTML/פיד תקין לפני שהוטמעו כאן):
//   - realtiming.co.il/events   — טבלת HTML נקייה, שרת-מרונדרת. מרוצים בישראל, כולל אזור.
//   - runpanel.co.il/run-races-list/ — רשימת <p> עקבית עם קישור אמיתי לכל מרוץ. מרוצים בישראל
//     (חופף חלקית ל-realtiming; יש דה-דופליקציה לפי תאריך+שם+קישור). לא מספק אזור מיקום
//     (הטקסט אחרי המקף הוא מרחק המקצה, לא מיקום) — האזור מושלם ע"י inferRegionFromName.
//   - marathonisrael.co.il/event_location/israel/ — כרטיסי אירוע מבוססי-תמונה; שם המרוץ
//     נשלף מ-alt של תמונת הכיסוי, התאריך מ-<p class="blog_item__date">. נבדק מחדש
//     ואומת שהוא כן חושף שם+תאריך+קישור אמינים (בניגוד להערכה קודמת). מרוצים בישראל.
//   - 3plus.co.il (עמוד הבית) — כרטיסי "thumbnail has-logo" בכל האתר (כולל ארכיון עבר);
//     מסוננים לפי תאריך עתידי בלבד וסינון מילות מפתח טריאתלון/דואתלון/סוים-ראן.
//   - aims-worldrunning.org/events.ics — פיד iCalendar רשמי של איגוד המרתונים הבינלאומי.
//     מרתונים/חצאי מרתון בעולם. מסונן ל-12 חודשים קדימה (לא הגבלת ספירה שרירותית).
//   - utmb.world/utmb-world-series-events — עמוד Next.js שמטמיע JSON מלא (__NEXT_DATA__)
//     עם לוח מרוצי סבב ה-UTMB. המקור חושף רק את 20 המרוצים הקרובים ביותר (nbHits מדווח
//     261 סה"כ, אך offset/page בכתובת לא משפיעים על ה-SSR ולא אותר endpoint API נגיש
//     לדפדוף אמיתי) — מגבלה ידועה של המקור, לא של הקוד. אם יימצא endpoint פנימי (למשל
//     דרך בדיקת בקשות רשת בדפדפן אמיתי בזמן לחיצה על "טען עוד" באתר) אפשר להרחיב.
//
// מקורות שנבדקו ולא שולבו (לתיעוד, כדי שלא ייבדקו שוב לחינם):
//   - event.shvoong.co.il/categories/run/ — הרשימה נטענת ב-AJAX (jet-engine + ele-custom-skin)
//     בלי endpoint פשוט וללא nonce; מסוכן לגריפה יציבה. הקודים הציבוריים של Shvoong כבר
//     מכוסים בטבלת קודי ההנחה בעמוד.
//   - sovev-emek.org — אתר של מרוץ בודד (HOKA Ultra Marathon Sovev Emek), לא רשימה. התאריך
//     המדויק לא חשוף כטקסט סטטי (רק טיימר ספירה לאחור מבוסס-JS, ~47 ימים מהיום שנבדק
//     כלומר בסביבות 04.11.2026) — לא נוסף אוטומטית כדי לא לנחש תאריך; לבדוק ידנית מול המארגן.
//   - target-market.co.il (מרוץ הלילה של פתח תקווה) — עמוד שיווקי של מפיק האירוע, בלי תאריך
//     עתידי מפורסם בעמוד שנבדק. לא נוסף עד שיתפרסם תאריך רשמי.
//
// לפי רמת המעורבות הבינונית שנקבעה באפיון: זו רק טיוטת עדכון (מסמן isNew על אירועים
// חדשים), לא מתפרסם לבד — יש להריץ ולבדוק את src/data/races.json לפני build.
//
// הרצה: node scripts/update-races.mjs   (או: npm run update-races)
//        npm run update-races -- --dry-run   מציג את הדוח בלי לשנות את הלוח
//
// מה הסוכן מבטיח (23.12.2026):
//   - מקור שנפל לא מוחק מרוצים: השורות שלו נשארות מהריצה הקודמת, וזה כתוב בדוח.
//   - runpanel הוא אתר ריכוז ולא מקור רשמי. לכן כל תאריך שמגיע רק ממנו נבדק מול אתר המארגן (verifyWithOrganizer).
//   - verifiedBy בכל שורה: המקורות הרשמיים שאישרו את התאריך. רשימה ריקה = מופיע בדוח לבדיקה ידנית.
// הרצה מתוזמנת: GitHub Actions על cron, לאחר שהריפו יעלה לגיטהאב (ראו סעיף 3 באפיון).

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withCode } from "../src/data/discount-code-rules.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "..", "src", "data", "races.json");
const CODES_PATH = path.join(__dirname, "..", "src", "data", "discount-codes.json");
const DRY_RUN = process.argv.includes("--dry-run");
const today = new Date().toISOString().slice(0, 10);

function decodeEntities(str) {
  return str
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .trim();
}

// מרוצים ידועים שמופיעים בניסוחים שונים מהותית בין מקורות (שם ספונסר, "Winner",
// "הבינלאומי", תוספת "ישראל!" וכו') - לצורכי דה-דופליקציה בלבד, ממופים לכינוי אחיד
// לפני הנרמול הרגיל. נבדק ידנית מול הנתונים החיים (ראו השוואת 09/10, 23/10, 27/11).
const KNOWN_DUPLICATE_NAMES = [
  { test: /מרוץ הסרגל/, canonical: "מרוץ הסרגל" },
  { test: /הבוז.ולה/, canonical: "מרוץ הבוזולה" },
  { test: /מרתון.*מדברי.*אילת|מרתון.*אילת.*מדברי/, canonical: "מרתון מדברי אילת" },
  { test: /מי?רוץ אייל/, canonical: "מרוץ אייל רמת השרון" },
  { test: /מרתון.*טבריה/, canonical: "מרתון טבריה" },
  { test: /ספרטניון/, canonical: "ספרטניון תל אביב" },
  { test: /מרתון.*ים המלח/, canonical: "מרתון ים המלח" },
  { test: /מרתון.*תל אביב/, canonical: "מרתון תל אביב" },
  { test: /מרתון.*ירושלים/, canonical: "מרתון ירושלים" },
  { test: /מרוץ אור יהודה/, canonical: "מרוץ אור יהודה" },
  { test: /אולטרה (?:דזרט|דרזט) 8/, canonical: "אולטרה דזרט 8" },
  { test: /מרוץ אשקלון/, canonical: "מרוץ אשקלון" },
  { test: /מרוץ קיסריה/, canonical: "מרוץ קיסריה" },
  { test: /רצים ביחד/, canonical: "מרוץ רצים ביחד" },
];

// לצורכי דה-דופליקציה בלבד: מסיר שנה (המקורות לא עקביים אם היא מופיעה בשם),
// כל תו שאינו אות/ספרה, ורווחים - כדי ששני שמות "אותו מרוץ" ממקורות שונים יתלכדו.
function normalizeName(name) {
  const known = KNOWN_DUPLICATE_NAMES.find((rule) => rule.test.test(name));
  const base = known ? known.canonical : name;
  return base
    .toLowerCase()
    .replace(/\b20(2[5-9]|3[0-5])\b/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .trim();
}

// ---------- השלמת אזור לפי שם המרוץ ----------
// מופעל רק כשהמקור לא סיפק אזור בעצמו (בעיקר runpanel). מיפוי ערים/יישובים ידועים
// לאזור, באותו אוצר מילים ש-realtiming.co.il עצמו משתמש בו (נבדק ישירות מהטבלה החיה).
// שם שלא מזוהה בוודאות סבירה נשאר ריק במתכוון — לא מנחשים אזור על עמוד שהדיוק בו קריטי.
const PLACE_TO_REGION = [
  { pattern: /קרית אתא|קריית אתא|נשר|חדרה|חיפה/, region: "חיפה והסביבה" },
  { pattern: /ירושלים/, region: "ירושלים והסביבה" },
  { pattern: /כפר סבא|נתניה|כוכב יאיר|צור יגאל|קיסריה|רמה"ש|רמת השרון/, region: "השרון" },
  { pattern: /תל אביב|יפו/, region: "תל אביב והסביבה" },
  { pattern: /אור יהודה|קריית אונו|קרית אונו|גני תקווה|סביון/, region: "בקעת אונו" },
  { pattern: /שדרות|נתיבות|דימונה|אילת|עוטף/, region: "דרום" },
  { pattern: /מצפה רמון|ערבה/, region: "הנגב והערבה" },
  { pattern: /טבריה|התבור|עמק המעיינות|עיר ועמק|כנרת/, region: "צפון" },
  { pattern: /חורפיש/, region: "הגליל" },
  { pattern: /ראש העין|באר יעקב|לוד(?!ז)|מזכרת בתיה/, region: "מרכז" },
];

function inferRegionFromName(name) {
  const hit = PLACE_TO_REGION.find((rule) => rule.pattern.test(name));
  return hit ? hit.region : "";
}

// ---------- מקור 1: realtiming.co.il (ישראל) ----------

const RUNNING_CATEGORIES = new Set(["ריצה", "ריצה עממית", "ריצה ודואתלון", "ריצה ואופניים", "צעדה"]);

function parseDdMmYyyy(str, yearDigits = 4) {
  const re = yearDigits === 2 ? /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/ : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
  const m = str.trim().match(re);
  if (!m) return null;
  let [, dd, mm, yyyy] = m;
  if (yearDigits === 2) yyyy = `20${yyyy}`;
  return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

async function fetchRealtiming() {
  const res = await fetch("https://www.realtiming.co.il/events");
  if (!res.ok) throw new Error(`realtiming.co.il responded ${res.status}`);
  const html = await res.text();

  // עיצוב חדש (נבדק 01.11.2026): כל מרוץ הוא <a class="roster-row"> עם תאריך "d.m" + שנה ב-sub,
  // שם ב-r-title, קטגוריה בתגית stamp הראשונה ואזור ב-r-region. הטבלה הישנה (events_list_row)
  // הוסרה מהאתר, ובלי התיקון הזה נעלמו בשקט כל המרוצים שרק realtiming מפרסם.
  const rowRe =
    /<a href="([^"]+)"\s*class="roster-row[^"]*"[\s\S]*?<span class="d">(\d{1,2})\.(\d{1,2})<\/span>\s*<span class="sub">(\d{4})[\s\S]*?<span class="r-title">([^<]+)<\/span>[\s\S]*?<span class="stamp[^"]*">([^<]+)<\/span>[\s\S]*?<div class="r-region">([\s\S]*?)<\/div>/g;
  const events = [];
  let m;
  while ((m = rowRe.exec(html))) {
    const [, href, dd, mm, yyyy, name, category, regionHtml] = m;
    if (!RUNNING_CATEGORIES.has(category.trim())) continue;
    const region = (regionHtml.match(/<span class="v">([^<]*)<\/span>/) || [])[1] || "";
    events.push({
      name: decodeEntities(name),
      region: decodeEntities(region),
      date: `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`,
      link: new URL(href, "https://www.realtiming.co.il").toString(),
      source: "realtiming.co.il",
    });
  }
  if (!events.length) throw new Error("realtiming.co.il: no rows matched, the page layout probably changed");
  return events.filter((e) => e.date >= today);
}

// ---------- מקור 2: runpanel.co.il (ישראל) ----------

// runpanel הוא המקור היחיד מבין מקורות ישראל שחושף מרחקי מקצים בטקסט חופשי אחרי שם
// המרוץ, לדוגמה: "מרוץ קרית אתא – 2, 5, 10 ק"מ." לפעמים יש קישור פרסומי נוסף אחרי שם
// המרוץ (למשל "למאמן אישי ותוכנית - לחצו פה") - הוא מוסר לפני חיפוש המרחקים כדי שלא
// יפריע להתאמה. נבדק ידנית מול עשרות שורות מהמקור החי (כולל מקרי קצה: רווח לפני
// הפסיק, "ק״מ" עם גרש כפול שונה, ופסקה בלי תגית <a> שממילא לא נתפסת ע"י ה-regex).
// תומר 01.11.2026: מרוץ בלי מרחקים בלוח זו טעות. הפורמט הצר הקודם ("– 5, 10 ק"מ" בלבד) הפיל בשקט
// "ילדים + 2.5, 5", "5, 10, 15" בלי ק"מ, "שטח, 17, 35", "3 (צעידה), 6.7, 13, 22" ו-"21.1, 101 (שליחים) ק"מ".
// לוקחים את כל המספרים שאחרי המקף ועד "ק"מ" (סוגריים מוסרים), עד 250 כדי לא לתפוס שנים.
function distancesFromText(text) {
  const seg = text.replace(/\([^)]*\)/g, " ").split(/ק["״]מ/)[0];
  const nums = [...new Set([...seg.matchAll(/\d+(?:\.\d+)?/g)].map((x) => Number(x[0])))]
    .filter((n) => n > 0 && n <= 250)
    .sort((a, b) => a - b);
  if (!nums.length) return null;
  return `${/ילדים/.test(seg) ? "ילדים, " : ""}${nums.join(", ")} ק"מ`;
}

function extractDistanceLabel(tailHtml) {
  const withoutLinks = tailHtml.replace(/<a[^>]*>[\s\S]*?<\/a>/g, " ");
  const decoded = decodeEntities(withoutLinks.replace(/<[^>]+>/g, " "));
  const m = decoded.match(/[–-]\s*([\s\S]+)$/);
  return m ? distancesFromText(m[1]) : null;
}

// כל שורות התאריך ב-runpanel כטקסט, כולל שורות בלי קישור (DMR, אור יהודה). משמשות רק להשלמת
// מרחקים למרוץ שכבר נמצא ממקור אחר, לפי תאריך + מילה משותפת בשם.
let runpanelTextRows = [];

// מרחקים שאומתו ידנית באתר המארגן, למרוץ שהמקורות האוטומטיים לא מסכימים עליו בתאריך (העגור 2027:
// runpanel 30.10, מרתון ישראל 5.11; המקצים מאתר מרתון ישראל, 01.11.2026).
// MANUAL_DISTANCES גובר גם על מרחק שהגיע ממקור אוטומטי שגוי (אולטרה העוטף: runpanel כתב 101, תומר 01.11.2026: 21, 42, 108).
const MANUAL_DISTANCES = [
  { pattern: /מרוץ העגור/, label: '4, 10, 21.1 ק"מ' },
  { pattern: /אולטרה (יישובי ה)?עוטף/, label: '21.1, 42, 108 ק"מ' },
  // תומר 02.11.2026: הרצליה וראש העין 5 ו-10 (באתרים עדיין "פרטים בהמשך").
  { pattern: /מרוץ הרצליה/, label: '5, 10 ק"מ' },
  { pattern: /מרוץ אייל/, label: '2.5, 5, 10, 15 ק"מ' },   // תומר 02.11.2026 (runpanel מראה רק 5, 10, 15)
  { pattern: /מרוץ (הבנים )?ראש העין/, label: '5, 10 ק"מ' },
  // תומר 14.11.2026: ספרטניון כולל כמה מקצים, ועיר ועמק כולל חצי מרתון (נבדק באתרי המרוצים).
  { pattern: /ספרטניון/, label: '100 ק"מ, 100 מייל, 6/12/24 שעות' },
  { pattern: /עיר ועמק|עמק המעיינות/, label: '5, 10, 21.1 ק"מ' },
  { pattern: /אליפות ישראל.*מרוצי שדה/, label: 'מרחקים יפורסמו בהמשך' },  // שבוונג: המרחקים יפורסמו בקרוב
];

function fillMissingDistances(events) {
  for (const e of events) {
    const hit = MANUAL_DISTANCES.find((r) => r.pattern.test(e.name));
    if (hit) e.distanceLabel = hit.label;
  }
  const STOP = new Set(["מרוץ", "מרתון", "חצי", "הלילה", "של", "אולטרה"]);
  for (const e of events) {
    if (e.distanceLabel) continue;
    const [y, mo, d] = e.date.split("-");
    const dateRe = new RegExp(`(^|\\D)0?${Number(d)}(-\\d{1,2})?/0?${Number(mo)}(/(${y}|${y.slice(2)}))?(\\D|$)`);
    const words = e.name.replace(/\b20\d\d\b/g, "").split(/[\s()"״׳'’-]+/).filter((w) => w.length >= 3 && !STOP.has(w));
    const row = runpanelTextRows.find((t) => dateRe.test(t) && words.some((w) => t.includes(w)));
    if (!row) continue;
    let rest = row.replace(/^\s*[\d/-]+\s*[–-]?\s*/, "");
    for (const w of e.name.split(/\s+/)) rest = rest.replace(w, " ");
    if (/ק["״]מ/.test(rest)) e.distanceLabel = distancesFromText(rest);
  }
  // תומר: אף שורה בלוח לא נשארת בלי מרחק. מרוץ שהמארגן עוד לא פרסם לו מקצים מקבל את הנוסח הזה, בלי ניחוש.
  // אורך מדוד ליד המרחק העגול של אותו מקצה (קרית אתא: 5, 5.08, 10, 10.01): נשאר רק העגול.
  for (const e of events) {
    const list = e.distanceLabel?.match(/^([\d.]+(?:, [\d.]+)+) ק"מ$/)?.[1].split(", ");
    if (list) e.distanceLabel = `${list.filter((d) => !(d.includes(".") && list.includes(String(Math.round(d))) && Math.abs(d - Math.round(d)) < 0.1)).join(", ")} ק"מ`;
  }
  for (const e of events) if (!e.distanceLabel) e.distanceLabel = "מרחקים יפורסמו בהמשך";
}

// מרתונים מ-AIMS: הפיד לא כולל מקצים, אז המרחק נגזר מהשם (חצי מרתון או מרתון).
function aimsDistanceLabel(name) {
  return /half/i.test(name) ? '21.1 ק"מ' : '42.2 ק"מ';
}

async function fetchRunpanel() {
  const res = await fetch("https://runpanel.co.il/run-races-list/", {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`runpanel.co.il responded ${res.status}`);
  const html = await res.text();

  const DASH = "(?:–|-|&#8211;|&ndash;)";
  // ה-([\s\S]*?)</p> (במקום ([^<]*?)</p> הישן) מוכרח כדי לא לפספס בשקט שורות שיש בהן
  // קישור נוסף אחרי שם המרוץ (למשל "למאמן אישי ותוכנית - לחצו פה") - זה גרם לירידת
  // מרוצים אמיתיים (כמו מרתון חיפה) מהרשימה בלי אזהרה. אומת מול המקור החי. הקבוצה
  // הנוספת (tail) נשמרת כדי לשלוף ממנה את מרחקי המקצים.
  // תאריכים בפועל במקור (נבדק 01.11.2026): "05/11/26 –", "08/05/2027", "16/04/27-",
  // וטווח בלי שנה "05-06/11" (סובב עמק). בטווח לוקחים את היום הראשון, ושנה חסרה נקבעת לפי
  // הקרוב העתידי. בגלל הפורמט הצר הקודם נפלו בשקט מרוצים כמו סובב עמק, מודיעין והבננה.
  const rowRe = new RegExp(
    `<p><strong>(\\d{1,2})(?:-\\d{1,2})?/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?\\s*(?:${DASH})?\\s*</strong>\\s*(?:${DASH}\\s*)?<a href="([^"]+)"[^>]*>([^<]+)</a>([\\s\\S]*?)</p>`,
    "g"
  );
  runpanelTextRows = [...html.matchAll(/<p><strong>([\s\S]*?)<\/p>/g)].map((r) =>
    decodeEntities(r[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ")
  );
  const events = [];
  let m;
  while ((m = rowRe.exec(html))) {
    const [, dd, mm, yRaw, href, name, tail] = m;
    let yyyy = yRaw ? (yRaw.length === 2 ? `20${yRaw}` : yRaw) : today.slice(0, 4);
    let date = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    if (!yRaw && date < today) date = `${Number(yyyy) + 1}${date.slice(4)}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const decodedName = decodeEntities(name);
    events.push({
      name: decodedName,
      region: inferRegionFromName(decodedName),
      date,
      link: decodeEntities(href),
      source: "runpanel.co.il",
      distanceLabel: extractDistanceLabel(tail),
    });
  }
  return events;
}

// ---------- מקור 3: marathonisrael.co.il (ישראל) ----------

async function fetchMarathonIsrael() {
  const res = await fetch("https://www.marathonisrael.co.il/event_location/israel/", {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`marathonisrael.co.il responded ${res.status}`);
  const html = await res.text();

  // כל כרטיס אירוע: קישור+alt של תמונת הכיסוי (שם המרוץ) ואחריו <p class="blog_item__date">.
  const cardRe =
    /<div class="event_image">\s*<a href="([^"]+)"[^>]*>\s*<img[^>]*alt="([^"]+)"\/>\s*<\/a>\s*<div class="event_details[^"]*">[\s\S]*?<p class="blog_item__date">\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*<\/p>/g;
  const events = [];
  let m;
  while ((m = cardRe.exec(html))) {
    const [, href, name, dd, mm, yyyy] = m;
    const date = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const decodedName = decodeEntities(name);
    events.push({
      name: decodedName,
      region: inferRegionFromName(decodedName),
      date,
      link: href,
      source: "marathonisrael.co.il",
    });
  }
  return events;
}

// ---------- מקור 4: 3plus.co.il (ישראל) ----------

const NON_RUNNING_KEYWORDS = /טריאתלון|דואתלון|SwimRun|Swim ?Run|שחייה/i;

async function fetchThreePlus() {
  const res = await fetch("https://www.3plus.co.il/", {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`3plus.co.il responded ${res.status}`);
  const html = await res.text();

  // "thumbnail has-logo" בשימוש בכל כרטיסי המרוצים באתר (כולל ארכיון עבר) - מסננים
  // לפי תאריך עתידי בלבד למטה, ולפי מילות מפתח שאינן ריצה טהורה.
  const cardRe =
    /<a href="([^"]+)"\s*class="thumbnail has-logo">[\s\S]*?<h3 class="thumb-title">([^<]+)<\/h3>[\s\S]*?<span class="fomo[^"]*">(\d{1,2})\.(\d{1,2})\.(\d{4})<\/span>/g;
  const events = [];
  let m;
  while ((m = cardRe.exec(html))) {
    const [, href, name, dd, mm, yyyy] = m;
    const decodedName = decodeEntities(name);
    if (NON_RUNNING_KEYWORDS.test(decodedName)) continue;
    const date = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    events.push({
      name: decodedName,
      region: inferRegionFromName(decodedName),
      date,
      link: href,
      source: "3plus.co.il",
    });
  }
  return events.filter((e) => e.date >= today);
}

function mergeIsraelEvents(primary, secondary) {
  const seen = new Map();
  for (const e of primary) seen.set(`${e.date}|${normalizeName(e.name)}`, e);

  const linkKey = (url) => {
    try {
      const u = new URL(url);
      return `${u.hostname}${u.pathname}`.replace(/\/$/, "");
    } catch {
      return url;
    }
  };
  const linksSeen = new Map(primary.map((e) => [`${e.date}|${linkKey(e.link)}`, e]));

  const merged = [...primary];
  for (const e of secondary) {
    const nameKey = `${e.date}|${normalizeName(e.name)}`;
    const lKey = `${e.date}|${linkKey(e.link)}`;
    const existingByName = seen.get(nameKey);
    const existingByLink = linksSeen.get(lKey);
    const existing = existingByName ?? existingByLink;
    // כפילות של מרוץ שכבר קיים ממקור אחר: לא מוסיפים שורה נוספת, אבל אם המקור
    // השני (למשל runpanel) חושף מרחקי מקצים שהראשון לא סיפק, משלימים אותם
    // לרשומה הקיימת במקום לאבד את המידע.
    if (existing) {
      if (!existing.distanceLabel && e.distanceLabel) {
        existing.distanceLabel = e.distanceLabel;
      }
      continue;
    }
    seen.set(nameKey, e);
    linksSeen.set(lKey, e);
    merged.push(e);
  }
  return merged;
}

// ---------- מקור 3: AIMS World Running (בינלאומי, ICS) ----------

function unfoldIcs(text) {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
}

function icsUnescape(str) {
  return str.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/gi, " ");
}

async function fetchAims() {
  const res = await fetch("https://aims-worldrunning.org/events.ics");
  if (!res.ok) throw new Error(`aims-worldrunning.org responded ${res.status}`);
  const raw = unfoldIcs(await res.text());

  const events = [];
  const blocks = raw.split("BEGIN:VEVENT").slice(1);
  for (const block of blocks) {
    const get = (key) => {
      const m = block.match(new RegExp(`^${key}[^:]*:(.*)$`, "m"));
      return m ? m[1].trim() : null;
    };
    const summary = get("SUMMARY");
    const dtstart = get("DTSTART");
    const location = get("LOCATION");
    const url = get("URL");
    if (!summary || !dtstart) continue;
    if (!/marathon/i.test(summary)) continue; // מרתון / חצי מרתון בלבד
    const date = `${dtstart.slice(0, 4)}-${dtstart.slice(4, 6)}-${dtstart.slice(6, 8)}`;
    events.push({
      name: decodeEntities(icsUnescape(summary)),
      region: location ? decodeEntities(icsUnescape(location)) : "",
      date,
      link: url ? (url.startsWith("http") ? url : `https://${url}`) : null,
      source: "aims-worldrunning.org",
      distanceLabel: aimsDistanceLabel(summary),
    });
  }
  const oneYearAhead = new Date();
  oneYearAhead.setFullYear(oneYearAhead.getFullYear() + 1);
  const oneYearAheadStr = oneYearAhead.toISOString().slice(0, 10);

  return events
    .filter((e) => e.date >= today && e.date <= oneYearAheadStr)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- מקור 4: UTMB World Series (טריילים בעולם) ----------

async function fetchUtmbSeries() {
  const res = await fetch("https://utmb.world/utmb-world-series-events", {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`utmb.world responded ${res.status}`);
  const html = await res.text();

  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("utmb.world: __NEXT_DATA__ not found (page structure may have changed)");
  const data = JSON.parse(m[1]);
  const slice = data.props?.pageProps?.slices?.find((s) => s.type === "eventsWorldSeriesRaceList");
  const races = slice?.data?.searchRaceResultView?.races ?? [];

  return races.map((r) => {
    const distanceKm = r.details?.statsUp?.find((s) => s.name === "distance")?.value;
    return {
      name: r.name,
      region: r.startLocation ?? "",
      date: parseUtmbDate(r.startDate),
      link: r.slug ?? null,
      source: "utmb.world",
      distanceKm: distanceKm ?? null,
    };
  }).filter((e) => e.date);
}

function parseUtmbDate(str) {
  // "18th September 2026" -> 2026-09-18
  const m = str.match(/(\d{1,2})\w*\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const months = ["january","february","march","april","may","june","july","august","september","october","november","december"];
  const monthIdx = months.indexOf(m[2].toLowerCase());
  if (monthIdx === -1) return null;
  return `${m[3]}-${String(monthIdx + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

// ---------- מיזוג + כתיבה ----------

// הקודים תמיד מ-src/data/discount-codes.json. קודם קוד ישן שכבר היה בלוח גבר על קוד מעודכן,
// וקוד שהוסף ידנית בלוח נמחק כשתאריך המרוץ השתנה.
function tagNew(fresh, existing, codeRules) {
  const key = (e) => `${e.date}|${normalizeName(e.name)}`;
  const known = new Set(existing.map(key));
  return fresh.map((e) => ({ ...withCode(codeRules, e), isNew: !known.has(key(e)) }));
}

// ---------- אימות מול אתר המארגן ----------

const HEBREW_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

// האם התאריך המלא (כולל שנה) כתוב בעמוד, בכל אחת מהצורות המקובלות.
function pageStatesDate(html, iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const text = plainText(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " "));
  const numeric = new RegExp(`(?<!\\d)0?${d}[./-]0?${m}[./-](?:${y}|${y % 100})(?!\\d)`);
  const words = new RegExp(`(?<!\\d)${d}\\s+[בל]?${HEBREW_MONTHS[m - 1]},?\\s+${y}`);
  return numeric.test(text) || words.test(text) || html.includes(`"startDate":"${iso}`);
}

const OFFICIAL_SOURCES = new Set(["realtiming.co.il", "marathonisrael.co.il", "3plus.co.il", "ultradesert.com", "iaa.co.il"]);

async function verifyWithOrganizer(events, officialEvents) {
  await Promise.all(events.map(async (e) => {
    const by = new Set(officialEvents
      .filter((o) => o.date === e.date && normalizeName(o.name) === normalizeName(e.name)).map((o) => o.source));
    if (OFFICIAL_SOURCES.has(e.source)) by.add(e.source);
    if (!by.size && e.link) {
      try {
        if (pageStatesDate(await fetchHtml(e.link), e.date)) by.add(new URL(e.link).hostname.replace(/^www\./, ""));
      } catch { /* האתר לא זמין: נשאר לא מאומת ומופיע בדוח */ }
    }
    e.verifiedBy = [...by].sort();
  }));
}

// ---------- דוח ----------

function buildReport({ failed, before, after, conflicts }) {
  const label = (e) => `${e.date.split("-").reverse().join(".")} ${e.name}`;
  const byName = (list) => new Map(list.map((e) => [normalizeName(e.name), e]));
  const old = byName(before), now = byName(after);
  const upcoming = before.filter((e) => e.date >= today);
  const sections = [
    ["מקורות שנפלו (נשארו הנתונים מהריצה הקודמת)", failed],
    ["מרוצים חדשים", after.filter((e) => !old.has(normalizeName(e.name))).map(label)],
    ["תאריך השתנה", after.filter((e) => old.has(normalizeName(e.name)) && !before.some((o) => normalizeName(o.name) === normalizeName(e.name) && o.date === e.date))
      .map((e) => `${label(e)} (היה ${old.get(normalizeName(e.name)).date.split("-").reverse().join(".")})`)],
    ["נעלמו מהמקורות", upcoming.filter((e) => !now.has(normalizeName(e.name))).map(label)],
    ["המקורות לא מסכימים על התאריך", conflicts],
    ["התאריך לא אומת במקור רשמי, לבדוק ידנית", after.filter((e) => !e.verifiedBy.length).map((e) => `${label(e)} | ${e.link ?? "בלי קישור"}`)],
  ].filter(([, rows]) => rows.length);
  return sections.map(([title, rows]) => `### ${title} (${rows.length})\n${rows.map((r) => `- ${r}`).join("\n")}`).join("\n\n");
}

function findConflicts(raw, final) {
  return final.flatMap((e) => {
    const others = raw.filter((o) => normalizeName(o.name) === normalizeName(e.name) && o.date !== e.date
      && Math.abs(Date.parse(o.date) - Date.parse(e.date)) <= 60 * 864e5);
    return others.length ? [`${e.name}: בלוח ${e.date} (${e.source}), אבל ${[...new Set(others.map((o) => `${o.source} ${o.date}`))].join(", ")}`] : [];
  });
}

async function loadExisting() {
  try {
    return JSON.parse(await fs.readFile(DATA_PATH, "utf-8"));
  } catch {
    return { israel: [], international: [], utmbSeries: [] };
  }
}


const NOT_FOR_CALENDAR = /מרוץ הילדים|לילדים|כנס /;
const ABROAD = /פאפוס|לימסול/;
const ABROAD_EN = [[/פאפוס/, /pa(ph|f)os/i], [/לימסול/, /limassol/i]];

const ULTRA_DESERT_PAGES = [
  { name: "אולטרה דזרט 8", region: "צפון מדבר יהודה", slug: "ud8", distanceLabel: '10, 21.1, 42.2 ק"מ' },
  { name: "מרוץ חופי הזהב", region: "חוף הכרמל", slug: "goldcoast", distanceLabel: '17, 35 ק"מ' },
];

function plainText(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ").replace(/&ndash;/g, "–").replace(/\s+/g, " ")).replace(/ /g, " ").trim();
}

async function fetchHtml(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

async function fetchUltraDesert() {
  const events = await Promise.all(ULTRA_DESERT_PAGES.map(async ({ slug, ...event }) => {
    const link = new URL(slug + "/", "https://www.ultradesert.com/").href;
    const html = await fetchHtml(link);
    const heading = [...html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
      .map(match => plainText(match[1])).find(text => /^\d{1,2}\/\d{1,2}\/20\d{2}\s*[-–]/.test(text));
    const date = heading && parseDdMmYyyy(heading.match(/^\S+/)[0]);
    if (!date) throw new Error(`לא נמצא תאריך אירוע בכותרת: ${link}`);
    return { ...event, date, link, source: "ultradesert.com" };
  }));
  return events;
}

async function fetchAthleticsAssociation() {
  const index = "https://www.iaa.co.il/" + encodeURI("אירועים/מרוצי-כביש/");
  const html = await fetchHtml(index);
  const currentYear = Number(today.slice(0, 4));
  const links = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const year = Number(plainText(match[2]).match(/יומן מרוצים לשנת (20\d{2})/)?.[1]);
    if (year === currentYear || year === currentYear + 1) {
      const url = new URL(decodeEntities(match[1]), index);
      if (url.hostname === "www.iaa.co.il") links.add(url.href);
    }
  }
  if (!links.size) throw new Error("לא נמצא יומן מרוצי כביש לשנה הנוכחית או הבאה");
  const pages = await Promise.all([...links].map(async url => {
    const calendar = await fetchHtml(url);
    const events = [];
    for (const row of calendar.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cell[1]);
      if (cells.length < 7) continue;
      const date = parseDdMmYyyy(plainText(cells[0]));
      const name = plainText(cells[1]);
      if (!date || !name) continue;
      const href = cells[6].match(/href=["']([^"']+)["']/i)?.[1];
      const link = href && /^https?:\/\//i.test(href) ? decodeEntities(href) : url;
      events.push({ name, date, link, region: inferRegionFromName(name), distanceLabel: plainText(cells[2]), source: "iaa.co.il" });
    }
    if (!events.length) throw new Error(`לא נמצאו שורות מרוץ: ${url}`);
    return events;
  }));
  return pages.flat();
}

async function main() {
  const existing = await loadExisting();

  const results = await Promise.allSettled([
    fetchRealtiming(),
    fetchRunpanel(),
    fetchMarathonIsrael(),
    fetchThreePlus(),
    fetchAims(),
    fetchUtmbSeries(),
    fetchUltraDesert(),
    fetchAthleticsAssociation(),
  ]);

  const SOURCE_NAMES = ["realtiming.co.il", "runpanel.co.il", "marathonisrael.co.il", "3plus.co.il", "aims-worldrunning.org", "utmb.world", "ultradesert.com", "iaa.co.il"];
  const cachedRows = [...(existing.israel ?? []), ...(existing.international ?? []), ...(existing.utmbSeries ?? [])];
  const failed = [];
  // מקור שנפל, או שהחזיר אפס שורות כשבפעם הקודמת היו לו, לא מוחק מרוצים מהלוח.
  const [realtimingEvents, runpanelEvents, marathonIsraelEvents, threePlusEvents, aimsEvents, utmbEvents, ultraEvents, iaaEvents] =
    results.map((result, i) => {
      const source = SOURCE_NAMES[i];
      const cached = cachedRows.filter((e) => e.source === source && e.date >= today);
      const rows = result.status === "fulfilled" ? result.value : [];
      if (rows.length || (result.status === "fulfilled" && !cached.length)) return rows;
      failed.push(`${source}: ${result.status === "rejected" ? result.reason.message : "לא נמצאה אף שורה"}`);
      return cached;
    });

  // מרוצים שאף מקור לא חושף עם קישור (ב-runpanel DMR מופיע כטקסט בלי <a>). אומת מול
  // event.shvoong.co.il ב-01.11.2026. להסיר כשמקור אוטומטי יתחיל להחזיר אותם.
  const MANUAL_EVENTS = [
    { name: "אתגר DMR מרוץ דימונה במדבר", region: "דרום", date: "2027-02-19", link: "https://dmrchallenge.co.il/", source: "manual", distanceLabel: '5, 10, 21, 30, 42 ק"מ' },
    { name: "אליפות ישראל ה-65 במרוצי שדה", region: "", date: "2026-11-27", link: "https://event.shvoong.co.il/events/%d7%90%d7%9c%d7%99%d7%a4%d7%95%d7%aa-%d7%99%d7%a9%d7%a8%d7%90%d7%9c-%d7%94-65-%d7%91%d7%9e%d7%a8%d7%95%d7%a6%d7%99-%d7%a9%d7%93%d7%94-2026/", source: "manual" },
  ];
  const modiinDates = new Set(iaaEvents.filter(event => normalizeName(event.name) === "מרוץמודיעין").map(event => event.date));
  const verifiedRunpanelEvents = runpanelEvents.filter(event => !modiinDates.size
    || normalizeName(event.name) !== "מרוץמודיעין" || modiinDates.has(event.date));
  let israelMerged = mergeIsraelEvents(ultraEvents, realtimingEvents);
  israelMerged = mergeIsraelEvents(israelMerged, verifiedRunpanelEvents);
  israelMerged = mergeIsraelEvents(israelMerged, MANUAL_EVENTS);
  israelMerged = mergeIsraelEvents(israelMerged, marathonIsraelEvents);
  israelMerged = mergeIsraelEvents(israelMerged, threePlusEvents);
  israelMerged = mergeIsraelEvents(israelMerged, iaaEvents);
  // אותו מרוץ בתאריכים שונים בין מקורות (העגור 2027: runpanel 30.10, מרתון ישראל 5.11):
  // סומכים על אתר המארגן ומוותרים על השורה של runpanel. מרוצי ילדים בלבד לא נכנסים ללוח.
  const ORGANIZER_SOURCES = new Set(["marathonisrael.co.il", "3plus.co.il"]);
  const sameRaceNearby = (a, b) =>
    normalizeName(a.name) === normalizeName(b.name) && Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= 21 * 864e5;
  israelMerged = israelMerged.filter(
    (e) => e.source !== "runpanel.co.il" || !israelMerged.some((o) => ORGANIZER_SOURCES.has(o.source) && sameRaceNearby(o, e))
  );
  // מרוצים שנדחו ומקור הסריקה עוד מציג בתאריך הישן. מאומת מול אתר המארגן; להסיר כשהמקור מתעדכן.
  // חופים נתניה: נדחה מ-4.12.2026 ל-8.1.2027 בגלל תחזית גשם (runthebeach.shvoong.co.il, נבדק 30.11.2026).
  const POSTPONED = [{ pattern: /חופים נתניה/, from: "2026-12-04", to: "2027-01-08" }];
  for (const e of israelMerged) {
    const p = POSTPONED.find((r) => r.pattern.test(e.name) && e.date === r.from);
    if (p) e.date = p.to;
  }
  // תומר ביקש לוח של מרוצים בארץ: כנסים ומרוצי ילדים בלבד לא נכנסים, ומרוצי חו"ל של מרתון ישראל עוברים ללוח העולמי.
  const abroad = israelMerged.filter((e) => ABROAD.test(e.name));
  israelMerged = israelMerged.filter((e) => !ABROAD.test(e.name) && !NOT_FOR_CALENDAR.test(e.name));
  fillMissingDistances(israelMerged);
  israelMerged = israelMerged
    .filter((e) => e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  const officialEvents = [realtimingEvents, marathonIsraelEvents, threePlusEvents, ultraEvents, iaaEvents].flat();
  await verifyWithOrganizer(israelMerged, officialEvents);

  const abroadNew = abroad.filter((e) => !aimsEvents.some((o) => Math.abs(Date.parse(o.date) - Date.parse(e.date)) <= 3 * 864e5 && ABROAD_EN.some(([he, en]) => he.test(e.name) && en.test(o.name + o.region))));
  for (const e of abroadNew) Object.assign(e, { region: e.region || "קפריסין", distanceLabel: e.distanceLabel ?? '42.2 ק"מ' });
  const internationalAll = [...aimsEvents, ...abroadNew].sort((a, b) => a.date.localeCompare(b.date));

  const codeRules = JSON.parse(await fs.readFile(CODES_PATH, "utf-8")).races;
  const israel = tagNew(israelMerged, existing.israel ?? [], codeRules);
  const internationalTagged = tagNew(internationalAll, existing.international ?? [], []);
  const utmbTagged = tagNew(utmbEvents, existing.utmbSeries ?? [], []);

  const output = {
    generatedAt: new Date().toISOString(),
    sources: {
      israel: ["realtiming.co.il", "runpanel.co.il", "marathonisrael.co.il", "3plus.co.il", "ultradesert.com", "iaa.co.il"],
      international: ["aims-worldrunning.org"],
      utmbSeries: ["utmb.world"],
    },
    israel,
    international: internationalTagged,
    utmbSeries: utmbTagged,
  };

  if (!DRY_RUN) await fs.writeFile(DATA_PATH, JSON.stringify(output, null, 2) + "\n", "utf-8");

  const newCount = (arr) => arr.filter((e) => e.isNew).length;
  console.log(
    `לוח תחרויות עודכן: ${israel.length} בישראל (${newCount(israel)} חדשים), ` +
    `${internationalTagged.length} בעולם (${newCount(internationalTagged)} חדשים), ` +
    `${utmbTagged.length} UTMB (${newCount(utmbTagged)} חדשים).` + (DRY_RUN ? " הרצת ניסיון: שום קובץ לא השתנה." : "")
  );
  const verified = israel.filter((e) => e.verifiedBy.length).length;
  const report = `## לוח המרוצים: ${verified} מתוך ${israel.length} תאריכים אומתו במקור רשמי\n\n` + buildReport({
    failed, before: existing.israel ?? [], after: israel,
    conflicts: findConflicts([...officialEvents, ...runpanelEvents], israel),
  });
  console.log(`\n${report}`);
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}

main().catch((err) => {
  console.error("סוכן לוח התחרויות נכשל:", err);
  process.exitCode = 1;
});
