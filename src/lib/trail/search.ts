// חיפוש מקום ברשימה המקומית (places.json). קובץ נפרד כדי שאפשר יהיה לבדוק אותו: scripts/trail-map/places-test.ts
export type Place = [name: string, label: string, lon: number, lat: number, rank: number, also?: string];

/** דירוג 8: צמוד לגבול. 9: מחוץ לאזור. מוצאים אותם בחיפוש, אבל אי אפשר לצאת מהם. */
export const BORDER = 8;
export const OUTSIDE = 9;
export const supported = (p: Place) => p[4] < BORDER;
export const isTown = (p: Place) => !p[1] || p[1] === "שכונה";

export const norm = (s: string) => s.replace(/["'׳״`]/g, "").replace(/[-־–,.()]/g, " ").replace(/\s+/g, " ").trim();
/** בלי הבדלי כתיב: קריית/קרית, כינרת/כנרת, הארבל/ארבל. */
const loose = (s: string) =>
  norm(s)
    .split(" ")
    .map((w) => (w.length > 3 ? w.replace(/^ה/, "") : w))
    .map((w) => w[0] + w.slice(1).replace(/[יו]/g, ""));

/** "שמורת טבע הגלבוע" היא מה שמחפשים כשכותבים "הגלבוע". */
const short = (n: string) => n.replace(/^(גן לאומי|שמורת טבע|שמורת) /, "");

const KM = (a: Place, b: Place) => Math.hypot((a[2] - b[2]) * 94.5, (a[3] - b[3]) * 110.9);

export function find(all: Place[], query: string, max = 8): Place[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = loose(query);
  const scored: [number, Place][] = [];
  for (const p of all) {
    let best = Infinity;
    for (const raw of [p[0], ...(p[5]?.split("|") ?? [])]) {
      const n = norm(raw);
      const at = n.indexOf(q);
      if (at >= 0) best = Math.min(best, n === q || short(n) === q ? 0 : at === 0 ? 10 : n[at - 1] === " " ? 20 : 40);
      else if (best > 60) {
        const have = loose(raw);
        if (words.every((w) => have.some((h) => h.startsWith(w)))) best = have.length === words.length ? 60 : 70;
      }
    }
    if (best < Infinity) scored.push([best + p[4], p]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1][0].length - b[1][0].length).slice(0, max).map((s) => s[1]);
}

/** מה כתוב ליד השם ברשימה: סוג המקום, והיישוב הקרוב כדי להבדיל בין מקומות עם אותו שם. */
export function describePlace(all: Place[], p: Place): string {
  if (!supported(p) || !p[1]) return p[1];
  let near: Place | null = null;
  for (const t of all) {
    if (t[4] > 2) break; // הרשימה ממוינת לפי דירוג, והיישובים ראשונים
    if (!t[1] && (!near || KM(t, p) < KM(near, p))) near = t;
  }
  return near && KM(near, p) < 20 ? `${p[1]}, ליד ${near[0]}` : p[1];
}
