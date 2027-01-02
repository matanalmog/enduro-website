// ספריית המסלולים: סינון, סדר ומפה של כל המסלולים. הכרטיסים כבר כתובים בדף, וכאן רק מסתירים ומסדרים אותם.
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { $, el } from "./dom.ts";
import type { TrailMap } from "./map.ts";
import { norm } from "./search.ts";

const root = document.getElementById("tl");
if (root) init(root);

function init(root: HTMLElement) {
  const PAGE = 12;
  const form = $<HTMLFormElement>("tl-form");
  const list = $("tl-list");
  const cards = [...list.children] as HTMLElement[];
  // בלי י ו-ו, כדי שכינרת וכנרת ימצאו אותו דבר
  const key = (t: string) => norm(t).replace(/[יו]/g, "");
  const text = new Map(cards.map((c) => [c, key(`${c.querySelector("h3")!.textContent} ${c.dataset.region} ${c.dataset.q}`)]));
  // לכרטיס של אתר אחר אין מזהה: אין לו דף וקו אצלנו
  const bySlug = new Map(cards.filter((c) => c.dataset.slug).map((c) => [c.dataset.slug!, c]));
  const NAMES = ["region", "km", "sort", "q", "climb", "shape", "level", "source", "army", "paved", "water", "spring"];
  const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement;
  const get = (n: string) => {
    const f = field(n);
    return f instanceof HTMLInputElement && f.type === "checkbox" ? (f.checked ? f.value : "") : f.value.trim();
  };
  let limit = PAGE;
  let hits: HTMLElement[] = cards;
  let map: TrailMap | null = null;
  let lines: Record<string, number[]> = {};
  let picked = "";

  function apply() {
    const v = Object.fromEntries(NAMES.map((n) => [n, get(n)]));
    const q = key(v.q);
    hits = cards.filter((c) => {
      const d = c.dataset;
      return (
        (!v.region || d.region!.split("|").includes(v.region)) && (!v.km || d.band === v.km) && (!v.climb || d.climb === v.climb) && (!v.shape || d.shape === v.shape) &&
        (!v.level || d.level === v.level) && (!v.source || (v.source === "own" ? d.source !== "link" : v.source === "israel" ? !!d.stage : d.source === v.source)) && (!v.army || d.army === v.army) && (!v.paved || d.paved === v.paved) && (!v.water || d.water === "1") && (!v.spring || d.spring === "1") && (!q || text.get(c)!.includes(q))
      );
    });
    // שביל ישראל: לפי הסדר מצפון לדרום, אלא אם בחרו סדר אחר
    const by = v.source === "israel" && v.sort === "km" ? "stage" : v.sort.replace("-", "") || "km";
    const dir = v.sort.endsWith("-") ? -1 : 1;
    // נתון שהאתר האחר לא נתן: תמיד בסוף
    hits.sort((a, b) => Number(!a.dataset[by]) - Number(!b.dataset[by]) || dir * (Number(a.dataset[by]) - Number(b.dataset[by])));
    const show = new Set(hits);
    // מזיזים כרטיסים רק אם הסדר השתנה: בפתיחת הדף הם כבר מסודרים
    const order = [...hits, ...cards.filter((c) => !show.has(c))];
    if (order.some((c, i) => list.children[i] !== c)) list.append(...order);
    const on = new Set(hits.slice(0, limit));
    for (const c of cards) if (c.hidden === on.has(c)) c.hidden = !on.has(c);
    // כרטיס של אתר אחר נספר בנפרד, כדי שהמספר יתאים למספר המסלולים שבראש הדף
    const own = hits.filter((c) => c.dataset.slug).length;
    const out = hits.length - own;
    const links = out === 1 ? "קישור אחד לאתר אחר" : `${out} קישורים לאתרים אחרים`;
    $("tl-count").textContent = !own && out ? links : `${own === 1 ? "מסלול אחד" : `${own} מסלולים`}${out ? ` ו${out === 1 ? "" : "-"}${links}` : ""}`;
    $("tl-none").hidden = hits.length > 0;
    const rest = hits.length - limit;
    $("tl-next").hidden = rest <= 0;
    $("tl-next").textContent = `עוד ${Math.min(PAGE, rest)} מסלולים (נשארו ${rest})`;
    const extra = ["q", "climb", "shape", "level", "source", "army", "paved", "water", "spring"].filter((n) => v[n]).length;
    $("tl-more-n").textContent = extra ? `(${extra})` : "";
    $("tl-reset").hidden = !NAMES.some((n) => n !== "sort" && v[n]);
    // הבחירה נשמרת בכתובת, כדי שאפשר יהיה לחזור אליה או לשלוח אותה
    const url = new URLSearchParams(NAMES.filter((n) => v[n] && !(n === "sort" && v[n] === "km")).map((n) => [n, v[n]]));
    history.replaceState(null, "", `${location.pathname}${url.size ? `?${url}` : ""}`);
    if (picked && !show.has(bySlug.get(picked)!)) pick("");
    paint(true);
  }
  const changed = () => {
    limit = PAGE;
    apply();
  };

  // ---------- מפה ----------
  function paint(fit = false) {
    if (!map) return;
    const feature = (c: HTMLElement) => {
      const l = lines[c.dataset.slug!] ?? [];
      const coordinates: [number, number][] = [];
      for (let i = 0; i < l.length; i += 2) coordinates.push([l[i], l[i + 1]]);
      return { type: "Feature" as const, properties: { slug: c.dataset.slug!, source: c.dataset.army === "1" ? "army" : c.dataset.source!, on: c.dataset.slug === picked ? 1 : 0 }, geometry: { type: "LineString" as const, coordinates } };
    };
    const features = hits.filter((c) => c.dataset.slug).map(feature);
    (map.map.getSource("tl") as GeoJSONSource).setData({ type: "FeatureCollection", features });
    (map.map.getSource("tl-start") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: features.filter((f) => f.geometry.coordinates.length).map((f) => ({ ...f, geometry: { type: "Point", coordinates: f.geometry.coordinates[0] } })),
    });
    if (!fit || !features.length) return;
    const box = [180, 90, -180, -90];
    for (const f of features)
      for (const [x, y] of f.geometry.coordinates) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    if (box[0] < box[2]) map.map.fitBounds(box as [number, number, number, number], { padding: 24, animate: false, maxZoom: 13 });
  }
  function pick(slug: string) {
    picked = slug;
    const box = $("tl-picked");
    const card = bySlug.get(slug);
    box.hidden = !card;
    if (card) {
      const copy = card.cloneNode(true) as HTMLElement;
      const inner = el("div");
      inner.className = "tl-card";
      inner.append(...copy.childNodes);
      box.replaceChildren(inner);
    }
    paint();
  }
  const note = (msg: string) => {
    $("tr-map-msg").textContent = msg;
    $("tr-map-msg").hidden = !msg;
  };
  let opening = false;
  async function open() {
    if (opening) return;
    opening = true;
    try {
      const json = (u: string) => fetch(u).then((r) => (r.ok ? (r.json() as Promise<typeof lines>) : Promise.reject(new Error(String(r.status)))));
      const [data, warned, { createMap, COLOUR }] = await Promise.all([
        json(`${root.dataset.base}routes.json`),
        root.dataset.warned ? json(root.dataset.warned) : {},
        import("./map.ts"),
      ]);
      lines = { ...data, ...warned };
      $("tr-map-empty").hidden = true;
      $("tr-map").hidden = false;
      const m = await createMap($("tr-map"), JSON.parse(root.dataset.bounds!), () => {}, () => note("רקע המפה לא נטען כרגע. הרשימה והמסלולים עובדים גם בלעדיו."));
      await m.ready;
      const empty = { type: "FeatureCollection" as const, features: [] };
      m.map.addSource("tl", { type: "geojson", data: empty });
      m.map.addSource("tl-start", { type: "geojson", data: empty });
      const colour = ["match", ["get", "source"], "computed", COLOUR.off, "bike", COLOUR.bike, "site", COLOUR.site, "army", COLOUR.fire, COLOUR.marked] as unknown as string;
      const wide = (a: number, b: number) => ["interpolate", ["linear"], ["zoom"], 7, ["case", ["==", ["get", "on"], 1], a + 3, a], 12, ["case", ["==", ["get", "on"], 1], b + 4, b]] as unknown as number;
      const layout = { "line-cap": "round", "line-join": "round" } as const;
      m.map.addLayer({ id: "tl-case", type: "line", source: "tl", layout, paint: { "line-color": "#ffffff", "line-width": wide(4, 8) } });
      m.map.addLayer({ id: "tl-line", type: "line", source: "tl", layout, filter: ["!=", ["get", "source"], "computed"], paint: { "line-color": colour, "line-width": wide(2, 4) } });
      m.map.addLayer({ id: "tl-dash", type: "line", source: "tl", filter: ["==", ["get", "source"], "computed"], paint: { "line-color": colour, "line-width": wide(2, 4), "line-dasharray": [2, 0.8] } });
      m.map.addLayer({ id: "tl-dot", type: "circle", source: "tl-start", paint: { "circle-color": colour, "circle-radius": ["case", ["==", ["get", "on"], 1], 8, 5], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
      // אצבע לא פוגעת בדיוק בקו: מחפשים בריבוע סביב הנגיעה
      const at = (e: MapMouseEvent, pad: number) =>
        m.map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ["tl-dot", "tl-line", "tl-dash"] })[0]?.properties.slug as string | undefined;
      m.map.on("click", (e) => pick(at(e, 14) ?? ""));
      m.map.on("mousemove", (e) => (m.map.getCanvas().style.cursor = at(e, 5) ? "pointer" : ""));
      map = m;
      $("tl-key").hidden = false;
      note("");
      paint(true);
    } catch {
      opening = false;
      $("tr-map").hidden = true;
      $("tr-map-empty").hidden = false;
      note("המפה לא נטענה. בדקו את החיבור או נסו דפדפן אחר. הרשימה עובדת גם בלעדיה.");
    }
  }
  $("tr-open").addEventListener("click", open);
  // במחשב המפה ליד הרשימה ונטענת כשרואים אותה. בטלפון היא מעל הרשימה, ונפתחת בלחיצה כדי לא לבזבז חבילת גלישה.
  if (matchMedia("(min-width: 861px)").matches && "IntersectionObserver" in window)
    new IntersectionObserver((e, o) => {
      if (!e.some((x) => x.isIntersecting)) return;
      o.disconnect();
      void open();
    }).observe($("tr-map-empty"));

  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", changed);
  $("tl-reset").addEventListener("click", () => {
    form.reset();
    changed();
    field("region").focus();
  });
  $("tl-next").addEventListener("click", () => {
    const first = hits[limit];
    limit += PAGE;
    apply();
    first?.querySelector("a")?.focus({ preventScroll: true });
  });
  // מעבר עם העכבר על כרטיס מדגיש את המסלול במפה
  list.addEventListener("pointerover", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>(".tl-card");
    if (e.pointerType === "mouse" && map && c?.dataset.slug && c.dataset.slug !== picked) {
      picked = c.dataset.slug!;
      $("tl-picked").hidden = true;
      paint();
    }
  });

  const asked = new URLSearchParams(location.search);
  for (const [n, v] of asked) {
    if (!NAMES.includes(n)) continue;
    const f = field(n);
    if (f instanceof HTMLInputElement && f.type === "checkbox") f.checked = v === "1";
    else if (f instanceof HTMLInputElement || [...f.options].some((o) => o.value === v)) f.value = v;
  }
  if (["q", "climb", "shape", "level", "source", "water", "spring"].some(get)) $<HTMLDetailsElement>("tl-more").open = true;
  apply();
  // הגיעו מ"הצגה על המפה": פותחים אותה גם בטלפון, כי ביקשו אותה בלחיצה
  if (asked.get("map") === "1") {
    root.scrollIntoView({ behavior: "instant" });
    void open();
  }
}
