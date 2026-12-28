// כלל אחד לכל האתר: מאמר מוצג רק אם הוא לא טיוטה ותאריך הפרסום שלו הגיע בזמן הבנייה.
// תצוגה מקדימה מקומית של מאמרים עתידיים (לא עובד ב-Netlify, כדי שלא יעלה מאמר לפני הזמן):
//   PREVIEW_UNTIL=2027-04-30 npm run build        עד תאריך
//   PREVIEW_DRAFTS=1 PREVIEW_UNTIL=... npm run build   כולל טיוטות
const env = process.env.NETLIFY || process.env.CI ? {} : process.env;
const now = env.PREVIEW_UNTIL ? new Date(env.PREVIEW_UNTIL) : new Date();

export const isPublished = ({ data }: { data: { draft: boolean; publishDate: Date } }) =>
  (!data.draft || env.PREVIEW_DRAFTS === "1") && data.publishDate <= now;
