"""בדיקה עצמאית של ההערות ב-trail-warned.json מול קובץ המפה הגולמי, בשני הכיוונים. לא משתמש בקוד של annotate.py.

python verify-notes.py <region.osm.pbf> <trail-warned.json> [details.json]

חסרה: משהו שיש במפה על הקו, ואין עליו הערה בטווח של 60 מטר. מיותרת: הערה שאין לה כלום במפה במקום הזה.
בודק: לאורך כביש ראשי, חציית כביש ראשי, מסילה, נחל זורם וגדר, שטח אש, שטח צבאי, מחצבה, דרך סגורה, וקטע בלי דרך במפה.
ובנוסף, מול motorway, trunk ו-primary בלבד: כל קטע עד 10 מטר מהכביש, וכל מפגש של הקו עם הכביש, גם בגשר או מתחתיו.
מודדים על הקו שהרץ מקבל (route.p). השדה line הוא קו מקוצר למפה הכללית, וסוטה ממנו עד 65 מטר.
"""
import json
import math
import sys
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf8")
src, warned_file = sys.argv[1:3]
KX, KY = 111320 * math.cos(math.radians(31.8)), 110900
WALK = {"yes", "designated", "permissive", "official"}
CLOSED = {"no", "private", "military", "permit", "customers"}
FIRE = {"training_area", "range", "danger_area"}
ROAD = {"motorway", "trunk", "primary", "secondary"}
BIG = ROAD - {"secondary"}
yes = lambda t, k: t.get(k) not in (None, "no")

routes = []
with open(warned_file, encoding="utf8") as f:
    for w in json.load(f)["routes"]:
        v = np.cumsum(np.array(w["route"]["p"]).reshape(-1, 4), axis=0)
        routes.append((w["entry"], shapely.LineString(v[:, :2] / 1e5 * (KX, KY)), v[:, :2] / 1e5 * (KX, KY), v[:, 3] / 10))
box = shapely.STRtree([r[1] for r in routes])

got = defaultdict(list)
for n in osmium.FileProcessor(src, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("barrier", "ford", "entrance")):
    t = n.tags
    if yes(t, "ford") or "entrance" in t or "barrier" in t and t["barrier"] not in ("fence", "wall", "ditch", "block", "jersey_barrier", "debris", "log") and (t.get("foot") in WALK or t.get("access") not in ("no", "private", "military")):
        p = shapely.Point(n.lon * KX, n.lat * KY)
        if len(box.query(p, predicate="dwithin", distance=40)):
            got["gate"].append(p)
for w in osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    t = w.tags
    hw = t.get("highway")
    xy = [(n.lon * KX, n.lat * KY) for n in w.nodes if n.location.valid()]
    if len(xy) < 2:
        continue
    if not hw and not any(k in t for k in ("railway", "waterway", "barrier", "military", "landuse")):
        continue
    line = shapely.LineString(xy)
    if hw and not len(box.query(line, predicate="dwithin", distance=30)):
        continue
    level = yes(t, "bridge") or yes(t, "tunnel") or t.get("layer") not in (None, "0")
    if hw and hw not in ("proposed", "razed", "abandoned", "corridor", "elevator"):
        if hw != "construction":
            got["way"].append(line)
        main = hw.replace("_link", "") in ROAD
        if hw in BIG and t.get("tunnel") != "yes":
            got["big"].append(line)
            if not level:
                got["ground"].append(line)
        if main:
            got["anyroad"].append(line)
        if level or not main and yes(t, "ford"):
            got["level"].append(line)
        elif main:
            got["road"].append(line)
        if not main and hw != "construction" and t.get("foot") not in WALK and (t.get("foot") in CLOSED or t.get("access") in CLOSED):
            got["shut"].append(line)
        elif hw != "construction":
            got["open"].append(line)
        continue
    if hw:
        continue
    if t.get("railway") in ("rail", "light_rail") and not level:
        got["rail"].append(line)
    if t.get("waterway") == "river" and t.get("intermittent") != "yes" and not yes(t, "seasonal") and not level:
        got["river"].append(line)
    if t.get("barrier") in ("fence", "wall") and not level:
        got["fence"].append(line)
    if w.is_closed() and len(xy) > 3:
        area = shapely.make_valid(shapely.Polygon(xy))
        if t.get("military") in ("base", "barracks", "airfield", "naval_base") or t.get("landuse") == "military":
            got["army"].append(area)
        if t.get("landuse") in ("quarry", "landfill") and t.get("disused") != "yes":
            got["pit"].append(area)
