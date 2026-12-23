// אינטגרציית Astro: אחרי ה-build עוברת על כל עמוד ב-dist, ולכל <img src="/images/..."> מוסיפה
// width/height (מונע קפיצות פריסה) ו-srcset של גרסאות webp קטנות (/_img/...).
// הקבצים המקוריים ב-public/images לא משתנים, וה-src המקורי נשאר גיבוי ולתמונות שיתוף.
// כותבים <img> רגיל בכל עמוד או מאמר, והשאר אוטומטי. אפשר לכוון עם sizes="..." על התמונה.
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const WIDTHS = [400, 800];
const MAX_WIDTH = 1280;
const QUALITY = 74;
const DEFAULT_SIZES = "(max-width: 760px) 100vw, 760px";
const CACHE = path.resolve("node_modules/.cache/enduro-img");

sharp.concurrency(1); // המקביליות מגיעה מ-pool

const getAttr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

async function pool(items, limit, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

async function listHtml(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile() && e.name.endsWith(".html")).map((e) => path.join(e.parentPath, e.name));
}

export default function responsiveImages() {
  return {
    name: "enduro-responsive-images",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        const outDir = path.join(dist, "_img");
        await fs.mkdir(outDir, { recursive: true });
        await fs.mkdir(CACHE, { recursive: true });

        const pages = await Promise.all((await listHtml(dist)).map(async (file) => ({ file, html: await fs.readFile(file, "utf8") })));
        const imgRe = /<img\s[^>]*?\ssrc="(\/images\/[^"]+\.(?:jpe?g|png|webp))"[^>]*>|<img\ssrc="(\/images\/[^"]+\.(?:jpe?g|png|webp))"[^>]*>/gi;
        const sources = new Set(pages.flatMap((p) => [...p.html.matchAll(imgRe)].map((m) => m[1] ?? m[2])));

        const info = new Map();
        let made = 0;
        await pool(sources, Math.max(2, os.availableParallelism() - 1), async (src) => {
          let buf;
          try {
            buf = await fs.readFile(path.join(dist, decodeURIComponent(src)));
          } catch {
            logger.warn(`missing image: ${src}`);
            return;
          }
          const meta = await sharp(buf).metadata();
          const swap = (meta.orientation ?? 1) >= 5;
          const width = swap ? meta.height : meta.width;
          const height = swap ? meta.width : meta.height;
          const hash = createHash("sha1").update(buf).update(`q${QUALITY}`).digest("hex").slice(0, 10);
          const base = path.basename(src).replace(/\.[^.]+$/, "").replace(/[^\w-]/g, "_");
          const widths = [...new Set([...WIDTHS.filter((w) => w < width), Math.min(width, MAX_WIDTH)])];
          const variants = [];
          for (const w of widths) {
            const name = `${base}-${hash}-${w}.webp`;
            const cached = path.join(CACHE, name);
            let out = await fs.readFile(cached).catch(() => null);
            if (!out) {
              out = await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: QUALITY, effort: 3 }).toBuffer();
              await fs.writeFile(cached, out);
              made++;
            }
            // גרסה שיצאה כבדה מהמקור לא עוזרת לאף אחד
            if (out.length >= buf.length) continue;
            await fs.writeFile(path.join(outDir, name), out);
            variants.push(`/_img/${name} ${w}w`);
          }
          info.set(src, { width, height, srcset: variants.join(", ") });
        });

        await Promise.all(pages.map(async ({ file, html }) => {
          let next = html.replace(imgRe, (tag, a, b) => {
            const i = info.get(a ?? b);
            if (!i) return tag;
            const authoredWidth = Number(getAttr(tag, "width"));
            let add = "";
            if (!authoredWidth || !getAttr(tag, "height")) {
              tag = tag.replace(/\s(?:width|height)="[^"]*"/g, "");
              add += ` width="${i.width}" height="${i.height}"`;
            }
            if (i.srcset && !getAttr(tag, "srcset")) {
              add += ` srcset="${i.srcset}"`;
              if (!getAttr(tag, "sizes")) add += ` sizes="${authoredWidth && authoredWidth <= 200 ? `${authoredWidth}px` : DEFAULT_SIZES}"`;
            }
            if (!getAttr(tag, "decoding")) add += ' decoding="async"';
            return tag.replace(/\s*\/?>$/, `${add}>`);
          });
          // נגישות: טבלה נגללת חייבת להיות נגישה למקלדת, ותיבות סימון של רשימות במאמר הן קישוט בלבד
          next = next
            .replace(/<div class="((?:\w+-)?table-wrap)"/g, '<div class="$1" tabindex="0" role="region" aria-label="טבלה, אפשר לגלול לצדדים"')
            .replace(/<input type="checkbox" disabled(?:="")?>/g, '<input type="checkbox" disabled aria-hidden="true">');
          if (next !== html) await fs.writeFile(file, next);
        }));
        logger.info(`${info.size} images, ${made} new variants (the rest from cache)`);
      },
    },
  };
}
