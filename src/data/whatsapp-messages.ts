// ההודעה שמוכנה מראש כשלוחצים על וואטסאפ, לפי העמוד (תומר, 28.12.2026).
// לפני כן רוב הכפתורים נפתחו ריקים או עם "ורציתי לשאול", ואי אפשר היה לדעת במה מדובר.
// המענה בוואטסאפ מזהה את הנושא לפי המילים שאחרי "אשמח", לכן לא משנים כאן ניסוח
// בלי לעדכן גם את הטבלה של המענה.
import { ctaTopicFor, type CtaTopic } from "./article-cta";

const FROM_SITE = "הי תומר, הגעתי מהאתר ואשמח ";
const ONLINE_PLAN = "לשמוע על תוכנית ריצה אונליין.";
const ANY_TRAINING = "לשמוע על האימונים.";
const RACE_HELP = "לעזרה עם מרוץ או קוד הנחה.";

/** מה מבקשים בכל עמוד. עמוד שלא מופיע כאן מקבל את התחילית הקרובה ביותר, ואם אין, תוכנית ריצה אונליין */
const byPath: Record<string, string> = {
  "/": ANY_TRAINING,
  "/about-me/": ANY_TRAINING,
  "/gallery/": ANY_TRAINING,
  "/links/": ANY_TRAINING,

  "/training-plans/beginners/": "לשמוע על תוכנית ריצה אונליין למתחילים.",
  "/training-plans/half-marathon/": "לשמוע על תוכנית ריצה אונליין לחצי מרתון.",
  "/training-plans/marathon/": "לשמוע על תוכנית ריצה אונליין למרתון.",
  "/training-plans/ultra-marathon/": "לשמוע על תוכנית ריצה אונליין לאולטרה מרתון.",

  "/groups/": "לשמוע על קבוצת ריצה.",
  "/groups/ramat-hasharon/": "לשמוע על קבוצת ריצה ברמת השרון.",
  "/groups/beginners/": "לשמוע על קבוצת ריצה למתחילים.",
  "/groups/tel-aviv/": "לעדכון כשתיפתח קבוצת ריצה בתל אביב.",
  "/groups/business/": "לשמוע על קבוצת ריצה לחברה או לארגון.",
  "/groups/trail/": "לשמוע על ריצות שטח והרים.",

  "/personal-coaching/": "לשמוע על אימון אישי.",
  "/personal-coaching/ramat-hasharon/": "לשמוע על אימון אישי ברמת השרון.",
  "/personal-coaching/herzliya/": "לשמוע על אימון אישי בהרצליה.",
  "/personal-coaching/tel-aviv/": "לשמוע על אימון אישי בתל אביב.",
  "/personal-coaching/seniors/": "לשמוע על אימון לגיל השלישי.",

  "/kids-coaching/": "לשמוע על אימונים לילדים ולנוער.",
  "/kids-coaching/ramat-hasharon/": "לשמוע על אימון אישי לילדים ולנוער ברמת השרון.",
  "/kids-coaching/herzliya/": "לשמוע על אימון אישי לילדים ולנוער בהרצליה.",
  "/kids-coaching/tel-aviv/": "לשמוע על אימון אישי לילדים ולנוער בתל אביב.",
  "/kids-coaching/athletics-groups/": "לשמוע על קבוצת אתלטיקה לילדים.",
  "/kids-coaching/football-conditioning/": "לשמוע על פיתוח יכולות אתלטיות לכדורגלנים.",

  "/races/": RACE_HELP,
  "/discount-codes/": RACE_HELP,

  "/tel-aviv-marathon/": "לשמוע על תוכנית ריצה אונליין למרתון.",
  "/trail-running/": "לשמוע על אימונים לריצות שטח.",

  // עמודים של מי שכבר מתאמן: זו לא פנייה של מתעניין
  "/start-here/": "לעזרה עם ההתחלה באפליקציית האימונים.",
  "/training-app/": "לעזרה עם אפליקציית האימונים.",
  "/groups/palo-alto-runners/": "לעזרה. אני מקבוצת הריצה של פאלו אלטו.",
};

const byTopic: Record<CtaTopic, string> = {
  marathon: "לשמוע על תוכנית ריצה אונליין למרתון.",
  half: "לשמוע על תוכנית ריצה אונליין לחצי מרתון.",
  // כאב עובר לתומר ולא למענה אוטומטי
  injury: "להתייעץ על כאב בריצה.",
  general: ONLINE_PLAN,
  races: RACE_HELP,
  seniors: "לשמוע על אימון לגיל השלישי.",
  kids: "לשמוע על אימונים לילדים ולנוער.",
};

export function whatsappTextFor(pathname: string): string {
  let path = pathname.replace(/index\.html$/, "").replace(/\/*$/, "/");
  while (path !== "/") {
    if (byPath[path]) return FROM_SITE + byPath[path];
    path = path.replace(/[^/]+\/$/, "");
  }
  return FROM_SITE + (pathname.replace(/\/+$/, "") === "" ? byPath["/"] : ONLINE_PLAN);
}

export function articleWhatsappText(collection: "blog" | "tlv", slug: string, title: string): string {
  return `הי תומר, קראתי באתר את המאמר "${title}" ואשמח ${byTopic[ctaTopicFor(collection, slug)]}`;
}
