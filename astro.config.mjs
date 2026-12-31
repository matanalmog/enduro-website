// @ts-check
import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import responsiveImages from './scripts/responsive-images.mjs';
import articleWhatsapp from './scripts/article-whatsapp.mjs';

// https://astro.build/config
// lastmod אמיתי למאמרים בלבד (updatedDate, ואם אין אז publishDate). לשאר העמודים אין תאריך אמין, אז לא ממציאים.
function articleDates() {
  const dates = new Map();
  for (const [folder, base] of [['blog', 'blog'], ['tel-aviv-marathon', 'tel-aviv-marathon']]) {
    const dir = new URL(`./src/content/${folder}/`, import.meta.url);
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const head = fs.readFileSync(new URL(file, dir), 'utf8').split(/^---\s*$/m)[1] ?? '';
      const date = (head.match(/^updatedDate:\s*["']?(\d{4}-\d{2}-\d{2})/m) ?? head.match(/^publishDate:\s*["']?(\d{4}-\d{2}-\d{2})/m))?.[1];
      if (date) dates.set(`/${base}/${file.replace(/\.md$/, '')}/`, date);
    }
  }
  return dates;
}
const dates = articleDates();
// עמודי noindex לא נכנסים למפת האתר
const HIDDEN = ['/start-here/', '/training-app/', '/links/', '/agreement/', '/free-plan/thank-you/'];

export default defineConfig({
  site: 'https://www.sport4you.co.il',
  integrations: [sitemap({
      filter: (page) => !HIDDEN.some((path) => page.endsWith(path)),
      serialize: (item) => {
        const date = dates.get(new URL(item.url).pathname);
        return date ? { ...item, lastmod: new Date(date).toISOString() } : item;
      },
    }), responsiveImages(), articleWhatsapp()],
});
