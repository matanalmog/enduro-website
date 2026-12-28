// הדף ששולחים בו מסלול. הניקוי עצמו: upload.ts. כאן רק הטופס, המפה והשליחה.
import { $ } from "./dom.ts";
import type { TrailMap } from "./map.ts";
import { he } from "./notes.ts";
import { Bad, clean, lengthOf, MAX_BYTES, newShift, readGpx, type Hide, type Pt, type Why } from "./upload.ts";

const FAIL: Record<Why, string> = {
  big: "הקובץ גדול מדי. בדקו שבחרתם הקלטה של ריצה אחת, עד 40 מגה.",
  type: "זה לא קובץ GPX. הורידו את האימון שוב ובחרו GPX.",
  broken: "לא מצאנו מסלול בקובץ, או שהקובץ פגום. נסו להוריד אותו שוב.",
  area: "חלק מהמסלול יוצא מהמפה שלנו. כרגע יש בספרייה רק מסלולים בישראל.",
  short: "המסלול קצר מדי. צריך לפחות 7 ק\"מ.",
  long: "המסלול ארוך מדי. הספרייה מגיעה עד 100 ק\"מ.",
  hidden: "ההסתרה מוחקת יותר מחצי מהמסלול. נסו להסתיר פחות.",
};

const form = document.getElementById("ts-form") as HTMLFormElement | null;
if (form) init(form);

