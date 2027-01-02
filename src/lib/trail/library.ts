// מבנה הנתונים של ספריית המסלולים, והכללים שמשותפים לסקריפט שבונה אותה (scripts/trail-map/library.ts) ולדפים.
import type { Route, SteepRun } from "./metrics.ts";

/**
 * מאיפה המסלול, ולכן כמה אפשר לסמוך עליו. לא מערבבים בין הסוגים.
 * marked: שביל מסומן לפי OpenStreetMap. computed: המחולל חישב ממפה. runner: רץ העלה, ומישהו אישר ידנית.
 * bike: מסלול אופניים מ-OpenStreetMap, רובם סינגלים. site: מסלול שפורסם, והקו שלו הוצמד למפה שלנו. link: אין אצלנו מסלול, רק קישור לדף באתר אחר (trail-links.json).
 */
export type Source = "marked" | "computed" | "bike" | "runner" | "site" | "link";
export const SOURCE: Record<Source, { label: string; text: string }> = {
  marked: { label: "שביל מסומן", text: "מסומן לפי OpenStreetMap, מפה שגולשים מעדכנים. לא רצנו בו, ואנחנו לא יודעים מה מצב הסימון בשטח." },
  computed: { label: "חושב ממפה", text: "המסלול נבנה אוטומטית משבילים שמופיעים במפה. אף אחד לא רץ בו כדי לבדוק." },
  bike: { label: "סינגל אופניים", text: "מסלול אופניים לפי OpenStreetMap, מפה שגולשים מעדכנים. לא רצנו בו ולא בדקנו אותו בשטח, ואנחנו לא יודעים אם הוא פתוח היום." },
  runner: { label: "רץ העלה ונבדק", text: "מי שהעלה את המסלול רץ אותו. אנחנו עברנו על הקובץ, לא על השטח." },
  site: { label: "לפי מסלול שפורסם", text: "הקו הותאם למפה לפי מסלול שפורסם. המרחק, העלייה והמים לפי המפה. לא בדקנו בשטח." },
  link: { label: "קישור לאתר אחר", text: "המסלול נמצא באתר אחר, ואצלנו יש רק קישור. לא בדקנו אותו. ייתכן שהוא עובר בשטח אש או מחוץ לאזור שהמחולל מכסה." },
};

/** מקטעי שביל ישראל, לפי החלוקה המקובלת (scripts/trail-map/israel.py) */
export const STAGES = 56;

