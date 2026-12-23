// נתונים מובנים (JSON-LD) משותפים: מאמרים ומרוצים (ביקורת קידום והמרות, 3.12.2026, סעיף 9).
// עד עכשיו לסכימת המאמר חסרו תמונה, מפרסם ותאריך עדכון, ולוח המרוצים לא סימן אף מרוץ כאירוע.

export const SITE_URL = "https://www.sport4you.co.il";
const DEFAULT_IMAGE = "/images/action/tomer-elite-race-pack.jpg";

const abs = (path: string) => new URL(path, SITE_URL).toString();

export const publisher = {
  "@type": "Organization",
  "name": "ENDURO",
  "url": `${SITE_URL}/`,
  "logo": { "@type": "ImageObject", "url": abs("/apple-touch-icon.png") },
};

export const author = {
  "@type": "Person",
  "name": "תומר אלמוג",
  "url": `${SITE_URL}/about-me/`,
};

interface ArticleInput {
  title: string;
  description: string;
  publishDate: Date;
  updatedDate?: Date;
  ogImage?: string;
  keywords?: string[];
}

export function articleSchema(data: ArticleInput, path: string) {
  const url = abs(path);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": data.title,
    "description": data.description,
    "image": [abs(data.ogImage ?? DEFAULT_IMAGE)],
    "datePublished": data.publishDate.toISOString(),
    "dateModified": (data.updatedDate ?? data.publishDate).toISOString(),
    "author": author,
    "publisher": publisher,
    "mainEntityOfPage": { "@type": "WebPage", "@id": url },
    "inLanguage": "he-IL",
    ...(data.keywords?.length ? { "keywords": data.keywords.join(", ") } : {}),
  };
}

interface EventInput {
  name: string;
  /** YYYY-MM-DD או תאריך ושעה מלאים */
  startDate: string;
  /** אם אין, אותו יום כמו הזינוק (מרוץ של יום אחד) */
  endDate?: string;
  url?: string;
  /** שם המקום. אם אין, האזור או "ישראל" */
  place?: string;
  region?: string;
  description?: string;
  /** המרחקים, למשל 2, 5, 10 ק"מ. משמש לתיאור כשאין תיאור מפורש */
  distances?: string;
  /** שם המארגן. אם אין, שם האתר של המרוץ */
  organizer?: string;
  image?: string;
}

// התרעת מנוע החיפוש 10.12.2026: חסרו תאריך סיום, מארגן ותיאור. מחיר ומשתתפים לא קיימים בנתונים,
// ולכן לא ממציאים אותם (אלה המלצות בלבד, לא מונעות הצגה).
function hostName(url?: string) {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

function hebrewDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${Number(d)}.${Number(m)}.${y}`;
}

export function sportsEventSchema(e: EventInput) {
  const placeName = e.place || e.region || "ישראל";
  const endDate = e.endDate ?? e.startDate.slice(0, 10);
  const description =
    e.description ??
    [`${e.name}: מרוץ ריצה ב${placeName === "ישראל" ? "ישראל" : `אזור ${placeName}`} ב־${hebrewDate(e.startDate)}.`, e.distances ? `מרחקים: ${e.distances}.` : ""]
      .filter(Boolean)
      .join(" ");
  const organizerName = e.organizer || hostName(e.url);
  return {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    "name": e.name,
    "sport": "Running",
    "startDate": e.startDate,
    "endDate": endDate,
    "description": description,
    ...(organizerName
      ? { "organizer": { "@type": "Organization", "name": organizerName, ...(e.url ? { "url": e.url } : {}) } }
      : {}),
    "eventStatus": "https://schema.org/EventScheduled",
    "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
    "location": {
      "@type": "Place",
      "name": placeName,
      "address": {
        "@type": "PostalAddress",
        ...(e.region ? { "addressRegion": e.region } : {}),
        "addressCountry": "IL",
      },
    },
    ...(e.url ? { "url": e.url } : {}),
    ...(e.image ? { "image": [abs(e.image)] } : {}),
  };
}
