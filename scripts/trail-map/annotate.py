"""ההערות של המסלולים שמוצגים שלמים: מה יש לאורך הקו לפי קובץ המפה הגולמי, באיזה ק"מ ולאורך כמה מטרים.

python annotate.py <region.osm.pbf> <WORK/lines.json> <WORK/notes.pkl> <trail-warned.json> [report.json]

רץ אחרי library.ts, על כל המסלולים שב-trail-warned.json, וכותב בהם marks, fire, strip, js ו-nomap. לא משתמש ברשת של המחולל.
lines.json (lines.py): קווי המתאר של יהודה ושומרון ורצועת הגבול. notes.pkl: מטמון של קריאת המפה, נוצר בהרצה הראשונה.
marks: [ממטר, עד מטר, מה, מספר הכביש]. מה:
  highway, busy: לאורך כביש ראשי מהיר (motorway, trunk) או רגיל (primary, secondary)
  xhighway, xbusy, xsafe: חציית כביש ראשי בלי מעבר במפה, ו-xsafe במעבר שמסומן במפה
  side, under, edge: רק ליד motorway, trunk ו-primary. שביל או מדרכה עד 12 מטר מהכביש, מעבר בגשר או מתחת לגשר, והתחלה או סיום על הכביש
  rail, railsafe, river, fence, gate: מסילה בלי מעבר או במעבר מסומן, נחל זורם, גדר בלי שער, שער סגור
  army, beside: בתוך שטח צבאי שאינו שטח אימונים, ועד 100 מטר משטח צבאי כלשהו
  pit, closed, water, sink: מחצבה או מטמנה, שטח סגור, מים, ומתחת ל-400- בלי דרך (בולענים)
  access, guard, scramble, faint, build: דרך סגורה או פרטית, דרך צבאית, קטע למנוסים, שביל שכמעט לא רואים, דרך בבנייה
  reserve: בלי דרך במפה בתוך שמורה או גן לאומי
"""
import json
import os
import pickle
import sys
from collections import Counter

import numpy as np
import osmium
import shapely

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import BAD_ACCESS, BAD_SAC, DEAD_SEA_FLOOR, OK_FOOT
from extract import GATES, crossing_ok, is_water, zone_kind
from tracks import FIRE, is_park, palestinian_areas

sys.stdout.reconfigure(encoding="utf8")
K = np.array([111320 * np.cos(np.radians(31.5)), 110900.0])
STEP = 5.0
ON_WAY = 20.0  # מטר. רחוק מזה מכל דרך: הקטע לא מופיע במפה
ON_ROAD = 12.0  # מטר מציר הכביש
MAIN = {"motorway": 2, "trunk": 2, "primary": 1, "secondary": 1}
BIG = ("motorway", "trunk", "primary")
yes = lambda t, k: t.get(k) not in (None, "no")