export const LEVELS = ["מעט תלול", "תלול לפרקים", "טכני"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_TEXT: Record<Level, string> = {
  "מעט תלול": "כמעט אין קטעים תלולים, ואין קטע מצוקי לפי המפה.",
  "תלול לפרקים": "יש כמה קטעים תלולים, ואין קטע מצוקי לפי המפה.",
  "טכני": "יש הרבה קטעים תלולים, שיפוע של יותר מ-40% או קטע מצוקי לפי המפה.",
};

export const REGIONS = [
  "רמת הגולן", "הגליל העליון", "הגליל התחתון והכינרת", "הכרמל ורמות מנשה", "הגלבוע והעמקים", "השרון",
  "יער בן שמן ומודיעין", "הרי ירושלים", "שפלת יהודה ומישור החוף", "צפון הנגב", "ים המלח ומדבר יהודה", "הר הנגב והמכתשים", "הערבה ואילת", "יהודה ושומרון",
] as const;
export type Region = (typeof REGIONS)[number];

/** כרטיס עם קישור למסלול באתר אחר. המרחק והעלייה לפי מה שפורסם, והעלייה לא תמיד ידועה. שם האתר לא נשמר ולא מוצג */
export interface LinkCard {
  url: string;
  title: string;
  regions: Region[];
  km: number;
  up?: number;
  /** ביהודה ושומרון או צמוד אליהן: אזהרה אחרת בכרטיס */
  js?: true;
}

export interface Entry {
  /** שמות נוספים, מ-trail-names.json. הכותרת והכתובת לא משתנות */
  also?: string[];
  /** חלק מהכתובת. לא משתנה אחרי שהמסלול עלה */
  slug: string;
  title: string;
  /** שם השביל כולו. המסלול יכול להיות מקטע שלו */
  trail: string;
  from: string;
  to: string;
  source: Source;
  /** מספר המסלול ב-OpenStreetMap */
  osm?: number;
  /** מסלול אופניים: כמה אחוז ממנו הוא שביל צר לפי המפה, ובאיזה כיוון רוכבים אם זה כתוב שם */
  single?: number;
  ride?: "cw" | "ccw" | "oneway";
  /** רק כשהמסלול הגיע מרץ. מקור של מסלול שפורסם לא נכתב כאן (החלטה של תומר, 24.12.2026) */
  credit?: { name: string; url?: string; license?: string; ran?: string };
  /** קטע ארוך שמורכב מכמה מקטעים שמופיעים גם לבד */
  long?: boolean;
  /** שביל ישראל: מספר המקטע, 1 בחרמון ו-56 באילת */
  stage?: number;
  /** מטרים בקו אווירי מההתחלה ומהסיום לכביש הקרוב לפי המפה. רק במקטעים של שביל ישראל */
  road?: [number, number];
  km: number;
  up: number;
  down: number;
  min: number;
  max: number;
  trailPct: number;
  pavedPct: number;
  streetPct: number;
  markedPct: number;
  /** מטרים לאורך כביש ראשי */
  busy: number;
  shape: "loop" | "oneway";
  /** מטרים בין ההתחלה לסיום, בקו אווירי */
  apart: number;
  regions: Region[];
  colours: number[];
  level: Level;
  steep: { pct: number; at: number };
  steepRuns: SteepRun[];
  /** קטעים מצוקיים לפי המפה: [ממטר, עד מטר] */
  tech: [number, number][];
  /** קטעים שאין להם דרך רציפה במפה, רק ב-source site: [ממטר, עד מטר] */
  nomap?: [number, number][];
  // ---------- רק במסלולים שמוצגים שלמים, עם אזהרה (trail-warned.json). הכול [ממטר, עד מטר] ----------
  /** בתוך שטח אימונים שמסומן במפה: רק בתיאום עם הצבא */
  fire?: [number, number][];
  /** פחות מכקילומטר מגבול המדינה */
  strip?: [number, number][];
  /** ביהודה ושומרון */
  js?: [number, number][];
  /** מה יש בדרך לפי המפה, ובכבישים גם מספר הכביש. נכתב ב-scripts/trail-map/annotate.py, ושם גם הרשימה */
  marks?: [number, number, string, string?][];
  /** מה שכתוב במפה על כל המסלול, ואם זה אומר שאסור להיכנס */
  shut?: [string, boolean];
  /** המסלול השלם של מסלולים שנמצאים בספרייה הרגילה חתוכים */
  of?: string[];
  water: { at: number; dist: number; kind: number; name?: string; n: number }[];
  /** הקטע הארוך ביותר בלי מי שתייה לפי המפה */
  dry: [number, number];
  pois: { at: number; name: string; kind: string }[];
  reserves: string[];
  /** חציות של כביש ראשי בלי מעבר מסומן */
  crossings: number[];
  /** מספר החציות במעבר שמסומן במפה */
  marked: number;
  near: { dist: number; at: number } | null;
  /** מקומות שבהם יורדים לרגע מהשביל המסומן כדי לעקוף משהו */
  detours: { at: number; m: number; why: string }[];
  /** השביל ממשיך, אבל המסלול שלנו לא: למה */
  cut: { before?: string; after?: string };
  start: [number, number];
  end: [number, number];
  repeated: number;
  prev?: string;
  next?: string;
  spark: number[];
}

/** רמה לפי השיפוע ולפי קטעים שמסומנים במפה כמצוקיים. רוחב השביל, אבנים ודרדרת לא ידועים. LEVEL_TEXT אומר בדיוק מה שנמדד כאן. */
export function levelOf(r: Pick<Route, "length" | "tech" | "steep">, steep: SteepRun[]): Level {
  const share = steep.reduce((s, x) => s + x.to - x.from, 0) / r.length;
  if (r.tech > 0 || share > 0.08 || r.steep.pct > 40) return "טכני";
  return share > 0.015 || r.steep.pct > 25 ? "תלול לפרקים" : "מעט תלול";
}

export function regionAt(lon: number, lat: number): Region {
  if (lat < 30.35) return lon < 34.8 && lat > 30.1 ? "הר הנגב והמכתשים" : "הערבה ואילת";
  if (lat < 31.0 && lon > 35.12) return "הערבה ואילת";
  if (lat < 31.12) return "הר הנגב והמכתשים";
  if (lat < 31.62 && lon > 35.1) return "ים המלח ומדבר יהודה";
  if (lat < 31.5) return "צפון הנגב";
  if (lat < 31.87 && lon > 35.28) return "ים המלח ומדבר יהודה";
  if (lat < 31.87) return lon > 34.96 ? "הרי ירושלים" : "שפלת יהודה ומישור החוף";
  if (lat < 32.12) return lon > 34.86 ? "יער בן שמן ומודיעין" : "שפלת יהודה ומישור החוף";
  if (lon > 35.62 && lat > 32.66) return "רמת הגולן";
  if (lat < 32.48 && lon < 35.1) return "השרון";
  if (lat < 32.86 && lon < 35.17) return "הכרמל ורמות מנשה";
  if (lat < 32.64) return "הגלבוע והעמקים";
  return lat < 32.9 ? "הגליל התחתון והכינרת" : "הגליל העליון";
}

/** האזורים שהמסלול עובר בהם, הגדול ראשון. אזור נספר מרבע מהמסלול ומעלה. */
export function regionOf(line: Route["line"]): Region[] {
  const c = new Map<Region, number>();
  for (let i = 1; i < line.length; i++) {
    const k = regionAt(line[i][0], line[i][1]);
    c.set(k, (c.get(k) ?? 0) + line[i][3] - line[i - 1][3]);
  }
  const all = line[line.length - 1][3];
  const s = [...c].sort((a, b) => b[1] - a[1]);
  return s.filter(([, m], i) => !i || m >= 0.25 * all).map(([k]) => k);
}
