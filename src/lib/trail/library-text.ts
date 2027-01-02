// הטקסטים של ספריית המסלולים. כל משפט נבנה רק ממספרים ומשמות שיש בנתונים.
import { SOURCE, STAGES, type Entry } from "./library.ts";
import { COLOUR_NAME, LONG, LONG_PLAN, he, kmAt } from "./notes.ts";
import { WATER } from "./water.ts";

/** אותם גבולות כמו במחולל: עד 15 מטר לקילומטר, עד 30, ומעל */
export const climbOf = (e: Pick<Entry, "km" | "up">) => (e.up / e.km <= 15 ? "מתון" : e.up / e.km <= 30 ? "בינוני" : "הררי");
/** ההתחלה והסיום לא באותה נקודה, אבל במרחק הליכה: אין צורך בהסעה */
export const almostLoop = (e: Pick<Entry, "shape" | "apart">) => e.shape === "oneway" && e.apart <= 450;
export const shapeOf = (e: Pick<Entry, "shape" | "apart">) => (e.shape === "loop" ? "מעגלי" : almostLoop(e) ? "כמעט מעגלי" : "כיוון אחד");
export const drinks = (e: Pick<Entry, "water">) => e.water.filter((w) => w.kind === WATER.DRINK).length;
export const waterShort = (e: Pick<Entry, "water">) => {
  const n = drinks(e);
  return n ? `עוברים ליד מי שתייה ${n === 1 ? "פעם אחת" : `${n} פעמים`} לפי המפה` : "אין מי שתייה לפי המפה";
};

/** מעיין שעוברים לידו: עד 100 מטר מהמסלול. מעיין הוא אף פעם לא מי שתייה */
export const SPRING_NEAR = 100;
export const springsOf = (e: Pick<Entry, "water">) => e.water.filter((w) => w.kind === WATER.SPRING && w.dist <= SPRING_NEAR);
/** "מעיין בדרך" או "מעיינות בדרך", ואז השמות */
export const springLead = (e: Pick<Entry, "water">) => (new Set(springsOf(e).map((w) => w.name ?? w.at)).size > 1 ? "מעיינות בדרך" : "מעיין בדרך");
/** שמות המעיינות לפי הסדר בדרך, בלי חזרות. בלי שם במפה: כמה כאלה יש */
export function springText(e: Pick<Entry, "water">, max = 3): string {
  const list = springsOf(e);
  if (!list.length) return "";
  const names = [...new Set(list.flatMap((w) => (w.name ? [w.name] : [])))];
  const plain = new Set(list.filter((w) => !w.name).map((w) => `${Math.round(w.at / 500)}`)).size;
  const rest = Math.max(0, names.length - max) + plain;
  const shown = names.slice(0, max).join(", ");
  if (!shown) return rest === 1 ? "מעיין בלי שם במפה" : `${rest} מעיינות בלי שם במפה`;
  return `${shown}${rest ? ` ועוד ${rest === 1 ? "אחד" : rest === 2 ? "שניים" : rest}` : ""}`;
}

/** התווית. מסלול אופניים שרובו דרכי עפר הוא לא סינגל */
export const labelOf = (e: Pick<Entry, "source" | "single" | "trail">) => (e.source === "bike" && (e.single ?? 0) < 50 && !e.trail.includes("סינגל") ? "מסלול אופניים" : SOURCE[e.source].label);
/** האזהרה הקצרה של מסלול אופניים */
export function bikeText(e: Pick<Entry, "source" | "ride">): string {
  if (e.source !== "bike") return "";
  const way = { cw: "לפי המפה, כיוון הרכיבה כאן הוא עם כיוון השעון.", ccw: "לפי המפה, כיוון הרכיבה כאן הוא נגד כיוון השעון.", oneway: "לפי המפה רוכבים כאן רק בכיוון אחד." };
  return `הם יכולים להגיע מהר, גם מאחוריכם. תנו להם לעבור ורוצו בלי אוזניות. ${e.ride ? `${way[e.ride]} בדקו גם את השלטים בשטח.` : "אם יש בשטח סימון לכיוון הרכיבה, שימו לב מאיפה הרוכבים מגיעים."}`;
}

