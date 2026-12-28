import { getStore } from "@netlify/blobs";

// One session = one code shared by the starter phone and the finish phone.
// Each phone writes only its own key, so the two never overwrite each other:
//   <code>/starter   written by the starter  {runId, runner, startAt, state, startedAt, cancelledAt, recent}
//                    startedAt survives a cancel; cancelledAt = when cancel was pressed (server clock),
//                    0 = the result was deleted on purpose. A stop before cancelledAt is a real result.
//                    recent = the runs before this one, newest first,
//                    so a stop that arrives late can still find its own start
//                    count = how many runners left together (1 = the single mode). state "closed" = the starter
//                    ended a group round before everyone arrived; what was already stopped stays
//   <code>/finisher  written by the finisher {runId, stopAt}
//                    group round: also {stops:[{id, at}], count, closed}; stopAt is set once the round is over
//   <code>/h/<runId> finished runs           {runId, runner, startAt, stopAt, ms}
//                    group round: one per arrival, runId = its own id, heat = runId of the start.
//                    The place is not stored: it is the order of stopAt inside the heat
//   <code>/gone/<id>  a result the finisher phone deleted: its name is dropped from "recent" at the next start
// Names and results are shown for 24 hours. "recent" goes out without names; the server adds the name itself
// when a late stop arrives.
//   <code>/seen-starter, <code>/seen-finisher  presence heartbeat of each phone
//                                            {at, seenRun, seenStop} (at = server time)

const CODE_RE = /^[0-9]{4,6}$/;
const ID_RE = /^[A-Za-z0-9_-]{4,40}$/;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const store = () => getStore({ name: "stopwatch-sessions", consistency: "strong" });

const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const MAX_GROUP = 40;
const MAX_STOPS = 100;
const KEEP_MS = 24 * 3600 * 1000;
const fresh = (t) => t > Date.now() - KEEP_MS;
// run ids start with the time they were made (8 chars, base 36): skip old results without reading them
const oldId = (id) => {
  const t = parseInt(id.slice(0, 8), 36);
  return t > 1.6e12 && t < Date.now() - 2 * KEEP_MS;
};
const cleanCount = (v) => (Number.isInteger(v) && v >= 1 ? Math.min(v, MAX_GROUP) : null);

