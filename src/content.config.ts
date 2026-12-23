// מבנה תוכן — תואם למבנה הקבצים שהוגדר בסעיף 3 באפיון (/content/training-plans, /content/groups, /content/blog...).
// שדות ה-SEO (title/description/focusKeyword) תואמים לעמודות ב-decisions/enduro-content-audit.csv
// כדי שנוכל להזין אותם ישירות מהנתונים שכבר נאספו מה-XML של וורדפרס.
import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const seoFields = {
  title: z.string(),
  description: z.string(),
  focusKeyword: z.string().optional(),
  // keywords: מילות מפתח משניות לכתבה (meta keywords + keywords ב-JSON-LD של Article). לבקשת תומר, 6/11/2026.
  keywords: z.array(z.string()).optional(),
  ogImage: z.string().optional(),
  draft: z.boolean().default(false),
};

// שדות משותפים לבלוג ולסדרת המרתון.
const articleFields = {
  publishDate: z.coerce.date(),
  // updatedDate: ממלאים רק כשהתוכן השתנה באמת. מוצג לקורא, ונכנס ל-dateModified ול-lastmod במפת האתר.
  updatedDate: z.coerce.date().optional(),
  // ogImageAlt: מה רואים בתמונה הראשית. בלעדיו ה-alt הוא כותרת הכתבה.
  ogImageAlt: z.string().optional(),
};

const pages = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/pages" }),
  schema: z.object({ ...seoFields }),
});

// תוכניות האימון (5 עמודים) מנוהלות כנתון מובנה ב-src/data/training-plans.ts ולא כקולקציה,
// כי חלקים מרכזיים בעמוד (שלבים, FAQ, קדם-דרישה) הם נתונים מובנים ולא פרוזה חופשית.

const groups = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/groups" }),
  schema: z.object({ ...seoFields }),
});

const kidsCoaching = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/kids-coaching" }),
  schema: z.object({ ...seoFields, city: z.string().optional() }),
});

const personalCoaching = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/personal-coaching" }),
  schema: z.object({ ...seoFields, city: z.string().optional() }),
});

const blog = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
  schema: z.object({ ...seoFields, ...articleFields }),
});

// סדרת הכתבות השבועית למרתון תל אביב — קולקציה נפרדת מהבלוג הכללי, לבקשת תומר (10/2026):
// "פרויקט" בפני עצמו שחי תחת /tel-aviv-marathon/<slug>/, עם מספור שבועות לניווט קודם/הבא
// בעמוד הכתבה. עמוד ה-hub עצמו (src/pages/tel-aviv-marathon/index.astro) הוא עדיין
// העובדות/הכלים המאומתים; הכתבות כאן הן הזוויות השבועיות, לא כפילות של ה-hub.
const telAvivMarathon = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/tel-aviv-marathon" }),
  schema: z.object({ ...seoFields, ...articleFields, weekNumber: z.number() }),
});

export const collections = {
  pages,
  groups,
  kidsCoaching,
  personalCoaching,
  blog,
  telAvivMarathon,
};