function init(form: HTMLFormElement) {
  const bounds = JSON.parse(form.dataset.bounds!) as [number, number, number, number];
  const file = $<HTMLInputElement>("ts-file");
  const radius = $<HTMLSelectElement>("ts-hide");
  const more = $("ts-more");
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  let track: Pt[][] | null = null;
  // הזזה אחת להתחלה ולסוף: אם שניהם ליד הבית, שתי הזזות שונות היו מצמצמות את האזור שבו הוא נמצא
  let ends = newShift();
  let extra: Hide[] = [];
  let ready = false;
  let noMap = false;
  let job = 0;
  // ברירת המחדל היא בלי הסתרה (0), ואז ל"הסתרת עוד מקום" יש 300 מטר משלו
  const around = () => Number(radius.value) || 300;
  let map: Promise<TrailMap | null> | null = null;

  const say = (id: string, text: string) => {
    $(id).textContent = text;
    $(id).hidden = !text;
  };
  const picking = (on: boolean) => {
    more.setAttribute("aria-pressed", String(on));
    $("ts-map-note").textContent = on ? `לחצו על המפה, ונסתיר לפחות ${around()} מטר סביב הנקודה.` : "";
  };

  const openMap = (box: [number, number, number, number]) =>
    (map ??= import("./map.ts")
      .then(({ createMap }) => createMap($("ts-map"), box, (lon, lat) => {
        if (more.getAttribute("aria-pressed") !== "true") return;
        picking(false);
        const before = field("route_line").value;
        extra.push({ at: [lon, lat], radius: around(), shift: newShift() });
        const fits = show();
        if (fits && field("route_line").value !== before) return;
        // לא נשאר מספיק מסלול, או שהקו בכלל לא עובר שם: חוזרים למה שהיה
        extra.pop();
        show();
        $("ts-map-note").textContent = fits ? "המסלול לא עובר שם, אז אין מה להסתיר." : FAIL.hidden;
      }, () => ($("ts-map-note").textContent = "רקע המפה לא נטען, אבל הקו מוצג נכון.")))
      .catch(() => {
        // אין חיבור, או דפדפן בלי WebGL
        $("ts-map").hidden = more.hidden = true;
        $("ts-map-note").textContent = "המפה לא נטענה, ובלי לראות מה יישלח אי אפשר לשלוח. נסו שוב, או פתחו את הדף בדפדפן אחר.";
        ready = false;
        $<HTMLButtonElement>("ts-go").disabled = noMap = true;
        return null;
      }));

  /** מנקה מחדש, מציג, וממלא את השדות שנשלחים. false: אי אפשר, ושום דבר לא יישלח. */
  function show(): boolean {
    ready = false;
    field("route_line").value = field("route_km").value = field("ends_hidden").value = "";
    $<HTMLButtonElement>("ts-go").disabled = true;
    say("ts-file-err", "");
    say("ts-hide-err", "");
    if (!track) return false;
    const r = Number(radius.value);
    const last = track[track.length - 1];
    let out;
    try {
      out = clean(track, [{ at: track[0][0], radius: r, shift: ends }, { at: last[last.length - 1], radius: r, shift: ends }, ...extra], bounds);
    } catch (e) {
      const why = e instanceof Bad ? e.why : "broken";
      say(why === "hidden" ? "ts-hide-err" : "ts-file-err", FAIL[why]);
      $("ts-after").hidden = why !== "hidden";
      $("ts-count").textContent = "";
      const id = job;
      void map?.then((m) => {
        if (id === job) void m?.setPieces([]);
      });
      return false;
    }
    field("route_line").value = out.line;
    field("route_km").value = (out.length / 1000).toFixed(1);
    field("ends_hidden").value = r ? "yes" : "no";
    $("ts-after").hidden = false;
    $("ts-undo").hidden = !extra.length;
    const gone = lengthOf(track) - out.length;
    $("ts-count").textContent = `הקו שיישלח: ${he(out.length / 1000, 1)} ק"מ.${r || extra.length ? ` הסתרנו כ-${he(Math.max(0.1, gone / 1000), 1)} ק"מ.` : ""}`;
    const all = out.pieces.flat();
    const [x, y] = [all.map((p) => p[0]), all.map((p) => p[1])];
    const low = (a: number[]) => a.reduce((m, v) => Math.min(m, v));
    const high = (a: number[]) => a.reduce((m, v) => Math.max(m, v));
    const id = job;
    void openMap([low(x), low(y), high(x), high(y)]).then((m) => {
      if (id === job && field("route_line").value === out.line) void m?.setPieces(out.pieces);
    });
    ready = !noMap;
    $<HTMLButtonElement>("ts-go").disabled = !ready;
    return true;
  }

  file.addEventListener("change", async () => {
    const id = ++job;
    track = null;
    extra = [];
    ends = newShift();
    picking(false);
    show();
    $("ts-after").hidden = true;
    const f = file.files?.[0];
    if (!f) return;
    try {
      if (f.size > MAX_BYTES) throw new Bad("big");
      const text = await f.text();
      if (id !== job) return;
      track = readGpx(text);
    } catch (e) {
      if (id === job) say("ts-file-err", FAIL[e instanceof Bad ? e.why : "broken"]);
      return;
    }
    show();
  });
  radius.addEventListener("change", () => {
    extra = extra.map((h) => ({ ...h, radius: around() }));
    picking(false);
    show();
  });
  more.addEventListener("click", () => picking(more.getAttribute("aria-pressed") !== "true"));
  $("ts-undo").addEventListener("click", () => {
    extra.pop();
    picking(false);
    show();
  });
  field("route_name").addEventListener("input", () => ($("ts-name-err").hidden = true));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ready) return;
    const go = $<HTMLButtonElement>("ts-go");
    const name = field("route_name");
    if (!name.value.trim()) {
      $("ts-name-err").hidden = false;
      return name.focus();
    }
    say("ts-err", "");
    go.disabled = true;
    go.textContent = "שולחים…";
    const id = job;
    try {
      // רק שדות עם name. לשדה הקובץ אין, ולכן הקובץ לא יוצא מהמכשיר.
      const body = new URLSearchParams([...new FormData(form)].map(([k, v]) => [k, String(v)]));
      const r = await fetch(location.pathname, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(String(r.status));
      form.reset();
      track = null;
      extra = [];
      form.hidden = true;
      $("ts-done").hidden = false;
      $("ts-done").focus();
    } catch {
      say("ts-err", "השליחה לא הצליחה. כל מה שמילאתם עדיין כאן, נסו שוב בעוד רגע.");
      go.disabled = id === job && !ready;
    } finally {
      go.textContent = "שליחה לבדיקה";
    }
  });
}
