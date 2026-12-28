// אילו מרוצים מתוך races.json הם מרוצי שטח. ב-races.json אין שדה כזה, ולכן הרשימה כאן ידנית.
// נכנס רק מרוץ שהמארגן עצמו מתאר את המסלול שלו כשטח, שבילים או דרכי עפר (נבדק באתרי המרוצים ב-23.12.2026).
// התאריך, המרחקים והקישור נלקחים תמיד מ-races.json, כך שהם מתעדכנים לבד.
import racesData from "./races.json";

const TRAIL_RACES: { match: string; surface: string }[] = [
  { match: "אולטרה דזרט", surface: "מדבר, דרכי עפר ושבילים" },
  { match: "מרוץ חופי הזהב", surface: "חוף ים ושבילים מסומנים" },
  { match: "אתגר DMR", surface: "שטח מדברי באזור דימונה" },
  { match: "חצי מרתון התבור", surface: "שטח ושבילי יער למרגלות התבור" },
  { match: "מרוץ הרי הגעש", surface: "שטח בצפון הגולן" },
  { match: "חרמון צ'אלנג'", surface: "טיפוס הררי טכני" },
  { match: "מרוץ הבוז", surface: "שבילי כורכר ודרכים חקלאיות בין כרמים" },
];

export interface TrailRace {
  name: string;
  date: string;
  distanceLabel: string;
  link: string | null;
  surface: string;
}

export function upcomingTrailRaces(today = new Date().toISOString().slice(0, 10)): TrailRace[] {
  return racesData.israel
    .flatMap((r) => {
      const t = TRAIL_RACES.find((x) => r.name.includes(x.match));
      return t && r.date >= today
        ? [{ name: r.name, date: r.date, distanceLabel: r.distanceLabel ?? "מרחקים יפורסמו בהמשך", link: r.link, surface: t.surface }]
        : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
