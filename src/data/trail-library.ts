// ספריית מסלולי השטח. הקבצים trail-library.json ו-trail-warned.json נוצרים ב-scripts/trail-map/library.ts, לא עורכים אותם ידנית.
// מסלול של רץ נכנס ל-trail-library-extra.json באותו מבנה, עם source ו-credit.
// trail-names.json: שמות נוספים שרצים ורוכבים מכירים, לפי הכתובת של המסלול. נכתב ידנית, והמחולל של הספרייה לא נוגע בו.
// trail-links.json: קישורים למסלולים שנמצאים רק באתרים אחרים. המרחק והעלייה לפי האתר, ואת המקום והאזור כתבנו אנחנו.
import data from "./trail-library.json";
import extra from "./trail-library-extra.json";
import linkData from "./trail-links.json";
import nameData from "./trail-names.json";
import warnedData from "./trail-warned.json";
import type { Entry, LinkCard } from "../lib/trail/library";
import type { Packed } from "../lib/trail/pack";

/**
 * המתג של המסלולים שמוצגים שלמים עם אזהרה: מסלולים שפורסמו ולא עברו את הסינון, עם הערות על מה שיש בדרך.
 * false מוריד הכול: הדפים, הכרטיסים, הסינון, הקו במפה והקובץ לשעון.
 */
export const WARNED = true;

/**
 * המתג של "שלחו מסלול": הדף /trail-running/share/, הקישור אליו והסעיף במדיניות הפרטיות.
 * פתוח מ-25.12.2026. שום מסלול לא נכנס לספרייה לבד: כל הגשה נבדקת, ורק מה שתומר מאשר מתפרסם.
 * false מוריד את הדף, את הקישור ואת הסעיף, למשל אם מגיעה הצפה של הגשות שפוגעת בטפסים של המתאמנים.
 */
export const UPLOADS = true;

// annotate.py כותב את ההערות אחרי library.ts. בלעדיהן אסור להציג את המסלולים האלה
if (WARNED && !(warnedData as { notes?: boolean }).notes) throw new Error("trail-warned.json בלי הערות: להריץ את scripts/trail-map/annotate.py");
const warned = (WARNED ? warnedData.routes : []) as unknown as { entry: Entry; line: number[]; route: Packed }[];
export const warnedFiles = new Map(warned.map((w) => [w.entry.slug, w]));
const names = nameData.names as Record<string, string[]>;
export const routes = ([...data.routes, ...extra.routes, ...warned.map((w) => w.entry)] as unknown as Entry[]).map((e) => (names[e.slug] ? { ...e, also: names[e.slug] } : e));
export const links = linkData.links as unknown as LinkCard[];
export const builtOn = data.built;
