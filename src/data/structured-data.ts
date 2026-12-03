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
    "dateModified": data.publishDate.toISOString(),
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
  url?: string;
  /** שם המקום. אם אין, האזור או "ישראל" */
  place?: string;
  region?: string;
  description?: string;
  image?: string;
}

export function sportsEventSchema(e: EventInput) {
  const placeName = e.place || e.region || "ישראל";
  return {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    "name": e.name,
    "sport": "Running",
    "startDate": e.startDate,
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
    ...(e.description ? { "description": e.description } : {}),
    ...(e.image ? { "image": [abs(e.image)] } : {}),
  };
}
