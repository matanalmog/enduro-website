// קישורי וואטסאפ ריקים בתוך מאמרים (28.12.2026): אחרי הבנייה הם מקבלים את אותה הודעה
// שיש לכפתור בסוף המאמר, עם שם המאמר והנושא. כך קובצי המאמרים עצמם לא משתנים.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BARE = 'href="https://wa.me/972526982993"';

/** @param {string} html */
export function fillArticleWhatsapp(html) {
  if (!html.includes(BARE)) return html;
  const button = (html.match(/<a\s[^>]*data-cta-location="article-end"[^>]*>/) ?? [''])[0];
  const href = button.match(/href="https:\/\/wa\.me\/[^"]*\?text=[^"]+"/)?.[0];
  return href ? html.replaceAll(BARE, () => href) : html;
}

export default function articleWhatsapp() {
  return {
    name: 'article-whatsapp',
    hooks: {
      /** @param {{ dir: URL, logger: { info: (text: string) => void } }} options */
      'astro:build:done': ({ dir, logger }) => {
        let changed = 0;
        for (const folder of ['blog', 'tel-aviv-marathon']) {
          const root = path.join(fileURLToPath(dir), folder);
          for (const slug of fs.readdirSync(root)) {
            const file = path.join(root, slug, 'index.html');
            if (!fs.existsSync(file)) continue;
            const html = fs.readFileSync(file, 'utf8');
            const next = fillArticleWhatsapp(html);
            if (next !== html) { fs.writeFileSync(file, next); changed++; }
          }
        }
        logger.info(`הודעת וואטסאפ נוספה לקישורים ב-${changed} מאמרים`);
      },
    },
  };
}
