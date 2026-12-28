import { getStore } from "@netlify/blobs";

// One session = one code shared by the starter phone and the finish phone.
// Each phone writes only its own key, so the two never overwrite each other:
//   <code>/starter   written by the starter  {runId, runner, startAt, state}
//   <code>/finisher  written by the finisher {runId, stopAt}
//   <code>/h/<runId> finished runs           {runId, runner, startAt, stopAt, ms}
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

export default async (req) => {
  const url = new URL(req.url);
  const s = store();

  if (req.method === "GET") {
    const code = url.searchParams.get("code") || "";
    if (!CODE_RE.test(code)) return json({ error: "bad code" }, 400);
    if (url.searchParams.get("history") === "1") {
      const { blobs } = await s.list({ prefix: `${code}/h/` });
      const items = (
        await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))
      ).filter(Boolean);
      items.sort((a, b) => (b.stopAt || 0) - (a.stopAt || 0));
      return json({ history: items.slice(0, 200) });
    }
    const [starter, finisher, seenStarter, seenFinisher] = await Promise.all([
      s.get(`${code}/starter`, { type: "json" }),
      s.get(`${code}/finisher`, { type: "json" }),
      s.get(`${code}/seen-starter`, { type: "json" }),
      s.get(`${code}/seen-finisher`, { type: "json" }),
    ]);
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
      const state = ["armed", "running", "cancelled"].includes(body.state) ? body.state : "armed";
      const rec = {
        runId,
        runner: cleanName(body.runner),
        startAt: state === "running" ? num(body.startAt) : null,
        state,
        writtenAt: Date.now(),
      };
      await s.setJSON(`${code}/starter`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "finisher") {
      const rec = { runId, stopAt: num(body.stopAt), writtenAt: Date.now() };
      await s.setJSON(`${code}/finisher`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "result") {
      const startAt = num(body.startAt);
      const stopAt = num(body.stopAt);
      if (startAt === null || stopAt === null || stopAt <= startAt) return json({ error: "bad times" }, 400);
      const rec = { runId, runner: cleanName(body.runner), startAt, stopAt, ms: stopAt - startAt };
      await s.setJSON(`${code}/h/${runId}`, rec);
      return json({ ok: true, rec });
    }

    if (body.role === "delete") {
      await s.delete(`${code}/h/${runId}`);
      return json({ ok: true });
    }

    return json({ error: "bad role" }, 400);
  }

  return json({ error: "method" }, 405);
};

export const config = { path: "/run-dwnp4m1esfho/api/session" };