const CUT: Record<string, string> = {
  border: "השביל ממשיך לאזור שלא נכנס לספרייה: יהודה ושומרון, עזה או קרוב לגבול",
  military: "השביל נכנס לשטח צבאי שמסומן במפה, או עובר צמוד אליו",
  mines: "השביל מתקרב לשדה מוקשים שמסומן במפה",
  pit: "השביל עובר במחצבה או במטמנה",
  closed: "השביל עובר בשטח סגור",
  access: "השביל עובר בדרך סגורה או פרטית",
  scramble: "לפי המפה יש שם קטע הררי שדורש ניסיון, ולפעמים צריך להיעזר בידיים",
  reserve: "השביל ממשיך בתוך שמורה במקום שאין בו שביל במפה, ובשמורות הולכים רק בשבילים מסומנים",
  gate: "יש שער סגור לפי המפה",
  motorway: "השביל מגיע לכביש מהיר, ולא מצאנו במפה מעבר",
  busy: "השביל ממשיך לאורך כביש ראשי",
  rail: "השביל חוצה מסילה במקום בלי מעבר במפה",
  fence: "השביל חוצה גדר בלי שער במפה",
  water: "השביל עובר במים",
  river: "השביל חוצה נהר בלי מעבר במפה",
};
/** למה המסלול שלנו מתחיל או נגמר באמצע השביל */
export function cutText(e: Entry): string[] {
  const what = (why: string) => (CUT[why] ?? "חסר שם במפה חיבור שאפשר לסמוך עליו").replace(/^השביל/, e.source === "site" ? "המסלול שפורסם" : "השביל");
  const say = (why: string | undefined, where: string) => (why ? `${where}: ${what(why)}.` : "");
  return [say(e.cut.before, "לפני נקודת ההתחלה"), say(e.cut.after, "אחרי נקודת הסיום")].filter(Boolean);
}

const sea = (m: number) => (m < 0 ? `${he(-m)} מטר מתחת לפני הים` : `${he(m)} מטר`);
const heights = (e: Entry) => (e.max < 0 ? `כל המסלול מתחת לפני הים, בין ${he(-e.min)} ל-${he(-e.max)} מטר.` : `הנקודה הגבוהה בגובה ${sea(e.max)}, והנמוכה ${e.min < 0 ? "" : "בגובה "}${sea(e.min)}.`);

