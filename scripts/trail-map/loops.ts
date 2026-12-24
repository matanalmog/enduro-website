// מחפש מועמדים למסלולים המעגליים של הספרייה: מריץ את המחולל מכל נקודת התחלה (starts.json), בכל מרחק, ושומר מה שעומד בסף.
//   node scripts/trail-map/loops.ts <WORK/loops.json> [רק המרחקים האלה, בפסיקים]      (כרבע שעה. library.ts קורא את הקובץ ובוחר ממנו)
// הבחירה, הבדיקה מול מסלולים קיימים והנתונים עצמם נעשים ב-library.ts, שמחשב כל מועמד מחדש באותו קוד.
import { readFileSync, writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { CROSS } from "../../src/lib/trail/tiles.ts";
import type { Climb } from "../../src/lib/trail/router.ts";
import { run } from "./try.ts";

/** מסלול שהמחולל מצא: בקשה, מספר המסלול בתשובה, והנתונים שלפיהם מדרגים */
export type Cand = { name: string; lon: number; lat: number; ask: number; climb: Climb; i: number; km: number; up: number; trail: number; marked: number; rep: number; busy: number; open: number; cross: number };
const KMS = [8, 9, 12, 16, 20, 25, 30, 40, 50, 60, 70, 80, 100];

if (!isMainThread) {
  parentPort!.on("message", ([name, lon, lat, ask, climb]: [string, number, number, number, Climb]) => {
    const { res } = run(lon, lat, ask, "loop", climb);
    const out: Cand[] = [];
    if ("routes" in res && res.startDist <= 200)
      res.routes.forEach((r, i) => {
        const c = { name, lon, lat, ask, climb, i, km: r.length / 1000, up: r.up, trail: r.trail / r.length, marked: r.marked / r.length, rep: r.repeated / r.length, busy: r.busy, open: r.crossings.filter((x) => x.type === CROSS.ROAD).length, cross: r.crossings.length };
        if (c.trail >= 0.75 && c.rep <= 0.2 && c.busy <= 300 && c.open <= 2) out.push(c);
      });
    parentPort!.postMessage(out);
  });
} else if (process.argv[1]?.endsWith("loops.ts")) {
  const starts = JSON.parse(readFileSync(new URL("../../public/trail-data/il/starts.json", import.meta.url), "utf8")) as [string, number, number][];
  const jobs = (process.argv[3]?.split(",").map(Number) ?? KMS).flatMap((km) => starts.map(([n, lon, lat]) => [n, lon, lat, km, "medium"] as const));
  const all: Cand[][] = [];
  let next = 0;
  let left = jobs.length;
  const pool = Array.from({ length: 4 }, () => new Worker(new URL(import.meta.url)));
  for (const w of pool) {
    let at = -1;
    const feed = () => next < jobs.length && w.postMessage(jobs[(at = next++)]);
    w.on("message", (c: Cand[]) => {
      all[at] = c;
      if (--left % 200 === 0) console.log(left, "left");
      if (left) return feed();
      const got = all.flat();
      writeFileSync(process.argv[2], JSON.stringify(got));
      console.log(jobs.length, "asked,", got.length, "candidates");
      for (const x of pool) void x.terminate();
    });
    feed();
  }
}
