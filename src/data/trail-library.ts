// ספריית מסלולי השטח. הקבצים trail-library.json ו-trail-warned.json נוצרים ב-scripts/trail-map/library.ts, לא עורכים אותם ידנית.
// מסלול של רץ נכנס ל-trail-library-extra.json באותו מבנה, עם source ו-credit.
// trail-links.json: קישורים למסלולים שנמצאים רק באתרים אחרים. המרחק והעלייה לפי האתר, ואת המקום והאזור כתבנו אנחנו.
import data from "./trail-library.json";
import extra from "./trail-library-extra.json";
import linkData from "./trail-links.json";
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
 * כבוי עד שנדע באיזו תוכנית של Netlify האתר נמצא. בתוכנית הישנה יש 100 הגשות בחודש לכל הטפסים יחד,
 * והצפה של מסלולים תבוא על חשבון פניות של מתאמנים.
 */
export const UPLOADS = false;

// annotate.py כותב את ההערות אחרי library.ts. בלעדיהן אסור להציג את המסלולים האלה
if (WARNED && !(warnedData as { notes?: boolean }).notes) throw new Error("trail-warned.json בלי הערות: להריץ את scripts/trail-map/annotate.py");
const warned = (WARNED ? warnedData.routes : []) as unknown as { entry: Entry; line: number[]; route: Packed }[];
export const warnedFiles = new Map(warned.map((w) => [w.entry.slug, w]));
export const routes = [...data.routes, ...extra.routes, ...warned.map((w) => w.entry)] as unknown as Entry[];
export const links = linkData.links as unknown as LinkCard[];
export const builtOn = data.built;
