// דף של מסלול אחד בספרייה: מפה, סמן על הפרופיל והורדת הקובץ. כל השאר כבר כתוב בדף.
import { $, acked, bindAck, bindScrub, saveGpx } from "./dom.ts";
import type { TrailMap } from "./map.ts";
import { he } from "./notes.ts";
import { unpack, type Packed, type Shown } from "./pack.ts";

const root = document.getElementById("tr-route");
if (root) init(root);

function init(page: HTMLElement) {
  let route: Shown | undefined;
  let map: TrailMap | null = null;
  let loading: Promise<Shown> | null = null;
  const load = () =>
    (loading ??= fetch(page.dataset.file!)
      .then((r) => (r.ok ? (r.json() as Promise<Packed>) : Promise.reject(new Error(String(r.status)))))
      .then((p) => (route = unpack(p)))
      .catch((e) => {
        loading = null;
        throw e;
      }));
  const note = (msg: string) => {
    $("tr-map-msg").textContent = msg;
    $("tr-map-msg").hidden = !msg;
  };

  let opening = false;
  async function open() {
    if (opening) return;
    opening = true;
    $("tr-open").hidden = true;
    try {
      const [r, { createMap }] = await Promise.all([load(), import("./map.ts")]);
      $("tr-map-empty").hidden = true;
      $("tr-map").hidden = false;
      const [a] = r.line;
      map = await createMap($("tr-map"), [a[0] - 0.03, a[1] - 0.03, a[0] + 0.03, a[1] + 0.03], () => {}, () => note("רקע המפה לא נטען כרגע. המסלול, הנתונים והקובץ לשעון עובדים גם בלעדיו."));
      map.setStart(a[0], a[1], false);
      await map.setRoute(r);
      map.setWater(r.water ?? []);
      note("");
    } catch {
      opening = false;
      $("tr-map").hidden = true;
      $("tr-map-empty").hidden = false;
      $("tr-map-empty").querySelector("p")!.textContent = "";
      $("tr-open").hidden = false;
      note("המפה לא נטענה. בדקו את החיבור או נסו דפדפן אחר. הנתונים בדף עובדים גם בלעדיה.");
    }
  }
  $("tr-open").addEventListener("click", open);
  // המפה נטענת כשמגיעים אליה, ולא חוסמת את פתיחת הדף
  if ("IntersectionObserver" in window)
    new IntersectionObserver((e, o) => {
      if (!e.some((x) => x.isIntersecting)) return;
      o.disconnect();
      void open();
    }, { rootMargin: "100px" }).observe($("tr-map-empty"));

  bindScrub(() => route, () => map);
  $("tr-at").addEventListener("pointerdown", () => void load().catch(() => {}));
  $("tr-at").addEventListener("focus", () => void load().catch(() => {}));
  bindAck();
  $("tr-gpx").addEventListener("click", async () => {
    if (!acked()) return;
    $("tr-gpx-msg").hidden = true;
    try {
      const r = await load();
      saveGpx(
        r,
        `ENDURO ${page.dataset.title}`,
        `${he(r.length / 1000, 1)} ק"מ, עלייה ${he(r.up)} מ׳ | ${page.dataset.warn ? `${page.dataset.warn} | ` : ""}הנתונים ממפות ולא נבדקו בשטח. יש לבדוק שטחי אש, שמורות, סגירות, מים ומזג אוויר.`,
        `enduro-${page.dataset.slug}.gpx`,
      );
    } catch {
      $("tr-gpx-msg").textContent = "הקובץ לא נטען. בדקו את החיבור לאינטרנט ונסו שוב.";
      $("tr-gpx-msg").hidden = false;
    }
  });
}
