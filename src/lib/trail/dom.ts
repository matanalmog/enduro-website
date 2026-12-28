// חיבור לדף של מה שמשותף למחולל ולדפי המסלולים: הסמן שעל הפרופיל והורדת הקובץ לשעון.
import { toGpx } from "./gpx.ts";
import type { TrailMap } from "./map.ts";
import type { Route } from "./metrics.ts";
import { he, kmAt, telHref, type Part } from "./notes.ts";

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
export function part(p: Part): string | HTMLElement {
  if (typeof p === "string") return p;
  if ("strong" in p) return el("strong", p.strong);
  const a = el("a", "tel" in p ? p.tel : p.link);
  if ("tel" in p) {
    a.dir = "ltr";
    a.className = "tr-tel";
    a.href = telHref(p.tel);
  } else {
    a.href = p.href;
    a.target = "_blank";
    a.rel = "noopener";
  }
  return a;
}

type Line = Pick<Route, "line" | "length">;
export function bindScrub(route: () => Line | undefined, map: () => TrailMap | null) {
  const at = $<HTMLInputElement>("tr-at");
  at.addEventListener("input", () => {
    const r = route();
    if (!r) return;
    const d = (Number(at.value) / 1000) * r.length;
    const hit = r.line.findIndex((p) => p[3] >= d);
    const i = hit < 0 ? r.line.length - 1 : Math.max(1, hit);
    const [a, b] = [r.line[i - 1], r.line[i]];
    const t = b[3] > a[3] ? (d - a[3]) / (b[3] - a[3]) : 0;
    const mix = (k: 0 | 1 | 2) => a[k] + (b[k] - a[k]) * t;
    map()?.setCursor(mix(0), mix(1));
    const x = String((d / r.length) * 640);
    const l = document.getElementById("tr-svg-at");
    l?.setAttribute("x1", x);
    l?.setAttribute("x2", x);
    const text = `ק"מ ${kmAt(d)}, גובה ${he(mix(2))} מטר`;
    $("tr-at-out").textContent = text;
    at.setAttribute("aria-valuetext", text);
  });
}

/** באזור עם אזהרה אדומה מורידים רק אחרי סימון. מחזיר true אם אפשר להוריד. */
export function acked(): boolean {
  const ack = document.getElementById("tr-ack") as HTMLInputElement | null;
  if (!ack || $("tr-zone").hidden || ack.checked) return true;
  $("tr-ack-msg").hidden = false;
  ack.focus();
  return false;
}
export const bindAck = () => document.getElementById("tr-ack")?.addEventListener("change", () => ($("tr-ack-msg").hidden = true));

export function saveGpx(r: Pick<Route, "line">, name: string, desc: string, file: string) {
  const url = URL.createObjectURL(new Blob([toGpx(r, name, desc)], { type: "application/gpx+xml" }));
  const a = el("a");
  a.href = url;
  a.download = file;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
