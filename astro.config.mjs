// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import responsiveImages from './scripts/responsive-images.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://www.sport4you.co.il',
  integrations: [sitemap({ filter: (page) => !page.includes('/start-here/') && !page.includes('/training-app/') && !page.includes('/links/') }), responsiveImages()],
});
