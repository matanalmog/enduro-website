// Server clock for syncing the two phones. Returns milliseconds since epoch.
export default async () => {
  return new Response(JSON.stringify({ t: Date.now() }), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
};

export const config = { path: "/run-dwnp4m1esfho/api/time" };
