// קריאות לפעולה במאמרים לפי נושא (ביקורת קידום והמרות, 3.12.2026).
// לכל מאמר: תיבה באמצע (אחרי הפרק השני) ותיבה בסוף עם טופס ווואטסאפ עם הודעה מוכנה.
// מאמר שלא מופיע כאן מקבל את הנושא "general". מאמרי סדרת מרתון תל אביב מקבלים "marathon".
// כדי לשנות נושא של מאמר: להוסיף או לשנות שורה ב-topicBySlug. טקסט המאמרים עצמם לא נוגעים בו.

export const WHATSAPP_NUMBER = "972526982993";

export type CtaTopic = "marathon" | "half" | "injury" | "general" | "races" | "seniors" | "kids";

export interface CtaContent {
  /** משפט לתיבה באמצע המאמר */
  midText: string;
  midLabel: string;
  midHref: string;
  /** כותרת התיבה בסוף המאמר */
  endHeading: string;
  /** כפתור ראשי בסוף. null = הטופס בעמוד הבית עם המאמר כמקור */
  endPrimary: { label: string; href: string } | null;
}

export const ctaByTopic: Record<CtaTopic, CtaContent> = {
  marathon: {
    midText: "מתכוננים למרתון? תוכנית אימונים שנבנית סביב השבוע שלכם, עם מעקב אישי עד יום המרוץ.",
    midLabel: "לתוכנית המרתון",
    midHref: "/training-plans/marathon/",
    endHeading: "רוצים תוכנית אישית למרתון?",
    endPrimary: null,
  },
  half: {
    midText: "רוצים להגיע מוכנים לחצי מרתון? תוכנית אישית עם מעקב שבועי והתאמות לאורך הדרך.",
    midLabel: "לתוכנית חצי מרתון",
    midHref: "/training-plans/half-marathon/",
    endHeading: "רוצים תוכנית אישית לחצי מרתון?",
    endPrimary: null,
  },
  injury: {
    midText: "כאב שחוזר כל כמה שבועות? בליווי אישי בונים עומס הדרגתי שמחזיר אתכם לריצה בביטחון.",
    midLabel: "בדקו התאמה לליווי אישי",
    midHref: "/#lead-form",
    endHeading: "רוצים לחזור לריצה עם תוכנית שמתאימה לגוף שלכם?",
    endPrimary: null,
  },
  general: {
    midText: "רוצים תוכנית שמתאימה לקצב, ליעד ולשבוע שלכם? כל התוכניות בליווי אישי אונליין.",
    midLabel: "לתוכניות האימון",
    midHref: "/training-plans/",
    endHeading: "רוצים תוכנית אישית לריצה שלכם?",
    endPrimary: null,
  },
  races: {
    midText: "כבר בחרתם מרוץ? בלוח המרוצים יש תאריכים, מרחקים וקודי הנחה לכל התחרויות בארץ ובעולם.",
    midLabel: "ללוח המרוצים",
    midHref: "/races/",
    endHeading: "רוצים תוכנית הכנה אישית למרוץ שבחרתם?",
    endPrimary: null,
  },
  seniors: {
    midText: "מחפשים אימון מותאם לגיל השלישי? אימון אישי לחיזוק, יציבות ומניעת נפילות, בבית או בפארק.",
    midLabel: "לאימון אישי בגיל השלישי",
    midHref: "/personal-coaching/seniors/",
    endHeading: "רוצים אימון אישי שמותאם לגיל ולמצב שלכם?",
    endPrimary: { label: "לאימון אישי בגיל השלישי", href: "/personal-coaching/seniors/" },
  },
  kids: {
    midText: "מחפשים אימון כושר לילדים ולנוער? אימונים אישיים וקבוצתיים לפי גיל ותחום.",
    midLabel: "לאימון ילדים ונוער",
    midHref: "/kids-coaching/",
    endHeading: "רוצים תוכנית אימון לילד או לנער?",
    endPrimary: { label: "לאימון ילדים ונוער", href: "/kids-coaching/" },
  },
};

const topicBySlug: Record<string, CtaTopic> = {
  // בלוג
  "half-marathon-how-long-to-prepare": "half",
  "achilles-tendinopathy-runners": "injury",
  "itb-syndrome-runners": "injury",
  "patellofemoral-pain-runners": "injury",
  "plantar-fasciitis-runners": "injury",
  "shin-splints-runners": "injury",
  "race-calendar-planning": "races",
  "seniors-fitness": "seniors",
  "kids-strength-training": "kids",
  // סדרת מרתון תל אביב: בחירת מקצה מתאימה לכל המרחקים
  "choosing-your-distance": "general",
};

export function ctaTopicFor(collection: "blog" | "tlv", slug: string): CtaTopic {
  return topicBySlug[slug] ?? (collection === "tlv" ? "marathon" : "general");
}

export function whatsappLink(text: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function articleWhatsappText(title: string): string {
  return `היי תומר, קראתי באתר את המאמר "${title}" ורציתי לשאול: `;
}