export function describeRoute(e: Entry): string[] {
  const out: string[] = [];
  const part = (e.source === "marked" || e.source === "bike") && e.title !== e.trail && !e.title.startsWith(`${e.trail}, המסלול המלא`) && !/^שביל (אדום|כחול|ירוק|שחור)$/.test(e.trail);
  out.push(
    e.shape === "loop"
      ? `מסלול מעגלי של ${he(e.km, 1)} ק"מ. מתחילים ומסיימים ליד ${e.from}.`
      : `${he(e.km, 1)} ק"מ${almostLoop(e) ? ", כמעט מעגלי" : " בכיוון אחד"}${e.stage ? `, מקטע ${e.stage} מתוך ${STAGES} בשביל ישראל` : part ? `, חלק מ${e.trail}` : ""}. מתחילים ליד ${e.from} ומסיימים ${e.from === e.to ? "באותו אזור" : `ליד ${e.to}`}.`,
  );
  out.push(`לאורך הדרך עולים ${he(e.up)} מטר ויורדים ${he(e.down)} מטר. ${heights(e)}`);
  const surf = [e.trailPct >= 100 ? "לפי המפה, כל הדרך על שבילים ודרכי עפר" : `לפי המפה, ${e.trailPct}% מהדרך על שבילים ודרכי עפר`];
  if (e.pavedPct >= 3) surf.push(`${e.pavedPct}% בשבילים סלולים`);
  if (e.streetPct >= 3) surf.push(`${e.streetPct}% ברחובות ובכבישים`);
  const none = Math.round((e.nomap ?? []).reduce((s, [a, b]) => s + b - a, 0) / e.km / 10);
  if (none >= 1) surf.push(`${none}% במקום שאין בו שביל במפה`);
  const rest = 100 - e.trailPct - e.pavedPct - e.streetPct - none;
  if (rest >= 3) surf.push(`ועל ${rest}% מהדרך אין לנו מידע`);
  const col = e.colours.map((c) => COLOUR_NAME[c]);
  out.push(`${surf.join(", ")}.${col.length ? ` ${col.length === 1 ? "צבע הסימון" : "צבעי הסימון"}: ${col.join(", ")}.` : ""}`);
  if (e.repeated > 10 && (e.shape === "loop" || e.source === "site" || e.source === "bike")) out.push(`בכ-${e.repeated}% מהדרך חוזרים על קטע שכבר רצתם בו.`);
  if (e.km >= LONG) out.push(`מסלול ארוך. ${LONG_PLAN}`);
  return out;
}
/** מסלול שפורסם: איפה הקו עובר במקום שאין בו דרך במפה */
export function nomapText(e: Pick<Entry, "nomap">): string {
  if (!e.nomap?.length) return "";
  const all = e.nomap.reduce((s, [a, b]) => s + b - a, 0);
  return `${e.nomap.length === 1 ? "הקטע הזה לא מופיע" : "הקטעים האלה לא מופיעים"} במפה שלנו: ק"מ ${e.nomap.map(([a, b]) => `${kmAt(a)} עד ${kmAt(b)}`).join(", ")}, ${all < 950 ? `${he(Math.max(10, Math.round(all / 10) * 10))} מטר` : `${he(all / 1000, 1)} ק"מ`}${e.nomap.length > 1 ? " בסך הכול" : ""}. אנחנו לא יודעים אם יש שם שביל, ואם מותר לעבור שם. הקו שם הוא של המסלול שפורסם.`;
}
/** קטעים שנוגעים זה בזה, אחרי עיגול לק"מ שכתוב בדף, הם קטע אחד */
export const joined = (list: [number, number, ...unknown[]][]) =>
  list.reduce<[number, number][]>((out, [a, b]) => {
    const last = out[out.length - 1];
    if (last && a >= last[0] && kmAt(a) === kmAt(last[1])) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
    return out;
  }, []);