def load(pbf, cache):
    if os.path.exists(cache):
        with open(cache, "rb") as f:
            return pickle.load(f)
    ways, lines, polys = [], [], []
    nodes = dict(cross=[], rail=[], gate=[], shut=[], ford=[])
    wkb = osmium.geom.WKBFactory()
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("barrier", "highway", "railway", "crossing", "ford", "entrance")):
        t, p = o.tags, (o.location.lon * K[0], o.location.lat * K[1])
        foot, access, b = t.get("foot"), t.get("access"), t.get("barrier")
        if t.get("railway") in ("level_crossing", "crossing"):
            nodes["rail"].append(p)
        elif ("crossing" in t or t.get("highway") == "crossing") and crossing_ok(t):
            nodes["cross"].append(p)
        if yes(t, "ford"):
            nodes["ford"].append(p)
        if b:
            if foot in ("no", "private") or foot not in OK_FOOT and (access in ("no", "private", "military", "customers", "permit") or t.get("locked") == "yes"):
                nodes["shut"].append(p)
            elif b in GATES:
                nodes["gate"].append(p)
        elif "entrance" in t:
            nodes["gate"].append(p)
    for w in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        t = w.tags
        hw = t.get("highway")
        kind = ("rail" if t.get("railway") in ("rail", "light_rail", "narrow_gauge") else "river" if t.get("waterway") == "river" and t.get("intermittent") != "yes" and not yes(t, "seasonal")
                else "fence" if t.get("barrier") in ("fence", "wall") and hw is None else None)
        if (hw is None or hw in ("proposed", "razed", "abandoned", "corridor", "elevator")) and not kind:
            continue
        xy = np.array([(n.lon, n.lat) for n in w.nodes if n.location.valid()])
        if len(xy) < 2:
            continue
        g = shapely.LineString(xy * K)
        flat = yes(t, "bridge") or yes(t, "tunnel") or t.get("layer") not in (None, "0")
        if kind and not flat:
            lines.append((kind, g))
        if hw is None:
            continue
        foot, access = t.get("foot"), t.get("access")
        bad = ("build" if hw == "construction" else "guard" if access == "military" or "military" in t or t.get("landuse") == "military"
               else "access" if foot in ("no", "private", "customers", "permit") or access in BAD_ACCESS and foot not in OK_FOOT
               else "scramble" if t.get("sac_scale") in BAD_SAC or hw == "via_ferrata" else "faint" if t.get("trail_visibility") in ("no", "horrible") else "")
        ways.append((g, MAIN.get(hw.removesuffix("_link"), 0), bad, flat, t.get("ref") or "", hw in BIG, yes(t, "ford")))
    keys = osmium.filter.KeyFilter("landuse", "military", "boundary", "hazard", "access", "leisure", "natural")
    for a in osmium.FileProcessor(pbf).with_areas(keys).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
        t = dict(a.tags)
        kinds = [zone_kind(t)] if "highway" not in t else []
        kinds = ["fire" if k == "military" and t.get("military") in FIRE else k for k in kinds if k]
        kinds += ["park"] * is_park(t) + ["water"] * is_water(t)
        if not kinds:
            continue
        try:
            g = shapely.from_wkb(wkb.create_multipolygon(a))
        except RuntimeError:
            continue
        g = shapely.transform(g, lambda x: x * K)
        for k in kinds:
            polys.append((k, g if k != "water" else g.buffer(-4)))
    out = dict(ways=ways, lines=lines, polys=polys, nodes=nodes)
    with open(cache, "wb") as f:
        pickle.dump(out, f, protocol=5)
    return out


def unpack(p):
    v = np.cumsum(np.array(p).reshape(-1, 4), axis=0)
    return v[:, :2] / 1e5 * K, v[:, 2] / 10, v[:, 3] / 10


def runs(mask, at, gap, least):
    """קטעים רצופים, ורווח קצר נחשב חלק מהקטע"""
    out = []
    for i in np.flatnonzero(mask):
        a, b = max(0, at[i] - STEP / 2), min(at[-1], at[i] + STEP / 2)
        if out and a - out[-1][1] <= gap:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [[round(float(a)), round(float(b))] for a, b in out if b - a >= least]


