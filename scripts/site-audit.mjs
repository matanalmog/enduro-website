// ביקורת אתר על תיקיית dist אחרי build: node scripts/site-audit.mjs [dist]
// בודק: קישורים/עוגנים/תמונות שבורים, H1/H2, title/description, canonical, JSON-LD, sitemap, הפניות, alt, גודל תמונות.
// קוד יציאה 1 אם יש שגיאות (ERR). אזהרות (WARN) לא מכשילות.
import fs from "node:fs";
import path from "node:path";

const dist = process.argv[2] ?? "dist";
const SITE = "https://www.sport4you.co.il";
const errors = [];
const warns = [];
const err = (p, m) => errors.push(`${p}  ${m}`);
const warn = (p, m) => warns.push(`${p}  ${m}`);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(dir, e.name);
    return e.isDirectory() ? walk(f) : [f];
  });
}
const files = new Set(walk(dist).map((f) => "/" + path.relative(dist, f).replaceAll("\\", "/")));
const pages = [...files].filter((f) => f.endsWith(".html"));
const urlOf = (f) => f.replace(/index\.html$/, "");
const decode = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}(?:=(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=[\\s/>])`, "i"));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : null;
};

const html = new Map(pages.map((p) => [urlOf(p), fs.readFileSync(path.join(dist, p), "utf8")]));
const ids = new Map([...html].map(([u, h]) => [u, new Set([...h.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1])))]));

// כתובת יחסית לאתר -> קיים?
function resolve(pathname) {
  const p = decodeURIComponent(pathname);
  if (html.has(p)) return p;
  if (files.has(p)) return p;
  if (html.has(p + "/")) return p + "/"; // עובד ב-Netlify דרך הפניה, אבל עולה קפיצה מיותרת
  return null;
}

const redirects = fs.existsSync(path.join(dist, "_redirects"))
  ? fs.readFileSync(path.join(dist, "_redirects"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/))
  : [];
const seenFrom = new Map();
for (const [from, to] of redirects) {
  if (seenFrom.has(from)) (seenFrom.get(from) === to ? warn : err)("_redirects", `כלל כפול: ${from}`);
  seenFrom.set(from, to);
  if (/^https?:/.test(to) || to.includes(":")) continue;
  const [p, hash] = to.split("#");
  const target = resolve(p);
  if (!target) err("_redirects", `יעד לא קיים: ${from} -> ${to}`);
  else if (hash && !ids.get(target)?.has(hash)) err("_redirects", `עוגן לא קיים: ${to}`);
}

const titles = new Map();
const descs = new Map();
const imgUse = new Map();
const indexable = new Set();

for (const [url, h] of html) {
  const head = h.slice(0, h.indexOf("</head>"));
  const body = h.slice(h.indexOf("<body")).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "");
  const noindex = /<meta name="robots" content="[^"]*noindex/.test(head);
  if (!noindex) indexable.add(url);

  const title = decode(head.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
  const desc = decode(head.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "");
  if (!title) err(url, "אין title");
  if (!desc) err(url, "אין description");
  if (!noindex) {
    if (title.length > 65) warn(url, `title ארוך (${title.length}): ${title}`);
    if (desc.length > 160) warn(url, `description ארוך (${desc.length})`);
    if (desc.length < 70) warn(url, `description קצר (${desc.length})`);
    if (titles.has(title)) err(url, `title כפול עם ${titles.get(title)}`);
    if (descs.has(desc)) err(url, `description כפול עם ${descs.get(desc)}`);
    titles.set(title, url);
    descs.set(desc, url);
  }
  if (/\[(?:תומר|דוגמה)[^\]]*\]/.test(body)) err(url, "נשאר סימון פנימי [תומר: ...] בטקסט");
  if (/article/.test(head.match(/og:type" content="([^"]*)"/)?.[1] ?? "")) {
    if (!/class="post-image"/.test(body)) err(url, "מאמר בלי תמונה ראשית");
    if (!/"@type":"Article"/.test(h)) err(url, "מאמר בלי סכימת Article");
  }
  const canon = head.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  if (!canon) err(url, "אין canonical");
  else if (decodeURI(canon) !== SITE + url && url !== "/404.html") err(url, `canonical לא תואם: ${canon}`);

  const og = head.match(/<meta property="og:image" content="([^"]*)"/)?.[1];
  if (og && !resolve(new URL(og).pathname)) err(url, `og:image שבורה: ${og}`);

  const heads = [...body.matchAll(/<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/g)].map((m) => [+m[1], m[3].replace(/<[^>]+>/g, "").trim(), /\sid=/.test(m[2])]);
  const h1 = heads.filter(([l]) => l === 1);
  if (h1.length !== 1) err(url, `${h1.length} כותרות H1`);
  let prev = 0;
  for (const [l, t, id] of heads) {
    // כותרת ריקה עם id מתמלאת בסקריפט (המחולל), לכן רק אזהרה
    if (!t) (id ? warn : err)(url, `כותרת H${l} ריקה`);
    if (prev && l > prev + 1) warn(url, `דילוג H${prev}->H${l}: ${t.slice(0, 40)}`);
    prev = l;
  }
  if (!heads.some(([l]) => l === 2) && !noindex) warn(url, "אין H2");

  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (!j["@type"] && !j["@graph"]) err(url, "JSON-LD בלי @type");
      for (const s of JSON.stringify(j).matchAll(/https:\/\/www\.sport4you\.co\.il(\/[^"#?]*)/g))
        if (!resolve(s[1])) err(url, `JSON-LD מפנה ליעד לא קיים: ${s[1]}`);
    } catch (e) {
      err(url, `JSON-LD לא תקין: ${e.message}`);
    }
  }

  const dup = [...body.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  for (const id of new Set(dup.filter((x, i) => dup.indexOf(x) !== i))) err(url, `id כפול: ${id}`);

  for (const [tag] of body.matchAll(/<a\s[^>]*>/g)) {
    const href = attr(tag, "href");
    if (href === null) continue;
    if (href === "" || href === "#") { err(url, `קישור ריק: ${tag.slice(0, 80)}`); continue; }
    if (/^http:\/\//.test(href)) warn(url, `קישור http: ${href}`);
    if (attr(tag, "target") === "_blank" && !/noopener/.test(attr(tag, "rel") ?? "")) warn(url, `_blank בלי noopener: ${href}`);
    let u;
    try { u = new URL(href, SITE + url); } catch { err(url, `קישור לא תקין: ${href}`); continue; }
    if (u.origin !== SITE) continue;
    const t = resolve(u.pathname);
    if (!t) { err(url, `קישור שבור: ${href}${seenFrom.has(decodeURIComponent(u.pathname)) ? " (עובר בהפניה)" : ""}`); continue; }
    if (html.has(t) && t !== decodeURIComponent(u.pathname)) warn(url, `קישור בלי / בסוף: ${href}`);
    const hash = decodeURIComponent(u.hash.slice(1));
    if (hash && html.has(t) && !ids.get(t).has(hash)) err(url, `עוגן שבור: ${href}`);
  }

  for (const [tag] of body.matchAll(/<(?:img|source|video)\s[^>]*>/g)) {
    const isImg = tag.startsWith("<img");
    if (isImg && attr(tag, "alt") === null) err(url, `תמונה בלי alt: ${attr(tag, "src")}`);
    if (isImg && (!attr(tag, "width") || !attr(tag, "height"))) warn(url, `תמונה בלי מידות: ${attr(tag, "src")}`);
    const srcs = [attr(tag, "src"), attr(tag, "poster"), ...(attr(tag, "srcset") ?? "").split(",").map((s) => s.trim().split(/\s+/)[0])].filter(Boolean);
    for (const s of srcs) {
      if (/^(https?:|data:)/.test(s)) continue;
      const t = resolve(new URL(s, SITE + url).pathname);
      if (!t) err(url, `קובץ מדיה שבור: ${s}`);
      else if (isImg) imgUse.set(t, (imgUse.get(t) ?? new Set()).add(url));
    }
  }
}

const sm = fs.readFileSync(path.join(dist, "sitemap-0.xml"), "utf8");
const smUrls = new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeURI(m[1]).replace(SITE, "")));
for (const u of smUrls) if (!indexable.has(u)) err("sitemap", `עמוד noindex או לא קיים: ${u}`);
for (const u of indexable) if (!smUrls.has(u) && u !== "/404.html") err("sitemap", `חסר: ${u}`);
if (!sm.includes("<lastmod>")) warn("sitemap", "אין lastmod");
if (!files.has("/404.html")) err("404", "אין עמוד 404 מותאם");
const robots = files.has("/robots.txt") ? fs.readFileSync(path.join(dist, "robots.txt"), "utf8") : "";
if (!robots.includes("Sitemap: " + SITE + "/sitemap-index.xml")) err("robots.txt", "אין שורת Sitemap תקינה");

const heavy = [...imgUse].map(([f, u]) => [fs.statSync(path.join(dist, f)).size, f, u.size]).filter(([s]) => s > 250_000).sort((a, b) => b[0] - a[0]);
for (const [s, f, n] of heavy) warn("תמונה כבדה", `${Math.round(s / 1024)}KB ${f} (${n} עמודים)`);

const group = (list) => {
  const m = new Map();
  for (const l of list) {
    const [p, ...r] = l.split("  ");
    const k = r.join("  ");
    m.set(k, [...(m.get(k) ?? []), p]);
  }
  return [...m].map(([k, v]) => `  ${k}  [${v.length > 3 ? `${v.length} עמודים, למשל ${v[0]}` : v.join(", ")}]`).join("\n");
};
console.log(`${pages.length} עמודים, ${redirects.length} הפניות, ${smUrls.size} ב-sitemap`);
console.log(`\nERR ${errors.length}\n${group(errors)}`);
console.log(`\nWARN ${warns.length}\n${group(warns)}`);
process.exitCode = errors.length ? 1 : 0;