wkb = osmium.geom.WKBFactory()
for a in osmium.FileProcessor(src).with_areas(osmium.filter.KeyFilter("military")).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
    if a.tags.get("military") in FIRE:
        got["fire"].append(shapely.transform(shapely.from_wkb(wkb.create_multipolygon(a)), lambda p: p * (KX, KY)))
print({k: len(v) for k, v in got.items()}, len(routes), "routes")
tree = {k: STRtree(v) for k, v in got.items()}
geo = {k: np.array(v) for k, v in got.items()}

STEP = 5
miss, extra, seen = defaultdict(list), defaultdict(list), Counter()
for e, line, xy, d in routes:
    # הק"מ של ההערות הוא המרחק שנשמר עם הקו, ולא האורך של הקו המעוגל
    walk = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    at = np.append(np.arange(0, d[-1], STEP), d[-1])
    pts = shapely.points(np.interp(at, d, xy[:, 0]), np.interp(at, d, xy[:, 1]))
    marks = e.get("marks") or []
    extra["אורך"] += [(e["slug"], *m) for m in marks if m[1] <= m[0]]
    place = lambda i: (round(at[i]), round(pts[i].y / KY, 5), round(pts[i].x / KX, 5))

    def near(kind, d):
        m = np.zeros(len(at), bool)
        if kind in tree:
            m[np.unique(tree[kind].query(pts, predicate="dwithin", distance=d)[0])] = True
        return m

    def noted(spans, pad=0):
        m = np.zeros(len(at), bool)
        for a, b, *_ in spans:
            m |= (at >= a - pad) & (at <= b + pad)
        return m

    of = lambda *why: [m for m in marks if m[2] in why]

    def spans(name, inside, note, least, back=None):
        """inside: מה שבמפה. note: מה שכתוב. back: המפה עם מרווח, לכיוון ההפוך. least: כמה מטרים רצופים נחשבים"""
        cut = np.flatnonzero(np.diff(np.r_[False, inside, False].astype(int)))
        keep = np.zeros(len(at), bool)
        for a, b in cut.reshape(-1, 2):
            keep[a:b] = (b - a) * STEP > least
        seen[name] += bool(keep.any())
        lost = keep & ~noted(note, 60)
        if lost.sum() * STEP > least:
            miss[name].append((e["slug"], int(lost.sum() * STEP), *place(np.flatnonzero(lost)[0])))
        if back is not None:
            false = noted(note) & ~back
            if name == "לא במפה":  # שביל שחוצים באמצע הקטע
                for a, b in np.flatnonzero(np.diff(np.r_[False, false, False].astype(int))).reshape(-1, 2):
                    false[a:b] = (b - a) * STEP > 45
            if false.sum() * STEP > max(60, 0.1 * noted(note).sum() * STEP):
                extra[name].append((e["slug"], int(false.sum() * STEP), *place(np.flatnonzero(false)[0])))

    spans("לאורך כביש", near("road", 3), of("highway", "busy", "side"), 45, near("anyroad", 16))
    all_road = of("highway", "busy", "side", "xhighway", "xbusy", "xsafe", "under", "edge")
    spans("ליד כביש גדול", near("big", 10), all_road, 60)
    # וגם בלי הטווח של 60 מטר: מה שלא כתוב לא ארוך מחצייה ישרה. כביש שעובר על גשר לידנו לא נספר
    bare = near("ground", 10) & ~noted(of("highway", "busy", "side"), 3) & ~noted(of("xhighway", "xbusy", "xsafe", "under", "edge"), 20)
    for a, b in np.flatnonzero(np.diff(np.r_[False, bare, False].astype(int))).reshape(-1, 2):
        if (b - a) * STEP > 60:
            miss["ליד כביש גדול"].append((e["slug"], int((b - a) * STEP), *place(a)))
    for why, least_m in (("side", 14), ("edge", 14)):
        for m in of(why):
            if (noted([m]) & ~near("big", least_m)).sum() * STEP > max(20, 0.1 * (m[1] - m[0])):
                extra["ליד כביש גדול"].append((e["slug"], *m))
    for i in tree["big"].query(line, predicate="intersects"):
        for p in shapely.get_parts(shapely.intersection(line, geo["big"][i])):
            p = p if p.geom_type == "Point" else p.centroid
            seen["מפגש עם כביש גדול"] += 1
            km = float(np.interp(line.project(p), walk, d))
            # קו שחוזר על עצמו: מספיק שאחד המעברים באותו מקום כתוב
            here = at[shapely.dwithin(pts, p, 20)]
            if not any(((here >= m[0] - 60) & (here <= m[1] + 60)).any() for m in all_road):
                miss["מפגש עם כביש גדול"].append((e["slug"], round(km), round(p.y / KY, 5), round(p.x / KX, 5)))
    for m in of("under"):
        x = noted([m], 15)
        if not (near("anyroad", 10) & x & near("level", 10)).any():
            extra["מפגש עם כביש גדול"].append((e["slug"], *m))
    short = near("fire", 0).sum() * STEP - sum(b - a for a, b in e.get("fire") or [])
    if short > 100:
        miss["אורך שטח אש"].append((e["slug"], int(short)))
    for name, kind, why in (("חציית כביש", "road", ("highway", "busy", "xhighway", "xbusy", "xsafe")), ("מסילה", "rail", ("rail", "railsafe")), ("נחל", "river", ("river",)), ("גדר", "fence", ("fence",))):
        for i in tree[kind].query(line, predicate="intersects") if kind in tree else ():
            wall = geo[kind][i]
            for p in shapely.get_parts(shapely.intersection(line, wall)):
                if p.geom_type != "Point":
                    continue
                s = line.project(p)
                a, b = line.interpolate(max(0, s - 15)), line.interpolate(min(line.length, s + 15))
                if min(a.distance(wall), b.distance(wall)) < 4 or not shapely.LineString([a, b]).intersects(wall) or len(tree["level"].query(p, predicate="dwithin", distance=6)):
                    continue
                if kind in ("river", "fence") and "gate" in tree and len(tree["gate"].query(p, predicate="dwithin", distance=25)):
                    continue
                seen[name] += 1
                km = float(np.interp(s, walk, d))
                if not any(m[0] - 60 <= km <= m[1] + 60 for m in of(*why)):
                    miss[name].append((e["slug"], round(km), round(p.y / KY, 5), round(p.x / KX, 5)))
        for m in of(*(w for w in why if w not in ("highway", "busy"))):
            if not (near(kind, 6) & noted([m], 6)).any():
                extra[name].append((e["slug"], *m))
    # כיוון הפוך לא נבדק כאן: שטחים שהם relation לא נקראים
    spans("שטח אש", near("fire", 0), e.get("fire") or [], 30)
    spans("שטח צבאי", near("army", 0), of("army") + (e.get("fire") or []), 30)
    spans("מחצבה", near("pit", 0), of("pit"), 30)
    spans("דרך סגורה", near("shut", 3) & ~near("open", 8), of("access", "guard"), 40, near("shut", 13))
    spans("לא במפה", ~near("way", 21), (e.get("nomap") or []) + of("build"), 40, ~near("way", 17))
for k in sorted(set(miss) | set(extra) | set(seen)):
    print(f"{k}: נמצאו {seen[k]}, חסרות {len(miss[k])}, מיותרות {len(extra[k])}")
    for title, l in (("חסרה", miss[k]), ("מיותרת", extra[k])):
        for x in l[:8]:
            print("   ", title, *x)
if len(sys.argv) > 3:
    with open(sys.argv[3], "w", encoding="utf8") as f:
        json.dump(dict(miss=miss, extra=extra), f, ensure_ascii=False)
sys.exit(1 if any(miss.values()) or any(extra.values()) else 0)