def main(pbf, zones_file, cache, warned_file, report=None):
    M = load(pbf, cache)
    print({k: len(v) for k, v in M.items()}, Counter(k for k, _ in M["polys"]), Counter(k for k, _ in M["lines"]), {k: len(v) for k, v in M["nodes"].items()}, flush=True)
    W = np.array([w[0] for w in M["ways"]])
    rank = np.array([w[1] for w in M["ways"]])
    bad = np.array([w[2] for w in M["ways"]])
    over = np.array([w[3] for w in M["ways"]])
    ref = np.array([w[4] for w in M["ways"]], dtype=object)
    big = np.array([w[5] for w in M["ways"]])
    ford = np.array([w[6] for w in M["ways"]])
    tree = shapely.STRtree(W)
    mains = np.flatnonzero((rank > 0) & (bad != "build"))
    mtree = shapely.STRtree(W[mains])
    bars = {k: shapely.STRtree([g for q, g in M["lines"] if q == k]) for k in ("rail", "river", "fence")}
    P = np.array([g for _, g in M["polys"]])
    pk = np.array([k for k, _ in M["polys"]])
    shapely.prepare(P)
    ptree = shapely.STRtree(P)
    mil = shapely.STRtree(P[np.isin(pk, ("fire", "military"))])
    pts = {k: shapely.STRtree(shapely.points(v)) for k, v in M["nodes"].items()}
    with open(zones_file, encoding="utf8") as f:
        zones = json.load(f)["zones"]
    # טבעות: בפנים אם הנקודה בתוך מספר אי זוגי
    rings = {k: [shapely.Polygon(np.array(r).reshape(-1, 2) * K) for r in zones[k] if len(r) > 7] for k in ("strip", "js")}
    rtree = {k: shapely.STRtree(v) for k, v in rings.items()}
    A = shapely.transform(palestinian_areas(pbf)["A"], lambda x: x * K)
    shapely.prepare(A)
    with open(warned_file, encoding="utf8") as f:
        D = json.load(f)
    log, stop = [], []
    for w in D["routes"]:
        e, r = w["entry"], w["route"]["r"]
        xy, z, d = unpack(w["route"]["p"])
        at = np.append(np.arange(0, d[-1], STEP), d[-1])
        q = np.c_[np.interp(at, d, xy[:, 0]), np.interp(at, d, xy[:, 1])]
        Q = shapely.points(q)
        here = lambda s: np.array([np.interp(s, d, xy[:, 0]), np.interp(s, d, xy[:, 1])])
        n = len(at)

        def least(i, j, dist, ok):
            """לכל נקודה: המרחק לדרך הקרובה מהסוג הזה, ואיזו דרך"""
            m = np.full(n, 99.0)
            who = np.full(n, -1)
            s = np.flatnonzero(ok[j])
            s = s[np.argsort(-dist[s])]
            m[i[s]], who[i[s]] = dist[s], j[s]
            return m, who

        i, j = tree.query(Q, predicate="dwithin", distance=ON_WAY)
        dist = shapely.distance(Q[i], W[j])
        d_main, w_main = least(i, j, dist, (rank > 0) & (bad != "build"))
        d_ok, w_ok = least(i, j, dist, (rank == 0) & (bad == ""))
        marks = []
        put = lambda why, spans, extra="": marks.extend([a, b, why, *([extra] if extra else [])] for a, b in spans)
        # ---------- כבישים ראשיים ----------
        # כביש על גשר, ושביל שעובר ממש מתחתיו: זה לא לאורך הכביש
        above = np.where(w_main >= 0, over[w_main], False)
        # עד 3 מטר מהציר זה הכביש עצמו, גם כשבמפה מצויר לידו שביל
        on = (d_main <= ON_ROAD) & ((d_main <= d_ok + 1.5) | (d_main <= 3)) & ~(above & (d_ok <= 5))
        name = np.array([ref[x] if x >= 0 else "" for x in w_main], dtype=object)
        cls = np.where(w_main >= 0, rank[w_main], 0)
        # קטע חיבור קצר בלי מספר שייך לכביש שלידו
        road = np.zeros(n, bool)
        written = np.zeros(n, bool)
        for c in (2, 1):
            for x in sorted(set(name[on & (cls == c)])):
                got = runs(on & (cls == c) & (name == x), at, 40, 30)
                put("highway" if c == 2 else "busy", got, x)
                for a, b in got:
                    road |= (at >= a - 40) & (at <= b + 40)
                    written |= (at >= a) & (at <= b)

        seg = shapely.linestrings(np.stack([xy[:-1], xy[1:]], axis=1))
        way_flat = lambda p, main: any(over[x] or main and ford[x] for x in tree.query(p, predicate="dwithin", distance=3 if main else 6) if main or rank[x] == 0)  # הקו על גשר או במנהרה, ובנחל גם במעבר מים
        level = []  # עוברים כביש ראשי בגשר או מתחתיו

        def crossings(t, geoms, flat=None):
            """איפה הקו באמת עובר מצד לצד"""
            out = []
            for s, g in zip(*t.query(seg, predicate="intersects")):
                for p in shapely.get_parts(shapely.intersection(seg[s], geoms[g])):
                    p = shapely.Point(p.coords[0])
                    x = d[s] + np.hypot(p.x - xy[s, 0], p.y - xy[s, 1])
                    if flat is not None and (flat[g] or way_flat(p, False)):
                        level.append((x, g, p))
                        continue
                    # הכביש מחולק במפה לקטעים, ולפעמים בדיוק בנקודת החצייה: בודקים גם מול כל הקטעים שנפגשים שם
                    whole = geoms[g] if flat is None else shapely.union_all([geoms[k] for k in t.query(p, predicate="dwithin", distance=1) if not flat[k]])
                    for h, wall in ((12, geoms[g]), (30, geoms[g]), (12, whole), (30, whole)):
                        u, v = shapely.Point(here(max(0, x - h))), shapely.Point(here(min(d[-1], x + h)))
                        if min(u.distance(wall), v.distance(wall)) > 2.5 and shapely.LineString([u, v]).intersects(wall):
                            if flat is not None or not way_flat(p, True):
                                out.append((x, g, p))
                            break
            return sorted(out, key=lambda o: o[0])

        def groups(found, gap=60):
            out = []
            for o in found:
                out[-1].append(o) if out and o[0] - out[-1][-1][0] <= gap else out.append([o])
            return out

        near = lambda k, p, r_: len(pts[k].query(p, predicate="dwithin", distance=r_)) > 0
        spot = lambda g: [[max(0, round(float(g[0][0])) - 5), min(round(float(d[-1])), round(float(g[-1][0])) + 5)]]
        def touches():
            """כמה מטרים על הכביש עצמו, קצר מכדי להיות 'לאורך הכביש': צומת, או מעבר באלכסון"""
            out = []
            whole = shapely.LineString(xy)
            for g in np.unique(mtree.query(whole, predicate="dwithin", distance=1.5)):
                if over[mains[g]]:
                    continue
                for part in shapely.get_parts(shapely.intersection(whole, W[mains[g]].buffer(1.5))):
                    if part.length >= 6:
                        p = part.interpolate(0.5, normalized=True)
                        # המקום לאורך הקו: הנקודה הקרובה ביותר, בכל מעבר של הקו שם
                        c = np.hypot(*(q - np.array(p.coords[0])).T)
                        out += [(at[k], g, p) for k in np.flatnonzero(c <= 4)]
            return out

        met = sorted(crossings(mtree, W[mains], over[mains]) + touches(), key=lambda o: o[0])
        for g in groups([o for o in met if not road[min(n - 1, round(o[0] / STEP))]]):
            ids = [mains[o[1]] for o in g]
            top = max(ids, key=lambda x: (rank[x], ref[x]))
            put("xsafe" if any(near("cross", o[2], 15) for o in g) else "xhighway" if rank[top] == 2 else "xbusy", spot(g), ref[top])
        # ---------- ליד כביש ראשי גדול, בלי לרוץ עליו ----------
        same = lambda x, a, b, *why: any(m[2] in why and m[0] - 40 <= b and m[1] + 40 >= a and (m[3] if len(m) > 3 else "") == x for m in marks)
        level.sort(key=lambda o: o[0])
        for x in sorted({ref[mains[o[1]]] for o in level if big[mains[o[1]]]}):
            for g in groups([o for o in level if big[mains[o[1]]] and ref[mains[o[1]]] == x]):
                if not same(x, g[0][0], g[-1][0], "highway", "busy"):
                    put("under", spot(g), x)
        # כביש על גשר נחשב רק כשגם השביל שלידו על גשר. אחרת עוברים מתחתיו
        up = np.where(w_ok >= 0, over[w_ok], False)
        d_big, w_big = least(i, j, dist, big & ~over & (bad != "build"))
        d_up, w_up = least(i, j, dist, big & over & (bad != "build"))
        d_big, w_big = np.where(up & (d_up < d_big), d_up, d_big), np.where(up & (d_up < d_big), w_up, w_big)
        beside_road = (d_big <= ON_ROAD) & ~written
        name = np.array([ref[x] if x >= 0 else "" for x in w_big], dtype=object)
        for x in sorted(set(name[beside_road])):
            # חצייה ישרה של כביש תופסת עד 50 מטר, והיא כבר כתובה
            put("side", runs(beside_road & (name == x), at, 40, 60), x)
        for m, k in ((0, 0), (n - 1, float(d[-1]))):
            if w_big[m] >= 0 and d_big[m] <= ON_ROAD and not any(q[2] in ("highway", "busy", "xhighway", "xbusy", "xsafe", "side") and q[0] - 60 <= k <= q[1] + 60 for q in marks):
                put("edge", [[0, 5] if m == 0 else [round(k) - 5, round(k)]], ref[w_big[m]])
        # הקו מגיע עד הכביש וחוזר לאותו צד
        for s, g in zip(*mtree.query(seg, predicate="intersects")):
            x = mains[g]
            k = d[s] + shapely.distance(shapely.Point(xy[s]), shapely.intersection(seg[s], W[x]))
            if big[x] and not over[x] and not any(m[2] in ("highway", "busy", "xhighway", "xbusy", "xsafe", "side", "under", "edge") and m[0] - 60 <= k <= m[1] + 60 for m in marks):
                put("side", [q for q in runs(beside_road & (name == ref[x]), at, 40, 0) if q[0] - 5 <= k <= q[1] + 5], ref[x])
        for k in ("rail", "river", "fence"):
            for g in groups(crossings(bars[k], bars[k].geometries)):
                if k == "rail":
                    put("railsafe" if any(near("rail", o[2], 15) for o in g) else "rail", spot(g))
                elif not all(near("gate" if k == "fence" else "ford", o[2], 25) for o in g):
                    put(k, spot(g))
        hit = np.unique(pts["shut"].query(Q, predicate="dwithin", distance=4)[0])
        m = np.zeros(n, bool)
        m[hit] = True
        put("gate", runs(m, at, 40, 0))
        # ---------- דרכים שאסור או מסובך לעבור בהן ----------
        best = np.minimum(d_ok, d_main)
        d_any = best.copy()
        for k in ("access", "guard", "scramble", "faint", "build"):
            db, _ = least(i, j, dist, bad == k)
            put(k, runs((db <= ON_ROAD) & ((db < best - 1) | (best > ON_ROAD)), at, 40, 30))
            d_any = np.minimum(d_any, np.where((k != "build") | (db <= ON_ROAD), db, 99))  # דרך בבנייה שרק עוברת ליד היא לא דרך
        # ---------- שטחים ----------
        inside = {k: np.zeros(n, bool) for k in ("fire", "military", "mines", "pit", "closed", "park", "water")}
        a, b = ptree.query(Q, predicate="intersects")
        for k in inside:
            inside[k][a[pk[b] == k]] = True
        ring = {}
        for k in ("strip", "js"):
            c = np.zeros(n, int)
            np.add.at(c, rtree[k].query(Q, predicate="intersects")[0], 1)
            ring[k] = runs(c % 2 == 1, at, 150, 0)
        none = d_any > ON_WAY
        # רווח קצר בין שני קטעים בלי דרך, למשל חציית שביל, הוא חלק מהם
        gaps = np.zeros(n, bool)
        for a, b in runs(none, at, 40, 30):
            gaps |= (at >= a) & (at <= b)
        army = inside["military"] & ~inside["fire"]
        put("army", runs(army, at, 60, 15))
        fire = runs(inside["fire"], at, 150, 0)
        close = np.zeros(n, bool)
        close[np.unique(mil.query(Q, predicate="dwithin", distance=100)[0])] = True
        for a, b in fire:
            close &= ~((at >= a) & (at <= b))
        put("beside", runs(close & ~army, at, 150, 50))
        for k in ("pit", "closed", "water"):
            put(k, runs(inside[k], at, 60, 15))
        put("sink", runs(gaps & (np.interp(at, d, z) < DEAD_SEA_FLOOR), at, 60, 15))
        bare = runs(gaps & inside["park"], at, 0, 30)
        put("reserve", bare)
        nomap = sorted(bare + runs(gaps & ~inside["park"], at, 0, 30))
        for k in ("mines",):
            if inside[k].any():
                stop.append(dict(slug=e["slug"], title=e["title"], mines=runs(inside[k], at, 60, 0)))
        in_a = shapely.intersects(A, Q)
        if in_a.any():
            stop.append(dict(slug=e["slug"], title=e["title"], A=runs(in_a, at, 60, 0)))
        old = {k: e.get(k) for k in ("marks", "fire", "strip", "js", "nomap")}
        for k, v in (("fire", fire), ("strip", ring["strip"]), ("js", ring["js"]), ("marks", sorted(marks, key=lambda x: (x[0], x[1]))), ("nomap", nomap)):
            if v:
                e[k] = v
            else:
                e.pop(k, None)
        for k in ("fire", "nomap"):
            if e.get(k):
                r[k] = e[k]
            else:
                r.pop(k, None)
        regions = [x for x in e["regions"] if x != "יהודה ושומרון"]
        if e.get("js"):
            most = sum(b - a for a, b in e["js"]) > d[-1] / 2
            regions = [*([] if most else regions[:1]), "יהודה ושומרון"]
        e["regions"] = regions or e["regions"]
        log.append(dict(slug=e["slug"], km=e["km"], old=old, new={k: e.get(k) for k in old}))
    D = {"notes": True, **{k: v for k, v in D.items() if k != "notes"}}
    if stop:
        print("עוצרים, לא מציגים:", *stop, sep="\n  ")
        names = {s["slug"] for s in stop}
        D["routes"] = [w for w in D["routes"] if w["entry"]["slug"] not in names]
    with open(warned_file, "w", encoding="utf8", newline="\n") as f:
        f.write('{"notes":true,"routes":[\n' + ",\n".join(json.dumps(w, ensure_ascii=False, separators=(",", ":")) for w in D["routes"]) + "\n]}\n")
    if report:
        with open(report, "w", encoding="utf8") as f:
            json.dump(dict(stop=stop, routes=log), f, ensure_ascii=False)
    print(len(D["routes"]), "routes", Counter(m[2] for w in D["routes"] for m in {x[2]: x for x in w["entry"].get("marks", [])}.values()))


if __name__ == "__main__":
    main(*sys.argv[1:6])