export const span = (list: [number, number, ...unknown[]][]) => `ק"מ ${[...new Set(joined(list).map(([a, b]) => (kmAt(a) === kmAt(b) ? kmAt(a) : `${kmAt(a)} עד ${kmAt(b)}`)))].join(", ")}`;
const total = (list: [number, number, ...unknown[]][]) => list.reduce((s, [a, b]) => s + b - a, 0);
/** יותר קטעים מזה: כותבים סיכום, והרשימה המלאה נפתחת בלחיצה */
export const MANY = 6;
const EDGES = "הגבולות במפה לא רשמיים, ולכן מתאמים את כל המסלול ולא רק את הקטעים האלה.";
/** מסלול שמוצג עם אזהרה: איפה הוא בתוך שטח אש */
export function fireText(e: Pick<Entry, "fire" | "km">): string {
  if (!e.fire) return "";
  const parts = joined(e.fire).length;
  if (parts > MANY) return `לפי המפה, ${he(total(e.fire) / 1000, e.km < 100 ? 1 : 0)} מתוך ${he(e.km, e.km < 100 ? 1 : 0)} ק"מ עוברים בשטח אש, ב-${parts} קטעים. ${EDGES}`;
  const m = total(e.fire);
  const all = m / 1000 > e.km - 0.25;
  const size = m < 950 ? `כ-${he(Math.max(50, Math.round(m / 50) * 50))} מטר` : `${he(m / 1000, 1)} ק"מ`;
  return `${all ? "לפי המפה, כל המסלול בתוך שטח אש." : `לפי המפה, ${size} מתוך ${he(e.km, 1)} ק"מ עוברים בשטח אש: ${span(e.fire)}.`} ${EDGES}`;
}
export function jsText(e: Pick<Entry, "js" | "km">): string {
  if (!e.js) return "";
  const all = total(e.js) / 1000 > e.km - 0.25;
  return `${all ? "המסלול כולו ביהודה ושומרון." : `חלק מהמסלול ביהודה ושומרון: ${span(e.js)}.`} לשטח A אסור לישראלים להיכנס. במפה המסלול נשאר מחוץ לו, אבל הגבול שם לא רשמי ואי אפשר לסמוך עליו לבד. לפני שיוצאים מבררים מה המצב באזור ואם מותר להיכנס.`;
}
export const stripText = (e: Pick<Entry, "strip">) => (e.strip ? `קרוב לגבול המדינה, כקילומטר או פחות: ${span(e.strip)}. מבררים מראש שמותר לעבור שם. אין תשובה? לא יוצאים.` : "");
/** לכל סוג: מה יש שם, ומה עושים */
const MARK: Record<string, [string, string]> = {
  highway: ["", "התנועה שם מהירה. לא רצים שם, ומתכננים מראש דרך אחרת"],
  busy: ["", "רצים שם רק אם יש שוליים רחבים, וגם אז נזהרים מהמכוניות"],
  xhighway: ["", "במפה לא מסומן שם מעבר חציה. מתכננים מראש איפה חוצים בבטחה"],
  xbusy: ["", "במפה לא מסומן שם מעבר חציה. לא רואים רחוק לשני הכיוונים? לא חוצים שם"],
  xsafe: ["", "לפי המפה יש שם מעבר חציה"],
  side: ["", "לפי המפה יש לידו שביל, מדרכה או דרך צדדית. רצים שם, לא על הכביש"],
  under: ["", "לפי המפה לא חוצים שם את הכביש עצמו"],
  edge: ["", "שימו לב למכוניות"],
  army: ["שטח צבאי לפי המפה", "לא נכנסים בלי אישור מהצבא"],
  guard: ["דרך צבאית לפי המפה", "לא נכנסים בלי אישור מהצבא"],
  beside: ["עד כ-100 מטר משטח צבאי שמסומן במפה", "לא יורדים מהשביל. רואים שלט צבאי? לא עוברים אותו, גם אם הקובץ ממשיך הלאה"],
  scramble: ["קטע הררי למנוסים בלבד", "לפעמים צריך להיעזר בידיים"],
  faint: ["לפי המפה, השביל כמעט לא נראה בשטח", "עוקבים אחרי הקו בשעון או בטלפון"],
  access: ["דרך סגורה או פרטית לפי המפה", "לא נכנסים בלי רשות"],
  closed: ["שטח סגור או פרטי לפי המפה", "לא נכנסים בלי רשות"],
  build: ["הדרך עדיין בבנייה לפי המפה", "ייתכן שאי אפשר לעבור"],
  pit: ["מחצבה או מטמנה לפי המפה", "לא נכנסים בלי אישור"],
  sink: ["אזור בולענים ליד ים המלח", "הקרקע עלולה לקרוס, ובמפה אין שם דרך. לא נכנסים"],
  water: ["מקום שמסומן במפה כמים", "אחרי גשם ייתכן שאי אפשר לעבור"],
  gate: ["יש שער", "במפה הוא מסומן כסגור"],
  fence: ["יש גדר", "במפה לא מסומן בה שער. לא עוברים את הגדר"],
  river: ["יש נחל זורם", "במפה לא מסומן איפה עוברים אותו"],
  rail: ["יש מסילת רכבת", "במפה לא מסומן שם מעבר. לא חוצים מסילה בלי מעבר"],
  railsafe: ["חוצים מסילת רכבת", "לפי המפה יש שם מעבר"],
};
/** נקודה אחת בדרך, ולא קטע */
const SPOT = new Set(["rail", "railsafe", "river", "fence", "gate"]);
const ROADS = new Set(["highway", "busy", "xhighway", "xbusy", "xsafe", "side", "under", "edge"]);
/** אסור להיכנס בלי אישור, או סכנת חיים: האזהרה בראש הדף אדומה */
const RED = new Set(["highway", "xhighway", "rail", "army", "guard", "access", "closed", "pit", "sink", "gate"]);
export const isRed = (e: Pick<Entry, "fire" | "marks" | "shut">) => !!e.fire || !!e.shut?.[1] || !!e.marks?.some((m) => RED.has(m[2]));
type Marked = Pick<Entry, "marks" | "nomap">;
const runs = (e: Marked) => e.marks ?? [];
/** קטעים בשמורה שאין בהם שביל במפה */
export const unmarked = (e: Marked) => runs(e).filter((m) => m[2] === "reserve");
export function unmarkedText(e: Marked): string {
  const list = unmarked(e);
  if (!list.length) return "";
  const m = total(list);
  return `${list.length === 1 ? "קטע" : "קטעים"} בלי שביל במפה: ${span(list)}, בסך הכול ${m < 950 ? `כ-${he(Math.round(m / 10) * 10)} מטר` : `${he(m / 1000, 1)} ק"מ`}. בשמורה נשארים רק על שבילים מסומנים, גם אם הקו יוצא מהם.`;
}
const size = (m: number) => (m < 950 ? `${he(Math.max(10, Math.round(m / 10) * 10))} מטר` : `${he(m / 1000, 1)} ק"מ`);
const has = (e: Marked, ...why: string[]) => runs(e).some((m) => why.includes(m[2]));
/** מה יש בדרך, לפי סוג ולפי כביש. קטעים בלי שביל בשמורה כתובים בנפרד: unmarkedText */
export function markTexts(e: Marked): string[] {
  const by = new Map<string, [number, number][]>();
  for (const [a, b, why, ref] of runs(e)) if (why !== "reserve") by.set(`${why}|${ref ?? ""}`, [...(by.get(`${why}|${ref ?? ""}`) ?? []), [a, b]]);
  // קודם מה שמסוכן או סגור, ובתוך כל קבוצה לפי הסדר בדרך
  const calm = (k: string) => Number(!RED.has(k.split("|")[0]));
  return [...by].sort(([a], [b]) => calm(a) - calm(b)).map(([key, list]) => {
    const [why, ref] = key.split("|");
    const [what, act] = MARK[why] ?? ["קטע שחסר בו מידע במפה", "מבררים לפני שיוצאים"];
    const road = `כביש ראשי (${ref ? `כביש ${ref.split(";").join(" ו-")}` : "בלי מספר במפה"})`;
    const where = `${size(total(list))}, ${list.length > 1 ? span(list) : kmAt(list[0][0]) === kmAt(list[0][1]) ? `בק"מ ${kmAt(list[0][0])}` : `מק"מ ${kmAt(list[0][0])} עד ${kmAt(list[0][1])}`}`;
    if (why === "highway" || why === "busy") return `יש ${road}, ${where}. ${act}.`;
    if (why === "side") return `המסלול צמוד ל${road}, ${where}. ${act}.`;
    // בחצייה כותבים מקום ולא אורך
    const at = `בק"מ ${[...new Set(list.map(([a, b]) => kmAt((a + b) / 2)))].join(", ").replace(/, ([^,]+)$/, " ו-$1")}`;
    if (why === "edge") {
      const [does, when] = list.length > 1 ? ["מתחיל ונגמר", "ביציאה ובסיום"] : list[0][0] === 0 ? ["מתחיל", "כשיוצאים"] : ["נגמר", "כשמסיימים"];
      return `המסלול ${does} ליד ${road}, ${at}. ${act} ${when}.`;
    }
    if (why === "under") return `המסלול עובר מעל ${road} או מתחתיו, ${at}. ${act}.`;
    if (ROADS.has(why)) return `המסלול חוצה ${road} ${at}. ${act}.`;
    return SPOT.has(why) ? `${at} ${what}. ${act}.` : `${what}, ${where}. ${act}.`;
  });
}
/** יותר מחצי מהדרך על כביש, רחוב או שביל סלול */
export const isPaved = (e: Pick<Entry, "pavedPct" | "streetPct">) => e.pavedPct + e.streetPct > 50;
/** הצבע של תווית אזהרה: אדום כשאסור להיכנס בלי אישור או כשיש סכנת חיים */
export const warnClass = (label: string) => (/^(שטח אש|שטח צבאי|לאורך כביש ראשי מהיר|חוצה כביש ראשי מהיר|חוצה מסילה|דרך סגורה|מחצבה|בולענים|לפי המפה: סגור)/.test(label) ? "is-army" : label === PAVED ? "is-plain" : "is-caution");
const PAVED = "רובו סלול";
/** התוויות של מסלול עם אזהרה, בכרטיס, בראש הדף ובתיאור של הקובץ לשעון */
export function warnedLabels(e: Pick<Entry, "fire" | "marks" | "nomap" | "js" | "strip" | "shut" | "pavedPct" | "streetPct">): string[] {
  const along = (why: string) => size(total(runs(e).filter((m) => m[2] === why)));
  const out = [
    ...(e.fire ? ["שטח אש: רק באישור הצבא"] : []),
    ...(has(e, "army", "guard") ? ["שטח צבאי: רק באישור"] : []),
    ...(e.shut ? [e.shut[1] ? "לפי המפה: סגור או מסוכן" : "יש הערה על מצב המסלול"] : []),
    ...(e.js ? ["ביהודה ושומרון: בררו מראש"] : []),
    ...(e.strip ? ["קרוב לגבול: בררו מראש"] : []),
    ...(has(e, "highway") ? [`לאורך כביש ראשי מהיר, ${along("highway")}`] : has(e, "xhighway") ? ["חוצה כביש ראשי מהיר"] : []),
    ...(has(e, "rail") ? ["חוצה מסילה, אין מעבר במפה"] : []),
    ...(has(e, "access", "closed", "gate") ? ["דרך סגורה או פרטית"] : []),
    ...(has(e, "pit") ? ["מחצבה או מטמנה"] : []),
    ...(has(e, "sink") ? ["בולענים"] : []),
    ...(has(e, "busy") ? [`לאורך כביש ראשי, ${along("busy")}`] : []),
    ...(unmarked(e).length ? ["קטע בלי שביל מסומן: בררו מראש"] : []),
  ];
  if (!out.length && (e.marks || e.nomap)) out.push("יש הערות על המסלול");
  if (isPaved(e)) out.push(PAVED);
  return out;
}

