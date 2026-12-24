// חיבור בין הטופס, ה-worker, המפה והתוצאות בדף /trail-running/generator/.
import { $, acked, bindAck, bindScrub, el, part, saveGpx } from "./dom.ts";
import type { TrailMap } from "./map.ts";
import { ackText, COLOUR_NAME, he, kmRows, LONG, LONG_PLAN, offText, profileSvg, steepText, telHref, warnings, waterLead, waterRow, zone } from "./notes.ts";
import { CLIMB_RANGE, climbClass, inClimbRange, type Climb, type Option, type Request, type Shape } from "./router.ts";
import { BORDER, describePlace, find, isTown, norm, supported, type Place } from "./search.ts";
import { CROSS } from "./tiles.ts";
import { waterAlong, type WaterRow } from "./water.ts";
import type { OutRoute as Route, WorkerOut } from "./worker.ts";

type StartPoint = [name: string, lon: number, lat: number, trailPct: number, markedPct: number];

const CLIMB_NAME: Record<Climb, string> = { gentle: "מתון", medium: "בינוני", hilly: "הררי" };

const app = $("tr-app");
if (app) init(app);

function init(root: HTMLElement) {
  const base = new URL(root.dataset.base!, location.href).href;
  const bounds = JSON.parse(root.dataset.bounds!) as [number, number, number, number];
  const input = $<HTMLInputElement>("tr-place");
  const list = $("tr-options");
  const note = $("tr-start-note");
  const err = $("tr-error");
  const go = $<HTMLButtonElement>("tr-go");
  const result = $("tr-result");

  let start: { lon: number; lat: number; name: string } | null = null;
  let map: TrailMap | null = null;
  let mapLoading: Promise<TrailMap | null> | null = null;
  let routes: Route[] = [];
  let shown = 0;
  let startDist = 0;
  let last: Request | null = null;
  let lastName = ""; // שם נקודת ההתחלה של המסלול המוצג
  let worker: Worker | null = null;
  let job = 0;
  let picking = false;
  const narrow = () => matchMedia("(max-width: 860px)").matches;

  /** הודעה מתחת לכפתור החיפוש, עם כפתורים שמציעים מה כן אפשר. */
  const fail = (msg: string, lead = "", offer: HTMLElement[] = []) => {
    $("tr-error-text").textContent = msg;
    $("tr-error-lead").textContent = lead;
    $("tr-error-lead").hidden = !offer.length;
    $("tr-error-list").replaceChildren(...offer);
    err.hidden = !msg;
    if (msg) err.scrollIntoView({ block: "nearest" });
  };
  /** הודעה על נקודת ההתחלה, צמודה לשדה. */
  const placeFail = (msg: string) => {
    $("tr-place-err").textContent = msg;
    $("tr-place-err").hidden = !msg;
    if (msg) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  const NEAR = "נקודות התחלה קרובות (המרחק בקו אווירי):";
  const NONE = "עדיין לא נבחרה נקודת התחלה.";

  // הודעה על המפה נפרדת מהודעות החישוב, כדי שחישוב חדש לא ימחק אותה
  const mapNote = (msg: string) => {
    $("tr-map-msg").textContent = msg;
    $("tr-map-msg").hidden = !msg;
  };

  // ---------- מפה: נטענת רק כשצריך אותה ----------
  function openMap(): Promise<TrailMap | null> {
    mapLoading ??= import("./map.ts")
      .then(async ({ createMap }) => {
        $("tr-map-empty").hidden = true;
        $("tr-map").hidden = false;
        mapNote("");
        $("tr-map-help").hidden = false;
        map = await createMap(
          $("tr-map"),
          // כשכבר יש נקודה פותחים ישר שם, בלי להוריד קודם את מפת כל הארץ (כ-400KB)
          start ? [start.lon - 0.03, start.lat - 0.03, start.lon + 0.03, start.lat + 0.03] : bounds,
          (lon, lat) => {
            // כשמוצג מסלול, נגיעה מקרית במפה לא מוחקת אותו. נקודה אחרת: "בחירה על המפה"
            if (routes.length && !picking) return;
            input.value = "";
            setStart(lon, lat, "נקודה שנבחרה על המפה", false);
            // בטלפון המפה מתחת לטופס: אחרי הבחירה חוזרים אליו, כדי להמשיך משם
            if (picking && narrow()) setTimeout(() => note.scrollIntoView({ block: "center" }), 500);
            picking = false;
          },
          () => mapNote("רקע המפה לא נטען כרגע. המסלול, הנתונים והקובץ לשעון עובדים גם בלעדיו."),
        );
        if (start) map.setStart(start.lon, start.lat, true);
        return map;
      })
      .catch(() => {
        // אין חיבור, או דפדפן בלי WebGL
        mapLoading = null;
        $("tr-map").hidden = true;
        $("tr-map-help").hidden = true;
        $("tr-map-empty").hidden = false;
        mapNote("המפה לא נטענה. בדקו את החיבור או נסו דפדפן אחר. המסלול והקובץ לשעון עובדים גם בלי המפה.");
        return null;
      });
    return mapLoading;
  }

  /** המסלול שייך לנקודת ההתחלה שממנה חושב. הנקודה השתנתה: המסלול, הקובץ וחישוב שעוד רץ מתבטלים. */
  function dropRoute() {
    job++;
    clearTimeout(watchdog);
    routes = [];
    go.disabled = false;
    $("tr-progress").hidden = true;
    result.hidden = true;
    $("tr-ahead").hidden = true;
    $("tr-count").hidden = true;
    map?.clearRoute();
    fail("");
  }
  /** למה אי אפשר לצאת מהמקום שנבחר מהרשימה (גבול, מחוץ לאזור). נשאר גם אחרי לחיצה על הכפתור. */
  let blocked = "";
  function clearStart() {
    start = null;
    blocked = "";
    $("tr-out").hidden = true;
    note.textContent = NONE;
    map?.clearStart();
    dropRoute();
  }
  function setStart(lon: number, lat: number, name: string, fly: boolean) {
    dropRoute();
    placeFail("");
    start = { lon, lat, name };
    blocked = "";
    $("tr-out").hidden = true;
    note.textContent = `נקודת ההתחלה: ${name}.`;
    if (map) map.setStart(lon, lat, fly);
    else openMap();
  }

  $("tr-open").addEventListener("click", () => openMap());
  $("tr-pick").addEventListener("click", async () => {
    const m = await openMap();
    if (!m) return;
    picking = true;
    note.textContent = "לחצו על המפה במקום שממנו יוצאים.";
    $("tr-map").scrollIntoView({ block: "center" });
  });

  $("tr-here").addEventListener("click", () => {
    if (!navigator.geolocation) return placeFail("הדפדפן לא מאפשר לאתר את המיקום. חפשו מקום או בחרו על המפה.");
    note.textContent = "מאתר את המיקום שלכם…";
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        input.value = "";
        setStart(c.longitude, c.latitude, "המיקום הנוכחי שלכם", true);
      },
      (e) => {
        note.textContent = start ? `נקודת ההתחלה: ${start.name}.` : NONE;
        placeFail(
          e.code === e.PERMISSION_DENIED
            ? "הגישה למיקום חסומה בדפדפן. חפשו מקום לפי שם או בחרו על המפה."
            : "לא הצלחנו לאתר את המיקום. חפשו מקום לפי שם או בחרו על המפה.",
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });

  // ---------- חיפוש מקום: רשימה מקומית, שום דבר לא נשלח ----------
  let places: Promise<Place[]> | null = null;
  let hits: Place[] = [];
  let active = -1;
  const loadPlaces = () =>
    (places ??= fetch(`${base}places.json`)
      .then((r) => (r.ok ? (r.json() as Promise<Place[]>) : Promise.reject(new Error(String(r.status)))))
      .catch((e) => {
        places = null;
        throw e;
      }));

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function paint() {
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
    if (active >= 0) {
      input.setAttribute("aria-activedescendant", `tr-opt-${active}`);
      list.children[active].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }
  function choose(i: number) {
    const p = hits[i];
    if (!p) return;
    input.value = p[0];
    close();
    if (!supported(p)) {
      // המקום קיים, אבל המחולל לא עובד שם: מסבירים למה, ומציעים נקודות קרובות
      clearStart();
      blocked =
        p[4] === BORDER
          ? `${p[0]}: קרוב מדי לגבול. המחולל לא מציע מסלולים בטווח של כקילומטר מהגבול.`
          : `${p[0]}: מחוץ לאזור שהמחולל מכסה. הוא עובד רק בישראל, ולא מציע מסלולים ביהודה ושומרון, בעזה או בטווח של כקילומטר מהגבול.`;
      placeFail(blocked);
      return void outside(p, NEAR);
    }
    setStart(p[2], p[3], p[0], true);
    // יישוב: הנקודה היא מרכז היישוב, ולכן מציעים מיד נקודות יציאה בשטח
    if (isTown(p)) void outside(p, "בחרתם את מרכז היישוב. אפשר גם להתחיל ישר בשטח (המרחק בקו אווירי):");
  }
  async function outside(p: Place, title: string) {
    const near = await nearStarts(p[2], p[3], (s) => {
      input.value = s[0];
      setStart(s[1], s[2], s[0], true);
      note.focus({ preventScroll: true });
    });
    if (input.value !== p[0] || !near.length) return;
    $("tr-out-title").textContent = title;
    $("tr-out-list").replaceChildren(...near);
    $("tr-out").hidden = false;
  }
  /** מחזיר כמה מקומות נמצאו, או 1- אם לא הצלחנו לחפש. */
  async function search(): Promise<number> {
    const q = norm(input.value);
    if (q.length < 2) {
      hits = [];
      close();
      return 0;
    }
    let all: Place[];
    try {
      all = await loadPlaces();
    } catch {
      placeFail("רשימת המקומות לא נטענה. נסו שוב, או בחרו נקודה על המפה.");
      return -1;
    }
    if (norm(input.value) !== q || document.activeElement !== input) return -1;
    hits = find(all, q);
    list.replaceChildren(
      ...(hits.length ? hits : [null]).map((p, i) => {
        const li = document.createElement("li");
        li.id = `tr-opt-${i}`;
        if (p) {
          li.setAttribute("role", "option");
          li.append(p[0]);
          const s = document.createElement("span");
          s.textContent = describePlace(all, p);
          li.append(s);
          li.addEventListener("pointerdown", (e) => e.preventDefault());
          li.addEventListener("click", () => choose(i));
        } else {
          li.className = "is-empty";
          li.textContent = "לא מצאנו מקום כזה. נסו שם אחר או בחרו על המפה.";
        }
        return li;
      }),
    );
    active = -1;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    paint();
    return hits.length;
  }
  input.addEventListener("focus", () => {
    void loadPlaces().catch(() => {});
    if (start) input.select(); // הקלדה מחליפה את המקום הקודם ולא מתווספת אליו
  });
  input.addEventListener("input", () => {
    // הטקסט כבר לא מתאר את הנקודה שנבחרה, ולכן היא מתבטלת עד שבוחרים מהרשימה
    clearStart();
    placeFail("");
    void search();
  });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return close();
    if (list.hidden || !hits.length) return;
    if (e.key === "ArrowDown") active = (active + 1) % hits.length;
    else if (e.key === "ArrowUp") active = (active <= 0 ? hits.length : active) - 1;
    else if (e.key === "Enter") {
      e.preventDefault();
      return choose(Math.max(0, active));
    } else return;
    e.preventDefault();
    paint();
  });

  // ---------- טופס ----------
  const km = $<HTMLInputElement>("tr-km");
  const pace = $<HTMLSelectElement>("tr-pace");
  const slide = $<HTMLInputElement>("tr-km-range");
  /** שדה המספר קובע, והפס רק עוזר לבחור */
  const setKm = (v: string) => {
    km.value = slide.value = v;
    $("tr-km-note").hidden = Number(v) < LONG;
  };
  km.addEventListener("input", () => {
    if (km.value) slide.value = km.value;
    $("tr-km-note").hidden = Number(km.value) < LONG;
  });
  const fixKm = () => setKm(String(Math.round(Math.min(100, Math.max(3, Number(km.value) || 10)))));
  // הטופס בלי בדיקות של הדפדפן, ולכן מספר מחוץ לטווח מתוקן לקרוב ביותר
  km.addEventListener("change", fixKm);
  slide.addEventListener("input", () => setKm(slide.value));
  setKm(km.value); // הדפדפן זוכר ערך קודם אחרי רענון
  pace.addEventListener("change", () => {
    if (!routes.length) return;
    showTime();
    ahead(routes[shown], last!);
  });

  $<HTMLFormElement>("tr-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    fail("");
    if (!start) {
      dropRoute();
      const text = input.value.trim();
      const why = blocked;
      placeFail(
        why ||
          (text ? "בחרו מקום מהרשימה שמתחת לשדה, כדי שנדע מאיפה יוצאים." : "קודם בחרו נקודת התחלה: חפשו מקום, השתמשו במיקום שלכם או בחרו על המפה."),
      );
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center" });
      if (why || !text) return;
      const found = await search();
      // אין רשימה לבחור ממנה
      if (!start && found === 0 && input.value.trim() === text) placeFail("לא מצאנו מקום כזה. נסו שם אחר או בחרו על המפה.");
      return;
    }
    fixKm();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    last = { lon: start.lon, lat: start.lat, km: Number(km.value), shape: f.get("shape") as Shape, climb: f.get("climb") as Climb };
    lastName = start.name;
    dropRoute();
    go.disabled = true;
    $("tr-progress").hidden = false;
    $<HTMLProgressElement>("tr-bar").value = 0;
    void openMap();
    run(last);
  });

  let watchdog = 0;
  function run(req: Request) {
    const id = ++job;
    worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      clearTimeout(watchdog);
      go.disabled = false;
      $("tr-progress").hidden = true;
    };
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        worker?.terminate();
        worker = null;
        stop();
        fail("החיפוש נמשך יותר מדי זמן ועצרנו אותו. נסו מרחק קצר יותר, או בדקו את החיבור לאינטרנט.");
      }, 45000);
    };
    arm();
    worker.onerror = () => {
      worker = null;
      if (id !== job) return;
      stop();
      fail("משהו השתבש בחישוב. נסו שוב, או רעננו את הדף.");
    };
    worker.onmessage = ({ data: m }: MessageEvent<WorkerOut>) => {
      if (m.id !== job) return; // התשובה לחישוב שבינתיים בוטל
      if (m.type === "progress") {
        arm();
        $<HTMLProgressElement>("tr-bar").value = m.value;
        return;
      }
      stop();
      if (m.type === "fail") return void explain(req, m.reason, m.options ?? []);
      routes = m.routes;
      startDist = m.startDist;
      shown = 0;
      show(true);
      const gtag = (window as unknown as { gtag?: (...a: unknown[]) => void }).gtag;
      // בלי שום מיקום: רק אורך וסוג
      if (typeof gtag === "function") gtag("event", "calculator_use", { calculator: "trail-route", distance_km: req.km, shape: req.shape });
    };
    worker.postMessage({ id, base, req });
  }

  const SHAPE_NAME: Record<Shape, string> = { loop: "מעגלי", outback: "הלוך וחזור" };
  /** לא נמצא מסלול: אומרים למה, ומציעים מה כן אפשר. */
  async function explain(req: Request, reason: Extract<WorkerOut, { type: "fail" }>["reason"], options: Option[]) {
    const id = job;
    if (reason === "network") return fail("קובצי המפה לא נטענו. בדקו את החיבור לאינטרנט ונסו שוב.");
    const asked = `לא מצאנו מכאן מסלול ${SHAPE_NAME[req.shape]} של ${req.km} ק"מ, גם לא עם סטייה של 10%.`;
    if (options.length)
      return fail(
        asked,
        options.length > 1 ? "המסלולים הכי ארוכים שמצאנו מהנקודה הזאת:" : "המסלול הכי ארוך שמצאנו מהנקודה הזאת:",
        options.map((o) =>
          button(`${SHAPE_NAME[o.shape]}, ${he(o.length / 1000, 1)} ק"מ`, () => {
            setKm(String(o.km));
            root.querySelector<HTMLInputElement>(`input[name="shape"][value="${o.shape}"]`)!.checked = true;
            $<HTMLFormElement>("tr-form").requestSubmit();
          }),
        ),
      );
    const msg = {
      outside: "אין לנו מסלולים מהנקודה הזאת. המחולל עובד רק בישראל, ולא מציע מסלולים ביהודה ושומרון, בעזה או בטווח של כקילומטר מהגבול.",
      "no-trail-near": "לא מצאנו במפה שביל או דרך לריצה בטווח של קילומטר מהנקודה הזאת. אולי היא בשטח אש, מעבר לגבול או באזור שלא מופיע במפה.",
      "small-network": "סביב הנקודה הזאת אין מספיק שבילים שמתחברים למסלול, גם לא לקצר. בחרו נקודת התחלה אחרת.",
      "no-route": asked,
    }[reason];
    fail(msg);
    const near = await startFrom(req);
    if (id === job) fail(msg, near.length ? NEAR : "", near);
  }

  // ---------- תוצאות ----------
  const minutes = (r: Route) => ((r.length / 1000 + r.up / 100) * Number(pace.value)) / 60;
  /** מעגלים ל-5 דקות, כדי לא להציג דיוק שאין */
  const roundMin = (r: Route) => Math.round(minutes(r) / 5) * 5;
  const hm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

  function showTime() {
    const r = routes[shown];
    $("tr-f-time").textContent = hm(roundMin(r));
    const effort = r.length / 1000 + r.up / 100;
    $("tr-time-how").textContent =
      `שעות ודקות, בלי עצירות. כל 100 מטר עלייה נחשבים עוד קילומטר, ולכן ${he(r.length / 1000, 1)} ק"מ עם ${he(r.up)} מטר עלייה הם כמו ${he(effort, 1)} ק"מ במישור. בשביל סלעי או טכני זה ייקח יותר.`;
  }

  function button(text: string, onClick: () => void) {
    const b = el("button", text);
    b.type = "button";
    b.className = "tr-btn";
    b.addEventListener("click", onClick);
    return b;
  }
  function show(focus: boolean) {
    const r = routes[shown];
    const req = last!;
    result.hidden = false;
    const kms = r.length / 1000;
    const urban = r.trail / r.length < 0.5;
    const kind = r.shape === "outback" ? "מסלול הלוך וחזור" : halfLoop(r) ? "מסלול מעגלי עם קטעים שחוזרים" : "מסלול מעגלי";
    $("tr-title").textContent = `${kind}, ${he(kms, 1)} ק"מ${urban ? ", רובו ברחובות ובשבילים סלולים" : ""}`;
    $("tr-count").textContent =
      `${routes.length > 1 ? `מסלול ${shown + 1} מתוך ${routes.length}: ` : ""}${he(kms, 1)} ק"מ, ${he(r.up)} מטר עלייה, ${he((100 * r.trail) / r.length)}% שבילים ודרכי עפר.`;
    $("tr-count").hidden = false;
    $("tr-f-km").textContent = he(kms, 1);
    $("tr-f-up").textContent = he(r.up);
    $("tr-f-down").textContent = he(r.down);
    showTime();

    const fit: string[] = [];
    if (Math.abs(kms - req.km) / req.km > 0.05) fit.push(`ביקשתם ${req.km} ק"מ, והמסלול הזה יצא ${he(kms, 1)} ק"מ.`);
    if (r.shape === "loop" && r.repeated / r.length > 0.1) fit.push(`בכ-${he((100 * r.repeated) / r.length)}% מהדרך תרוצו שוב על קטעים שכבר עברתם.`);
    $("tr-fit").textContent = fit.join(" ");
    $("tr-fit").hidden = !fit.length;
    ahead(r, req);

    $("tr-warn-list").replaceChildren(
      ...warnings(r).map((parts) => {
        const li = el("li");
        li.append(...parts.map(part));
        return li;
      }),
    );
    void water(r);
    zoneGate(r);
    mapKey(r);
    profile(r);
    ways(r);
    words(r);
    $("tr-next").hidden = routes.length < 2;
    $("tr-next-note").textContent =
      routes.length < 2 ? "זה המסלול היחיד שמצאנו מהנקודה הזאת. לעוד אפשרויות שנו מרחק, צורה או נקודת התחלה." : `מסלול ${shown + 1} מתוך ${routes.length}.`;
    void openMap().then((m) => m?.setRoute(r));
    if (focus) {
      $("tr-title").focus({ preventScroll: true });
      const top = (narrow() ? $(!$("tr-ahead").hidden ? "tr-ahead" : "tr-count") : root).getBoundingClientRect().top;
      window.scrollBy({ top: top - 90 });
    }
  }

  /** מה שחשוב לדעת לפני שמסתכלים על המסלול, מעל המפה: הוא לא מה שביקשו, או שיש בו משהו שמחייב תשומת לב. */
  const halfLoop = (r: Route) => r.shape === "loop" && r.repeated / r.length > 0.25;
  function ahead(r: Route, req: Request) {
    const paved = r.trail / r.length < 0.6;
    const road = r.busy > 300;
    const perKm = r.up / (r.length / 1000);
    const [lo, hi] = CLIMB_RANGE[req.climb];
    const out: string[] = [];
    const z = zone(r);
    if (r.length / 1000 >= LONG)
      out.push(`מסלול ארוך: זמן משוער של ${hm(roundMin(r))} שעות לפי הקצב שבחרתם, בלי עצירות. בפועל כנראה ייקח יותר, כי בדרך מאטים. ${LONG_PLAN}`);
    if (z) out.push(`${z.title}. לפני שיוצאים, חייבים לקרוא את האזהרה במסגרת האדומה שמתחת למפה.`);
    if (road) out.push(`כ-${he(Math.round(r.busy / 100) * 100)} מטר מהמסלול עוברים לאורך כביש ראשי. בדקו במפה איפה, או בחרו מסלול אחר.`);
    if (startDist > 100)
      out.push(`המסלול מתחיל כ-${he(Math.round(startDist / 50) * 50)} מטר מהנקודה שבחרתם. לא בדקנו איך מגיעים לשם, וייתכן שיש בדרך כביש, גדר או שטח סגור.`);
    if (halfLoop(r)) out.push(`זה לא מעגל שלם: כ-${he((100 * r.repeated) / r.length)}% מהמרחק הוא חזרה על קטעים שכבר רצתם בהם.`);
    // סטייה של עד 3 מטר לקילומטר לא מורגשת, ולא שווה הודעה
    if (perKm < lo - 3 || perKm > hi + 3) {
      out.push(
        `לא מצאנו מכאן מסלול ${CLIMB_NAME[req.climb]} באורך הזה. המסלול שמצאנו ${CLIMB_NAME[climbClass(perKm)]}: ${he(r.up)} מטר עלייה, כ-${he(perKm)} מטר לכל קילומטר.`,
      );
      const other = shown === 0 ? routes.findIndex((x) => inClimbRange(x, req.climb)) : -1;
      if (other > 0) {
        const o = routes[other];
        const open = (x: Route) => x.crossings.filter((c) => c.type === CROSS.ROAD).length;
        const but =
          open(o) > open(r) ? "יש בו יותר חציות של כביש ראשי בלי מעבר מסומן" : o.busy > r.busy + 150 ? "חלק גדול יותר ממנו עובר לאורך כביש ראשי" : "יש בו פחות שבילים";
        out.push(`במסלול ${other + 1} הטיפוס כמו שביקשתם, אבל ${but}.`);
      }
    }
    if (paved) out.push(`רק ${he((100 * r.trail) / r.length)}% מהמסלול עובר בשביל או בדרך עפר. השאר ברחובות ובשבילים סלולים.`);
    if (r.tech > 30 || r.steep.pct > 35) out.push("יש בדרך קטע תלול או מצוקי. פרטים עליו מתחת למפה.");
    const open = r.crossings.filter((c) => c.type === CROSS.ROAD).length;
    if (open) out.push(open === 1 ? "המסלול חוצה כביש ראשי במקום אחד שבו לא מסומן במפה מעבר חציה." : `המסלול חוצה כביש ראשי ב-${open} מקומות שבהם לא מסומן במפה מעבר חציה.`);
    $("tr-ahead-list").replaceChildren(...out.map((t) => el("li", t)));
    $("tr-ahead").hidden = !out.length;
    $("tr-nature").hidden = true;
    if (paved || road) void nature(req, road);
  }

  let starts: Promise<StartPoint[]> | null = null;
  /** נקודות התחלה קרובות בטבע. הרשימה נבנתה מראש (scripts/trail-map/starts.ts): מכל אחת מהן המחולל מצא מסלולים שרובם שביל. */
  async function nearStarts(lon: number, lat: number, pick: (p: StartPoint) => void): Promise<HTMLElement[]> {
    starts ??= fetch(`${base}starts.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    const all = await starts.catch(() => ((starts = null), [] as StartPoint[]));
    const dist = (p: StartPoint) => Math.hypot((p[1] - lon) * 111.3 * Math.cos((lat * Math.PI) / 180), (p[2] - lat) * 110.9);
    return all
      .map((p) => ({ p, d: dist(p) }))
      .filter(({ d }) => d > 0.4 && d < 25)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map(({ p, d }) => {
        return button(`${p[0]}, ${d < 1 ? "פחות מקילומטר" : `${he(d)} ק"מ`}`, () => pick(p));
      });
  }
  /** כפתורים שמחליפים את נקודת ההתחלה ומחפשים ממנה מיד. */
  const startFrom = (req: Request) =>
    nearStarts(req.lon, req.lat, (p) => {
      input.value = p[0];
      setStart(p[1], p[2], p[0], true);
      $<HTMLFormElement>("tr-form").requestSubmit();
    });
  async function nature(req: Request, road: boolean) {
    const id = job;
    const near = await startFrom(req);
    if (id !== job) return;
    $("tr-nature-lead").textContent = road ? "רוצים להתחיל ממקום אחר?" : "רוצים יותר שביל?";
    $("tr-nature-list").replaceChildren(...near);
    $("tr-nature").hidden = !near.length;
  }

  $("tr-next").addEventListener("click", () => {
    shown = (shown + 1) % routes.length;
    show(true);
  });

  function zoneGate(r: Route) {
    const z = zone(r);
    $("tr-zone").hidden = !z;
    $("tr-ack-msg").hidden = true;
    $<HTMLInputElement>("tr-ack").checked = false; // כל מסלול חדש דורש אישור חדש
    if (!z) return;
    $("tr-zone-title").textContent = z.title;
    $("tr-zone-fire").hidden = !z.fire;
    $("tr-zone-command").textContent = z.command ?? "";
    const tel = $<HTMLAnchorElement>("tr-zone-tel");
    tel.textContent = z.fire ?? "";
    tel.href = telHref(z.fire ?? "");
    $("tr-zone-mines").hidden = !z.mines;
    $("tr-zone-mines-where").textContent = z.mines ?? "";
    $("tr-zone-sink").hidden = !z.sink;
    $("tr-ack-text").textContent = ackText(z);
  }
  bindAck();

  /** מקרא מתחת למפה: כמה מהדרך לא על שביל מסומן, ואיפה. */
  function mapKey(r: Route) {
    const off = r.off.reduce((s, [a, b]) => s + b - a, 0);
    $("tr-key-cross").hidden = !r.crossings.some((c) => c.type === CROSS.ROAD);
    $("tr-key-off").hidden = !off;
    $("tr-key-on").hidden = off > r.length - 100;
    $("tr-key-off-text").textContent = offText(r);
  }

  function profile(r: Route) {
    $("tr-svg").innerHTML = profileSvg(r);
    $("tr-y-max").textContent = `${he(r.maxEle)} מ׳`;
    $("tr-y-min").textContent = `${he(r.minEle)} מ׳`;
    $("tr-steep").textContent = steepText(r.steep);
    $<HTMLInputElement>("tr-at").value = "0";
    $("tr-at-out").textContent = "הזיזו את הסמן כדי לראות את הנקודה על המפה.";
  }
  bindScrub(() => routes[shown], () => map);

  // ---------- מים: הרשימה יורדת רק כשיש מסלול ----------
  let waters: Promise<WaterRow[]> | null = null;
  async function water(r: Route) {
    const id = job;
    $("tr-water-lead").textContent = "מחפש מים לאורך המסלול…";
    $("tr-water-table").hidden = true;
    waters ??= fetch(`${base}water.json`).then((x) => (x.ok ? x.json() : Promise.reject(new Error(String(x.status)))));
    const rows = await waters.catch(() => ((waters = null), null));
    if (id !== job || routes[shown] !== r) return;
    if (!rows) return void ($("tr-water-lead").textContent = "הרשימה של נקודות המים לא נטענה, ולכן אנחנו לא יודעים אם יש מים בדרך.");
    const stops = waterAlong(r.line, rows);
    $("tr-water-lead").textContent = waterLead(stops, r.length);
    $("tr-water-body").replaceChildren(
      ...stops.map((s) => {
        const { km: at, what, where } = waterRow(s);
        const tr = el("tr");
        tr.append(...[at, what, where].map((t) => el("td", t)));
        return tr;
      }),
    );
    $("tr-water-table").hidden = !stops.length;
    void openMap().then((m) => routes[shown] === r && m?.setWater(stops));
  }

  function ways(r: Route) {
    const parts: [string, number, string][] = [
      ["שביל ודרך עפר", r.trail, "#4b5d46"],
      ["שביל סלול ומדרכה", r.paved, "#c98f22"],
      ["רחוב וכביש", r.street, "#8a8f9c"],
    ];
    $("tr-ways").replaceChildren(
      ...parts.filter((p) => p[1] >= 50).map(([, m, c]) => {
        const s = el("span");
        s.style.cssText = `flex:${m} 0 0;background:${c}`;
        return s;
      }),
    );
    $("tr-ways-list").replaceChildren(
      ...parts.filter((p) => p[1] >= 50).map(([n, m, c]) => {
        const li = el("li");
        const i = el("i");
        i.style.background = c;
        li.append(i, `${n}: ${he((100 * m) / r.length)}% (${he(m / 1000, 1)} ק"מ)`);
        return li;
      }),
    );
    const cols = Object.entries(r.colours)
      .filter(([c, m]) => Number(c) < 6 && m > 200)
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => COLOUR_NAME[Number(c)]);
    $("tr-marked").textContent = r.marked > 200
      ? `כ-${he(r.marked / 1000, 1)} ק"מ מהמסלול הם על שבילים מסומנים${cols.length ? ` (${cols.join(", ")})` : ""}.`
      : "לפי המפה, כמעט אין במסלול שבילים מסומנים. נווטו עם הקובץ.";
  }

  function words(r: Route) {
    $("tr-words-body").replaceChildren(
      ...kmRows(r).map((cells) => {
        const tr = el("tr");
        tr.append(...cells.map((t) => el("td", t)));
        return tr;
      }),
    );
  }

  $("tr-gpx").addEventListener("click", () => {
    if (!start || !routes.length) return; // אין מסלול שמתאים לנקודה שבטופס
    if (!acked()) return;
    const r = routes[shown];
    const kms = he(r.length / 1000, 1);
    const name = `ENDURO ריצת שטח ${kms} ק"מ`;
    const desc = `${lastName} | עלייה ${he(r.up)} מ׳ | המסלול חושב ממפה ולא נבדק בשטח. יש לבדוק שטחי אש, שמורות, סגירות, מים ומזג אוויר.`;
    saveGpx(r, name, desc, `enduro-trail-${(r.length / 1000).toFixed(1)}km.gpx`);
  });
}