export default async (req) => {
  const url = new URL(req.url);
  const s = store();

  if (req.method === "GET") {
    const code = url.searchParams.get("code") || "";
    if (!CODE_RE.test(code)) return json({ error: "bad code" }, 400);
    if (url.searchParams.get("history") === "1") {
      const { blobs } = await s.list({ prefix: `${code}/h/` });
      const items = (
        await Promise.all(blobs.filter((b) => !oldId(b.key.split("/").pop())).map((b) => s.get(b.key, { type: "json" })))
      ).filter((x) => x && fresh(x.stopAt));
      items.sort((a, b) => (b.stopAt || 0) - (a.stopAt || 0));
      return json({ history: items.slice(0, 2000) });
    }
    let [starter, finisher, seenStarter, seenFinisher] = await Promise.all([
      s.get(`${code}/starter`, { type: "json" }),
      s.get(`${code}/finisher`, { type: "json" }),
      s.get(`${code}/seen-starter`, { type: "json" }),
      s.get(`${code}/seen-finisher`, { type: "json" }),
    ]);
    if (starter && !fresh(starter.writtenAt)) starter = finisher = null;
    if (starter) {
      starter.recent = (starter.recent || []).filter((r) => fresh(r.startedAt || 0)).map((r) => ({ ...r, runner: "" }));
      // stopped but no result: it was deleted, so the name goes too (the result is always written before the stop)
      if (starter.runner && finisher?.runId === starter.runId && finisher.stopAt && !(await s.get(`${code}/h/${starter.runId}`, { type: "json" }))) starter.runner = "";
    }
    return json({ starter, finisher, seen: { starter: seenStarter, finisher: seenFinisher }, now: Date.now() });
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "bad json" }, 400);
    }
    const code = String(body.code || "");
    if (!CODE_RE.test(code)) return json({ error: "bad code" }, 400);

    // Presence: each phone says "I am here" every few seconds, and which run / result it has seen,
    // so the other phone can show "connected" and "received".
    if (body.role === "seen") {
      const who = body.who === "starter" || body.who === "finisher" ? body.who : null;
      if (!who) return json({ error: "bad who" }, 400);
      const idOrNull = (v) => (typeof v === "string" && ID_RE.test(v) ? v : null);
      const rec = { at: Date.now(), seenRun: idOrNull(body.seenRun), seenStop: idOrNull(body.seenStop) };
      await s.setJSON(`${code}/seen-${who}`, rec);
      return json({ ok: true, rec });
    }

    const runId = String(body.runId || "");
    if (!ID_RE.test(runId)) return json({ error: "bad runId" }, 400);

    if (body.role === "starter") {
      const state = ["armed", "running", "cancelled", "closed"].includes(body.state) ? body.state : "armed";
      const startAt = state === "running" || state === "closed" ? num(body.startAt) : null;
      const prev = await s.get(`${code}/starter`, { type: "json" });
      const recent = Array.isArray(prev?.recent) ? prev.recent : [];
      if (prev && prev.runId !== runId) {
        const { blobs } = await s.list({ prefix: `${code}/gone/` });
        const gone = new Set(blobs.map((b) => b.key.split("/").pop()));
        for (const r of [prev, ...recent]) if (gone.has(r.runId) || !fresh(r.startedAt || 0)) r.runner = "";
        await Promise.all(blobs.map((b) => s.delete(b.key)));
      }
      const slim = (r) => ({ runId: r.runId, runner: r.runner, startedAt: r.startedAt ?? r.startAt ?? null, state: r.state, cancelledAt: r.cancelledAt ?? null, count: r.count ?? 1 });
      const cancelledAt = state === "cancelled" ? num(body.cancelledAt) ?? Date.now() : null;

      // A late or repeated write about an older run must not replace the current one.
      const older = prev && prev.runId !== runId ? recent.find((r) => r.runId === runId) : null;
      if (older) {
        if (state === "cancelled" && older.state !== "cancelled") {
          older.state = "cancelled";
          older.cancelledAt = cancelledAt;
          await s.setJSON(`${code}/starter`, prev);
        } else if (state === "closed" && older.state === "running") {
          older.state = "closed";
          await s.setJSON(`${code}/starter`, prev);
        }
        return json({ ok: true, rec: prev });
      }
      if (prev && prev.runId === runId && prev.state === "cancelled") return json({ ok: true, rec: prev });

      const same = prev && prev.runId === runId;
      if (same && prev.state === "closed" && state === "running") return json({ ok: true, rec: prev });
      const rec = {
        runId,
        runner: cancelledAt === 0 ? "" : cleanName(body.runner),
        startAt,
        state,
        cancelledAt,
        count: cleanCount(body.count) ?? (same ? prev.count ?? 1 : 1),
        startedAt: startAt ?? (same ? slim(prev).startedAt : null),
        recent: (same || !prev ? recent : [slim(prev), ...recent]).slice(0, 20),
        writtenAt: Date.now(),
      };
      if (same && prev.removed) rec.removed = prev.removed;
      await s.setJSON(`${code}/starter`, rec);
      return json({ ok: true, rec });
    }

    // The starter deleted one arrival of the round that is on screen: tell the finisher phone, which keeps the list.
    if (body.role === "remove") {
      const prev = await s.get(`${code}/starter`, { type: "json" });
      if (prev?.runId === runId && ID_RE.test(String(body.id))) {
        prev.removed = [...new Set([...(prev.removed || []), String(body.id)])].slice(-MAX_STOPS);
        await s.setJSON(`${code}/starter`, prev);
      }
      return json({ ok: true });
    }

    if (body.role === "finisher") {
      const rec = { runId, stopAt: num(body.stopAt), writtenAt: Date.now() };
      if (Array.isArray(body.stops)) {
        rec.stops = body.stops
          .filter((x) => x && ID_RE.test(String(x.id)) && num(x.at) !== null)
          .slice(0, MAX_STOPS)
          .map((x) => ({ id: String(x.id), at: x.at }));
        rec.count = cleanCount(body.count) ?? 1;
        rec.closed = body.closed === true;
      }
      await s.setJSON(`${code}/finisher`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "result") {
      const startAt = num(body.startAt);
      const stopAt = num(body.stopAt);
      if (startAt === null || stopAt === null || stopAt <= startAt) return json({ error: "bad times" }, 400);
      // a name typed in the results list wins over the name sent with the stop
      const old = await s.get(`${code}/h/${runId}`, { type: "json" });
      let runner = old?.named ? old.runner : cleanName(body.runner);
      if (!runner && !old && !body.heat) {
        const st = await s.get(`${code}/starter`, { type: "json" });
        runner = [st, ...(st?.recent || [])].find((r) => r?.runId === runId)?.runner || "";
      }
      const rec = { runId, runner, startAt, stopAt, ms: stopAt - startAt };
      if (old?.named) rec.named = true;
      if (typeof body.heat === "string" && ID_RE.test(body.heat)) rec.heat = body.heat;
      await s.setJSON(`${code}/h/${runId}`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "rename") {
      const rec = await s.get(`${code}/h/${runId}`, { type: "json" });
      if (!rec) return json({ ok: true, rec: null }); // deleted meanwhile, do not bring it back
      rec.runner = cleanName(body.runner);
      rec.named = true;
      await s.setJSON(`${code}/h/${runId}`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "delete") {
      await s.delete(`${code}/h/${runId}`);
      // Only the starter phone writes the starter record, so only it may clear the name there right away.
      if (body.who === "starter") {
        const st = await s.get(`${code}/starter`, { type: "json" });
        const hit = st && [st, ...(st.recent || [])].find((r) => r.runId === runId && r.runner);
        if (hit) { hit.runner = ""; await s.setJSON(`${code}/starter`, st); }
      } else if (body.who === "finisher" && !body.undo) await s.setJSON(`${code}/gone/${runId}`, { at: Date.now() });
      return json({ ok: true });
    }

    return json({ error: "bad role" }, 400);
  }

  return json({ error: "method" }, 405);
};

export const config = { path: "/run-dwnp4m1esfho/api/session" };
