// הקבצים של המסלולים עם האזהרה: <מזהה>.json למפה ולקובץ לשעון של דף אחד, ו-lines.json לקווים במפה הכללית.
// הם לא ב-public, כדי שהמתג WARNED יוריד גם אותם.
import type { APIRoute } from "astro";
import { WARNED, warnedFiles } from "../../../data/trail-library";

export function getStaticPaths() {
  if (!WARNED) return [];
  const all = [...warnedFiles.values()];
  return [
    { params: { name: "lines" }, props: { body: Object.fromEntries(all.map((w) => [w.entry.slug, w.line])) } },
    ...all.map((w) => ({ params: { name: w.entry.slug }, props: { body: w.route } })),
  ];
}
export const GET: APIRoute = ({ props }) => new Response(JSON.stringify(props.body), { headers: { "Content-Type": "application/json" } });