/** מקטע של שביל ישראל שמתחיל או נגמר רחוק מכביש */
export function roadText(e: Pick<Entry, "road" | "from" | "to">): string {
  if (!e.road) return "";
  const [a, b] = e.road.map((m) => (m > 1500 ? `כ-${he(m / 1000, 1)} ק"מ` : ""));
  if (!a && !b) return "";
  return `${a ? `מנקודת ההתחלה לכביש הקרוב יש ${a}${b ? `, ומנקודת הסיום ${b}` : ""}` : `מנקודת הסיום לכביש הקרוב יש ${b}`}. אלה מרחקים בקו אווירי לפי המפה, והדרך בפועל יכולה להיות ארוכה יותר.`;
}
/** מסלול בכיוון אחד: איך חוזרים */
export const backText = (e: Entry) =>
  e.shape === "loop"
    ? ""
    : almostLoop(e)
    ? `המסלול נגמר במרחק של כ-${he(Math.round(e.apart / 10) * 10)} מטר מנקודת ההתחלה, בקו אווירי. בודקים במפה איך חוזרים אליה.`
    : `המסלול לא חוזר להתחלה. בין ההתחלה לסיום יש ${kmAt(e.apart)} ק"מ בקו אווירי, ולכן צריך הסעה או רכב בצד השני. הלוך וחזור באותה דרך יוצא ${he(2 * e.km, 1)} ק"מ, ובדרך חזרה עולים ${he(e.down)} מטר.`;
export const metaText = (e: Entry) =>
  `${e.title}: ${he(e.km, 1)} ק"מ, ${he(e.up)} מטר עלייה, ${shapeOf(e)}.${e.fire ? " עובר בשטח אש: לא יוצאים בלי אישור מהצבא." : isRed(e) ? " יש בו קטעים מסוכנים או סגורים." : ""}${unmarked(e).length ? " יש בו קטע בלי שביל מסומן." : ""} מפה, פרופיל גובה, נקודות מים לפי המפה, אזהרות וקובץ GPX לשעון.`;
