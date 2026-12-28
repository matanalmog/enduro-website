// בונה את public/trail-data/<region>/starts.json: נקודות התחלה בטבע, מהמקומות שבחיפוש, שהמחולל באמת מוצא מהן מסלול טוב.
//   node scripts/trail-map/starts.ts      (אחרי build.py write ו-places.py)
// הדף מציע אותן למי שבחר עיר או קיבל מסלול שרובו עירוני. ליד עיר שאין סביבה מספיק מקומות עם שם
// מוסיפים נקודות שבהן שביל מסומן פוגש כביש. נקודה נכנסת רק אם מסלול מעגלי של 5 ושל 10 ק"מ ממנה הוא לפחות 80% שביל,
// ויש כביש או רחוב עד 300 מטר ממנה (כדי שאפשר יהיה להגיע).
import { readFileSync, writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { CROSS, decodeTile, KIND, placeTile } from "../../src/lib/trail/tiles.ts";
import { Graph, M_LAT, mLon } from "../../src/lib/trail/graph.ts";
import { tilesAround } from "../../src/lib/trail/load.ts";
import { index, run } from "./try.ts";

type Start = [name: string, lon: number, lat: number, trailPct: number, markedPct: number];
type Spot = [name: string, lon: number, lat: number];
/** מסלול מעגלי טוב של 5 ושל 10 ק"מ, או null. */
function check(name: string, lon: number, lat: number): Start | null {
  const share = [5, 10].map((km) => {
    const { res } = run(lon, lat, km, "loop", "medium");
    const r = "routes" in res && res.startDist < 200 ? res.routes[0] : null;
    return r && !r.crossings.some((c) => c.type === CROSS.ROAD) ? { trail: r.trail / r.length, marked: r.marked / r.length } : null;
  });
  if (share.some((s) => !s || s.trail < 0.8)) return null;
  return [name, lon, lat, Math.round(100 * Math.min(...share.map((s) => s!.trail))), Math.round(100 * share[1]!.marked)];
}

// החישוב מתחלק בין כמה תהליכונים. הסדר של התוצאות לא תלוי בהם.
if (!isMainThread) {
  parentPort!.on("message", ([i, s]: [number, Spot]) => parentPort!.postMessage([i, check(...s)]));
} else await main();

async function main() {
  const pool = Array.from({ length: 5 }, () => new Worker(new URL(import.meta.url)));
  /** בודק את כל הנקודות במקביל, ומחזיר לפי הסדר. */
  const checkAll = (spots: Spot[]) =>
    new Promise<(Start | null)[]>((done) => {
      const res = new Array<Start | null>(spots.length);
      let next = 0;
      let left = spots.length;
      if (!left) return done(res);
      for (const w of pool) {
        const feed = () => next < spots.length && w.postMessage([next, spots[next++]]);
        w.removeAllListeners("message");
        w.on("message", ([i, r]: [number, Start | null]) => {
          res[i] = r;
          if (--left === 0) done(res);
          else feed();
        });
        feed();
      }
    });
  const dir = new URL("../../public/trail-data/il/", import.meta.url);
  const places = JSON.parse(readFileSync(new URL("places.json", dir), "utf8")) as [string, string, number, number, number][];
  while (places[places.length - 1][4] >= 8) places.pop(); // מקומות שאי אפשר לצאת מהם, בסוף הרשימה
  const NATURE = ["חניון", "חניון לילה", "חניה", "שמורה או גן", "מעיין", "תצפית", "אתר", "יער", "נחל"];
  const CELL = 0.05;
  const cells = new Map<string, typeof places>();
  for (const p of places) {
    if (!NATURE.includes(p[1])) continue;
    const k = `${Math.floor(p[2] / CELL)}_${Math.floor(p[3] / CELL)}`;
    cells.set(k, [...(cells.get(k) ?? []), p]);
  }
  function byRoad(lon: number, lat: number): boolean {
    const g = new Graph(tilesAround(index, lon, lat, 400).map((n) => {
      const b = readFileSync(new URL(`${n}.bin`, dir));
      return placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize);
    }));
    for (let e = 0; e < g.ea.length; e++) {
      if (g.kind[e] !== KIND.STREET && g.kind[e] !== KIND.ROAD) continue;
      for (const v of [g.ea[e], g.eb[e]]) if (Math.hypot((g.x[v] / 1e5 - lon) * 1e5 * mLon(g.y[v]), (g.y[v] / 1e5 - lat) * 1e5 * M_LAT) < 300) return true;
    }
    return false;
  }
  const out: Start[] = [];
  const named4 = [...cells.values()].map((list) => {
    list.sort((a, b) => NATURE.indexOf(a[1]) - NATURE.indexOf(b[1]));
    const ok: Spot[] = [];
    for (const [name, , lon, lat] of list) if (ok.length < 4 && byRoad(lon, lat)) ok.push([name, lon, lat]);
    return ok;
  });
  const got4 = await checkAll(named4.flat());
  let at = 0;
  for (const list of named4) {
    let best: Start | null = null;
    for (const got of got4.slice(at, (at += list.length))) if (got && (!best || got[3] + got[4] > best[3] + best[4])) best = got;
    if (best) out.push(best);
  }

  // ---------- ליד ערים: תחילת שביל מסומן ----------
  const NEAR = 3; // כמה הצעות הדף מראה
  const WITHIN = 12; // ק"מ מהעיר
  const TOWN = 1; // עיר או מועצה מקומית, לפי הדירוג ב-places.json
  const named = out.length;
  const km = (a: number, b: number, c: number, d: number) => Math.hypot((a - c) * 111.3 * Math.cos((b * Math.PI) / 180), (b - d) * 110.9);
  const heads: [number, number][] = [];
  for (const n of index.tiles as string[]) {
    const b = readFileSync(new URL(`${n}.bin`, dir));
    const g = new Graph([placeTile(decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), n, index.tileSize)]);
    const road = new Set<number>();
    const trail = new Set<number>();
    for (let e = 0; e < g.ea.length; e++) {
      const s = g.kind[e] === KIND.STREET || g.kind[e] === KIND.ROAD ? road : g.colour[e] && g.kind[e] <= 1 ? trail : null;
      s?.add(g.ea[e]).add(g.eb[e]);
    }
    for (const v of trail) if (road.has(v)) heads.push([g.x[v] / 1e5, g.y[v] / 1e5]);
  }
  const failed = new Set<string>();
  const towns = places.filter((p) => p[1] === "" && p[4] <= TOWN);
  for (const [, , lon, lat] of towns) {
    const near = () => out.filter((s) => { const d = km(lon, lat, s[1], s[2]); return d > 0.8 && d < WITHIN; });
    const cand: Spot[] = [];
    for (const h of heads.map(([x, y]) => ({ x, y, d: km(lon, lat, x, y) })).filter((h) => h.d > 0.8 && h.d < WITHIN).sort((a, b) => a.d - b.d)) {
      if (cand.length >= 25) break;
      // נקודות סמוכות (כ-300 מטר) נותנות אותה תשובה
      const spot = `${Math.round(h.x * 300)}_${Math.round(h.y * 300)}`;
      if (failed.has(spot) || out.some((s) => km(h.x, h.y, s[1], s[2]) < 1.5)) continue;
      failed.add(spot);
      // שם שאפשר לזהות על המפה: המקום הקרוב ביותר, בלי שכונות, מערות ונקודות עם מספר
      let by = "";
      let bd = 2;
      for (const p of places) {
        const d = km(h.x, h.y, p[2], p[3]);
        if (d < bd && p[1] !== "מערה" && p[1] !== "שכונה" && p[0].length > 2 && !/\d/.test(p[0])) [by, bd] = [p[0], d];
      }
      if (by) cand.push([`תחילת שביל מסומן ליד ${by}`, Math.round(h.x * 1e4) / 1e4, Math.round(h.y * 1e4) / 1e4]);
    }
    for (let i = 0; i < cand.length && near().length < NEAR; i += pool.length)
      for (const got of await checkAll(cand.slice(i, i + pool.length)))
        if (got && near().length < NEAR && !out.some((s) => s[0] === got[0] || km(got[1], got[2], s[1], s[2]) < 1.5)) out.push(got);
  }
  const lack = towns.filter(([, , lon, lat]) => !out.some((s) => km(lon, lat, s[1], s[2]) < WITHIN)).map((t) => t[0]);
  console.log(`${named} named + ${out.length - named} trailheads; ${towns.length} towns, no start within ${WITHIN} km: ${lack.join(", ")}`);
  writeFileSync(new URL("starts.json", dir), JSON.stringify(out));
  console.log(cells.size, "cells,", out.length, "starts,", JSON.stringify(out).length, "bytes");
  for (const w of pool) await w.terminate();
}
