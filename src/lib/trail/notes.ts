// הטקסטים והמספרים שמוצגים על מסלול. משותף למחולל (app.ts, בדפדפן) ולדפי המסלולים (בזמן הבנייה), ולכן בלי DOM.
import { totalClimb, type Route } from "./metrics.ts";
import { BOOKING, paid, PRICE_LIST } from "./parks.ts";
import { CROSS } from "./tiles.ts";
import type { Near } from "./training.ts";
import { longestDry, WATER, type Stop } from "./water.ts";

export const he = (n: number, digits = 0) => n.toLocaleString("he-IL", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const kmAt = (m: number) => he(m / 1000, 1);
export const IDF = "https://www.idf.il/%D7%90%D7%AA%D7%A8%D7%99-%D7%99%D7%97%D7%99%D7%93%D7%95%D7%AA/%D7%A2%D7%A0%D7%A3-%D7%AA%D7%A9%D7%AA%D7%99%D7%95%D7%AA-%D7%95%D7%A4%D7%A8%D7%99%D7%A1%D7%94/%D7%9E%D7%A4%D7%AA-%D7%A9%D7%98%D7%97%D7%99-%D7%90%D7%A9/";
/** מוקד התיאום של פיקוד הצפון, ומאיזה קו רוחב מציגים אותו (בערך). */
export const NORTH_FIRE = "073-348-3007";
const NORTH = 32.4;
/** מוקד פניות הציבור של קק"ל, לפי https://www.kkl.org.il/contact-us/ (נבדק ב-24.12.2026) */
export const KKL = "1-800-250-250";
/** רשות הטבע והגנים */
export const PARKS = "*3639";
/** ק"מ. מכאן מתייחסים למסלול כארוך: מה לתכנן מראש, ובמחולל גם הערה על כמות הנתונים */
export const LONG = 40;
export const LONG_PLAN = "תכננו מראש מים, אוכל, פנס, סוללה לשעון ולטלפון ונקודות עצירה בדרך, ועדכנו מישהו לאן אתם יוצאים ומתי תחזרו.";
export const COLOUR_NAME = ["", "אדום", "כחול", "ירוק", "שחור", "כתום", "אחר"];

/** חלק מתוך משפט: טקסט, הדגשה, קישור או טלפון */
export type Part = string | { strong: string } | { link: string; href: string } | { tel: string };
export const telHref = (n: string) => `tel:${n.replace(/-/g, "")}`;

export interface Zone {
  title: string;
  /** טלפון לתיאום שטחי אש. בלי טלפון: האזהרה הרגילה על שטחי אש נשארת ברשימה */
  fire?: string;
  command?: string;
  mines?: string;
  sink?: boolean;
  /** יש קטע בשמורה בלי שביל במפה */
  unmarked?: boolean;
  /** ביהודה ושומרון או קרוב לגבול, בלי שטח אש */
  ask?: boolean;
  /** יש הערות על הדרך, במקום שאין לו אזהרה משלו */
  rough?: boolean;
  /** המסלול עצמו עובר בשטח אש: למי מתקשרים לכל קטע */
  army?: boolean;
  calls?: Call[];
}
/** קטעים בשטח אש, ומי אחראי עליהם. בלי fire: אין לנו טלפון מאומת */
export interface Call { fire?: string; command?: string; where: [number, number][] }
const golan = (lon: number, lat: number) => lon > 35.6 && lat > 32.68;
const south = (lon: number, lat: number) => lat < 31.4 || (lat < 31.6 && lon > 35.1);
const NORTHERN = { fire: NORTH_FIRE, command: "פיקוד הצפון" };
const SOUTHERN = { fire: "08-9902926", command: "פיקוד הדרום" };
/** אזורים שבהם צריך לקרוא אזהרה ולאשר לפני הורדת הקובץ. בודקים את כל המסלול, לא רק את ההתחלה. */
export function zone(r: Pick<Route, "line" | "minEle">): Zone | null {
  const all = zones(r);
  if (all.length < 2) return all[0] ?? null;
  // מסלול ארוך שעובר בכמה אזורים מקבל את האזהרות של כולם
  const { fire, command } = all.find((z) => z.fire) ?? {};
  return { title: all.map((z) => z.title).join(". "), fire, command, mines: all.flatMap((z) => z.mines ?? []).join(" "), sink: all.some((z) => z.sink) };
}
function zones(r: Pick<Route, "line" | "minEle">): Zone[] {
  const out: Zone[] = [];
  const some = (f: (lon: number, lat: number) => boolean) => r.line.some(([lon, lat]) => f(lon, lat));
  if (some(golan)) out.push({ title: "רמת הגולן: שטחי אש ומוקשים", ...NORTHERN, mines: "ברמת הגולן יש שדות מוקשים, וחלקם ליד שבילים מוכרים." });
  if (some(south)) {
    const sink = r.minEle < -370;
    // לפי תיאור של מסלול ב-OpenStreetMap. התיבה מקיפה את כל נחל עמיעז
    const amiaz = some((lon, lat) => lon > 35.245 && lon < 35.361 && lat > 31.048 && lat < 31.1145);
    out.push({
      title: sink ? "מדבר יהודה וים המלח: שטחי אש ובולענים" : "הנגב, הערבה ומדבר יהודה: שטחי אש ומוקשים",
      ...SOUTHERN,
      mines: `${amiaz ? "נחל עמיעז חשוד במוקשים, לפי OpenStreetMap. " : ""}בערבה ולאורך הגבולות יש שדות מוקשים.`,
      sink,
    });
  }
  if (some((lon, lat) => lon > 35.5 && lat > 32.3 && lat < 32.68)) out.push({ title: "עמק הירדן ועמק בית שאן: מוקשים ליד הגבול", mines: "לאורך הגבול עם ירדן יש שדות מוקשים." });
  return out;
}
/** לכל קטע בשטח אש: הפיקוד לפי המקום שלו. ביהודה ושומרון אחראי פיקוד אחר, ואין לנו מקור לטלפון שלו. גם במקום אחר בלי מקור לא כותבים מספר */
export function fireCalls(line: Route["line"], fire: [number, number][], js: [number, number][] = []): Call[] {
  const by = new Map<string, Call>();
  for (const [a, b] of fire) {
    const cuts = [a, ...js.flat().filter((d) => d > a && d < b).sort((x, y) => x - y), b];
    for (let i = 1; i < cuts.length; i++) {
      const [from, to] = [cuts[i - 1], cuts[i]];
      const mid = (from + to) / 2;
      const inside = line.filter((p) => p[3] >= from && p[3] <= to);
      // בקטע קצר אין תמיד נקודה של הקו: לוקחים את שתי הנקודות שסביבו
      const k = Math.max(1, line.findIndex((p) => p[3] >= mid));
      const pts = inside.length ? inside : [line[k - 1], line[k]];
      const all = (f: (lon: number, lat: number) => boolean) => pts.every((p) => f(p[0], p[1]));
      const who = js.some(([u, v]) => mid >= u && mid <= v) ? {} : all(golan) ? NORTHERN : all(south) ? SOUTHERN : {};
      const key = "fire" in who ? who.fire : "";
      const call = by.get(key) ?? by.set(key, { ...who, where: [] }).get(key)!;
      call.where.push([from, to]);
    }
  }
  // קודם מי שיש לו טלפון
  return [...by.values()].sort((x, y) => Number(!x.fire) - Number(!y.fire));
}
/** האזהרה לדף של מסלול בספרייה: מסלול שעובר בשטח אש מקבל תמיד אזהרה עם אישור קריאה */
export function routeZone(r: Pick<Route, "line" | "minEle">, e: { fire?: [number, number][]; js?: [number, number][]; strip?: unknown; shut?: unknown; marks?: [number, number, string, string?][] }): Zone | null {
  const z = zone(r);
  const unmarked = !!e.marks?.some((m) => m[2] === "reserve");
  const ask = !e.fire && !!(e.js || e.strip);
  if (ask) return { ...z, title: e.js ? "ביהודה ושומרון: מבררים לפני שיוצאים" : "קרוב לגבול: מבררים לפני שיוצאים", unmarked, ask };
  if (!e.fire && !z && !unmarked && (e.shut || e.marks?.some((m) => !["xsafe", "railsafe", "under"].includes(m[2])))) return { title: "יש הערות על המסלול. קוראים לפני שיוצאים", rough: true };
  if (!e.fire) return unmarked ? { title: "בחלק מהדרך אין שביל מסומן", ...z, unmarked } : z;
  const calls = fireCalls(r.line, e.fire, e.js);
  return { title: "שטח אש: לא יוצאים בלי אישור מהצבא", army: true, calls, fire: calls[0].fire, command: calls[0].command, mines: z?.mines, sink: z?.sink, unmarked };
}
export const ackText = (z: Zone) => `${ackBase(z)}${z.unmarked ? ". אברר מראש עם קק\"ל או עם רשות הטבע והגנים לגבי הקטעים שאין בהם שביל מסומן" : ""}`;
const ackBase = (z: Zone) => z.rough ? "קראתי את ההערות על המסלול, ולא אכנס לשטח צבאי או למקום סגור בלי אישור" : z.ask ? "קראתי את האזהרות. לפני שאצא אבדוק שמותר ובטוח להיכנס לאזור" : (z.army ? "קראתי והבנתי שהמסלול עובר בשטח אש. אצא רק אם הצבא אישר לי, ורק במועד שאושר" : z.fire ? "קראתי את האזהרות, ואבדוק שמותר להיכנס לשטח לפני שאצא" : "קראתי את האזהרה, ולא ארד מהדרך או מהשביל");

export type Facts = Pick<Route, "line" | "minEle" | "length" | "shape" | "busy" | "tech" | "steep" | "reserves"> & {
  crossings: Pick<Route["crossings"][0], "at" | "type">[];
  near?: Near | null;
  /** כבר יש אזהרה על שטח אש בראש הדף */
  army?: boolean;
  /** דף של הספרייה: כותבים כמה המסלול קרוב לשטח אימונים גם באזורים שיש להם אזהרה נפרדת */
  library?: boolean;
};
/** הרשימה "לבדוק לפני שיוצאים" */
export function warnings(r: Facts): Part[][] {
  const out: Part[][] = [];
  const parks: Part = { link: "אתר רשות הטבע והגנים", href: "https://www.parks.org.il/" };
  if (r.busy > 60) out.push([`כ-${he(Math.max(100, Math.round(r.busy / 100) * 100))} מטר מהמסלול הם לאורך כביש ראשי או בחצייה שלו. אין מדרכה או שוליים רחבים? בחרו מסלול אחר.`]);
  const half = r.shape === "outback" ? r.length / 2 : r.length;
  const open = r.crossings.filter((c) => c.type === CROSS.ROAD && c.at <= half);
  const openAt = [...new Set(open.map((c) => kmAt(c.at)))];
  const other = r.crossings.length - r.crossings.filter((c) => c.type === CROSS.ROAD).length;
  if (open.length)
    out.push([
      { strong: "חציית כביש: " },
      `לא מסומן במפה מעבר חציה בק"מ ${openAt.join(", ")}${half < r.length ? ", בהלוך ובחזור" : ""}. ${openAt.length === 1 ? "המקום מסומן" : "המקומות מסומנים"} על המפה בסימן קריאה. לא רואים רחוק לשני הכיוונים? לא חוצים שם. אפשר לבחור מראש מסלול אחר.`,
    ]);
  if (other) out.push([{ strong: "מעברים שמסומנים במפה: " }, `המסלול חוצה כביש ראשי או מסילה ${other === 1 ? "פעם אחת" : other === 2 ? "פעמיים" : `${other} פעמים`}, במעבר שמסומן במפה.`]);
  if (r.tech > 30 || r.steep.pct > 30)
    out.push([
      { strong: r.tech > 30 ? "קטע מצוקי: " : "קטע תלול: " },
      r.tech > 30
        ? "לפי המפה יש בדרך קטע שעובר במצוק, או קטע עם יתדות או סולם. לא רצים בו, ולא נכנסים אליו כשהסלע רטוב."
        : `סביב ק"מ ${kmAt(r.steep.at)} השיפוע מגיע לכ-${he(r.steep.pct)}%. שם עוברים להליכה.`,
    ]);
  // באזורים עם הרבה שטחי אש יש במקום זה אזהרה נפרדת ובולטת
  if (!r.army && !zone(r)?.fire) {
    const north = r.line.some(([, lat]) => lat > NORTH);
    out.push([
      { strong: "שטחי אש: " },
      ...(r.near
        ? [`המסלול עובר ליד שטח אימונים צבאי שמסומן במפה. ${r.near.at < 100 ? "בנקודת ההתחלה" : `סביב ק"מ ${kmAt(r.near.at)}`} הוא מתקרב אליו עד כ-${he(Math.max(100, Math.round(r.near.dist / 50) * 50))} מטר. `]
        : []),
      "אין לנו מקור רשמי. אנחנו מכירים רק שטחי אימונים שמסומנים ב-OpenStreetMap, ולכן המסלול עלול לעבור בשטח אש שלא מסומן שם. רואים שילוט צבאי? לא נכנסים בלי ",
      { link: "תיאום עם הצבא", href: IDF },
      ".",
      ...(north ? [" מתקשרים לפחות 3 ימים מראש למוקד התיאום של פיקוד הצפון, ", { tel: NORTH_FIRE }, ", ובודקים שמותר להיכנס לשטח."] : []),
    ]);
  }
  if (!r.army && r.library && r.near && zone(r)?.fire)
    out.push([{ strong: "קרוב לשטח אש: " }, `${r.near.at < 100 ? "בנקודת ההתחלה" : `סביב ק"מ ${kmAt(r.near.at)}`} המסלול מתקרב עד כ-${he(Math.max(100, Math.round(r.near.dist / 50) * 50))} מטר משטח אש שמסומן במפה. הגבול במפה לא רשמי, והוא יכול להיות קרוב יותר. נשארים על השביל, ואם רואים שלט של שטח אש חוזרים.`]);
  const fee = paid(r.reserves);
  if (r.reserves.length)
    out.push([
      { strong: "שמורות וגנים בדרך: " },
      `${r.reserves.slice(0, 5).join(", ")}${r.reserves.length > 5 ? " ועוד" : ""}. בדקו שעות פתיחה, סגירות ותשלום ב`,
      parks,
      " או בטלפון ",
      { tel: PARKS },
      ".",
      ...(fee.length
        ? [
            fee.length === r.reserves.length ? " הכניסה בתשלום, לפי " : ` בתשלום: ${fee.join(", ")}, לפי `,
            { link: "מחירון הרשות", href: PRICE_LIST },
            ". אפשר ",
            { link: "להזמין מקום מראש", href: BOOKING },
            ". בלי הזמנה נכנסים רק אם יש מקום, ויש אתרים שלא נכנסים אליהם בלי תיאום.",
          ]
        : []),
    ]);
  else out.push([{ strong: "שמורות וגנים: " }, "לא מצאנו שמורה בדרך, אבל המידע שלנו חלקי. בדקו גם ב", parks, "."]);
  out.push([{ strong: "שטח פרטי ושבילים סגורים: " }, "הגעתם לשער סגור, לגדר או לשלט שאוסר כניסה או מזהיר ממוקשים? לא ממשיכים, גם אם המסלול עובר שם. חוזרים באותה דרך."]);
  out.push([
    { strong: "חום ושיטפונות: " },
    "אנחנו לא יודעים מה מזג האוויר. בדקו את ",
    { link: "האזהרות של השירות המטאורולוגי", href: "https://ims.gov.il/he/imsWarnings" },
    ", ואל תיכנסו לערוץ נחל כשיש אזהרת שיטפונות.",
  ]);
  return out;
}

// ---------- מים ----------
export const WATER_NOTE = "המידע על המים מגיע מ-OpenStreetMap, ואף אחד לא בדק אותו. ברז יכול להיות סגור, מקולקל או בלי מים. לא בונים עליו לבד: יוצאים עם מספיק מים לכל הדרך.";
export const WATER_KIND = ["מי שתייה", "ברז, לא כתוב אם המים לשתייה", "מעיין, לא מי שתייה"];
export function waterRow(s: Pick<Stop, "at" | "dist" | "kind" | "name" | "n">): { km: string; what: string; where: string } {
  return {
    km: kmAt(s.at),
    what: `${WATER_KIND[s.kind]}${s.name ? `: ${s.name}` : ""}${s.n > 1 ? ` (${s.n} נקודות)` : ""}`,
    where: s.dist < 20 ? "על המסלול" : `כ-${he(Math.max(20, Math.round(s.dist / 10) * 10))} מטר מהמסלול`,
  };
}
/** משפט אחד: כמה נקודות מי שתייה, ומה הקטע הארוך ביותר בלי. */
export function waterLead(stops: Pick<Stop, "at" | "kind">[], length: number): string {
  const n = stops.filter((s) => s.kind === WATER.DRINK).length;
  if (!n) return "לפי המפה אין מי שתייה לאורך המסלול.";
  const d = longestDry(stops as Stop[], length);
  // ההפרש מהמספרים המעוגלים, כדי שהחשבון בדף יצא נכון
  const [from, to] = [Math.round(d.from / 100), Math.round(d.to / 100)];
  return `לפי המפה עוברים ליד מי שתייה ${n === 1 ? "פעם אחת" : `${n} פעמים`} לאורך המסלול. הקטע הארוך ביותר בלי מי שתייה במפה: ${he((to - from) / 10, 1)} ק"מ, מק"מ ${he(from / 10, 1)} עד ק"מ ${he(to / 10, 1)}.`;
}

// ---------- מקרא, פרופיל וטבלת קילומטרים ----------
export function offText(r: Pick<Route, "off" | "length">): string {
  const off = r.off.reduce((s, [a, b]) => s + b - a, 0);
  if (!off) return "";
  const pct = Math.max(1, Math.round((100 * off) / r.length));
  const where = r.off.slice(0, 5).map(([a, b]) => `${kmAt(a)} עד ${kmAt(b)}`);
  return `לא על שביל מסומן: ${pct}% מהמסלול` + (pct > 95 ? "." : `. ק"מ ${where.join(", ק\"מ ")}${r.off.length > 5 ? " ועוד" : ""}.`);
}

type Profiled = Pick<Route, "profile" | "length" | "minEle" | "maxEle" | "up">;
/** התוכן של ה-svg של הפרופיל, ברוחב 640 ובגובה 180. */
export function profileSvg(r: Profiled): string {
  const [W, H] = [640, 180];
  const span = Math.max(40, r.maxEle - r.minEle);
  const X = (d: number) => (d / r.length) * W;
  const Y = (z: number) => H - 14 - ((z - r.minEle) / span) * (H - 34);
  // יותר מנקודה לפיקסל לא נראה, ורק מכביד על הדף
  const every = Math.max(1, Math.floor(r.profile.length / 640));
  const pts = r.profile.filter((_, i) => i % every === 0 || i === r.profile.length - 1).map(([d, z]) => `${X(d).toFixed(1)},${Y(z).toFixed(1)}`).join(" L");
  return (
    `<title id="tr-svg-title">פרופיל גובה: מ-${he(r.minEle)} עד ${he(r.maxEle)} מטר, ${he(r.up)} מטר עלייה.</title>` +
    `<path d="M0,${H} L${pts} L${W},${H}Z" fill="#4b5d46" fill-opacity=".28"/>` +
    `<path d="M${pts}" fill="none" stroke="#4b5d46" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` +
    `<line id="tr-svg-at" x1="0" x2="0" y1="0" y2="${H}" stroke="#c1502e" stroke-width="2" vector-effect="non-scaling-stroke"/>`
  );
}
export const steepText = (s: Route["steep"]) => (s.pct < 4 ? "" : `הקטע הכי תלול: שיפוע ממוצע של כ-${he(s.pct)}% לאורך כ-120 מטר, סביב ק"מ ${kmAt(s.at)}.`);

const DIRS = ["צפון", "צפון מזרח", "מזרח", "דרום מזרח", "דרום", "דרום מערב", "מערב", "צפון מערב"];
/** שורה לכל קילומטר: ק"מ, כיוון, עלייה, ירידה, גובה בסוף */
export function kmRows(r: Pick<Route, "line" | "profile" | "length">): string[][] {
  const pos = (d: number) => r.line.find((p) => p[3] >= d) ?? r.line[r.line.length - 1];
  const rows: string[][] = [];
  for (let k = 0; k * 1000 < r.length - 100; k++) {
    const a = k * 1000;
    const b = Math.min(r.length, a + 1000);
    const [p, q] = [pos(a), pos(b)];
    const dir = Math.atan2((q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180), q[1] - p[1]);
    const c = totalClimb(r.profile.filter(([d]) => d >= a - 20 && d <= b + 20).map((s) => s[1]), 0, 3);
    rows.push([b - a < 990 ? kmAt(b) : String(k + 1), DIRS[Math.round(((dir * 180) / Math.PI + 360) / 45) % 8], `${he(c.up)} מ׳`, `${he(c.down)} מ׳`, `${he(q[2])} מ׳`]);
  }
  return rows;
}
