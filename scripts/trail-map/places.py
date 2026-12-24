"""רשימת המקומות לחיפוש בדף (places.json): יישובים, יערות, פארקים, שמורות, מבצרים, מעיינות, פסגות ושבילים עם שם.

python places.py <region> <region.osm.pbf> <WORK/xx.pkl.net> <public/trail-data>

רץ אחרי build.py. שורה: [שם, סוג, lon, lat, דירוג, "שמות נוספים מופרדים ב-|"].
דירוג 8 או 9 הוא יישוב שהמחולל לא עובד בו: 8 צמוד לגבול, 9 מחוץ לאזור. הדף מסביר זאת ולא אומר "לא נמצא".
יער או שביל הם שטח ולא נקודה, ולכן שומרים את המקום הקרוב למרכז שבו שביל פוגש כביש.
"""
import json
import os
import pickle
import re
import sys
import time

import numpy as np
import osmium
import shapely
from osmium.filter import EntityFilter, KeyFilter
from osmium.osm import NODE, RELATION, WAY

T0 = time.time()
log = lambda *a: print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)
HE = re.compile(r"[א-ת]")
RANK = {"city": 0, "town": 1, "village": 2, "forest": 3, "suburb": 5, "reserve": 3, "park": 3, "castle": 3, "stream": 4, "hamlet": 4, "peak": 4, "spring": 4,
        "trail": 4, "neighbourhood": 6, "small": 5, "viewpoint": 5, "picnic_site": 5, "camp_site": 5, "attraction": 6, "ruins": 6, "cave_entrance": 6,
        "locality": 6, "isolated_dwelling": 6, "parking": 7}
LABEL = {"small": "פארק", "forest": "יער", "park": "פארק", "reserve": "שמורה או גן", "stream": "נחל", "castle": "מבצר", "peak": "פסגה", "spring": "מעיין", "trail": "שביל מסומן",
         "attraction": "אתר", "ruins": "אתר עתיק", "viewpoint": "תצפית", "picnic_site": "חניון", "camp_site": "חניון לילה",
         "cave_entrance": "מערה", "parking": "חניה", "suburb": "שכונה", "neighbourhood": "שכונה"}
# מקומות שכולם מכירים בשם אחר מזה שבמפה: מזהה OSM -> סוג המקום (None: לפי התגיות) ושמות נוספים
KNOWN = {("n", 1655697380): ("park", ["רמת הנדיב"]), ("r", 4759745): (None, ["פארק הכרמל", "שמורת הכרמל"])}
MIN_STREAM = 0.02  # מעלות, כ-2 ק"מ. ערוץ קצר מזה לא נכנס לרשימה
SETTLED = ("city", "town", "village", "hamlet")
NAMES = ("name:he", "name", "alt_name", "alt_name:he", "old_name", "old_name:he", "official_name", "official_name:he", "short_name", "loc_name", "loc_name:he")
KEYS = KeyFilter("place", "natural", "tourism", "historic", "leisure", "amenity", "landuse", "boundary")
BIG = ("park", "reserve", "forest", "castle")


def kind_of(t, area):
    if t.get("place") in (*SETTLED, "suburb", "neighbourhood", "isolated_dwelling", "locality"):
        return t["place"]
    if t.get("historic") in ("castle", "fort", "fortress", "citadel"):
        return "castle"
    if t.get("natural") in ("peak", "spring", "cave_entrance"):
        return t["natural"]
    if t.get("leisure") == "nature_reserve" or t.get("boundary") in ("national_park", "protected_area"):
        return "reserve"
    if t.get("leisure") == "park" or t.get("landuse") == "recreation_ground":
        return "park"
    if t.get("landuse") == "forest" or t.get("natural") == "wood" or t.get("boundary") in ("forest", "forest_compartment"):
        return "forest" if area else None
    if t.get("tourism") in ("viewpoint", "picnic_site", "camp_site", "attraction"):
        return t["tourism"]
    if t.get("historic") in ("ruins", "archaeological_site"):
        return "ruins"
    return "parking" if t.get("amenity") == "parking" and not area else None


def names(t):
    out = []
    for k in NAMES:
        for n in (t.get(k) or "").split(";"):
            n = re.sub(r"\s+", " ", n).strip()
            if n and HE.search(n) and len(n) <= 45 and n not in out:
                out.append(n)
    return out


def main(rid, pbf, net, out):
    pts, areas, rels, need = [], [], [], {}
    streams = {}
    for r in osmium.FileProcessor(pbf, RELATION).with_filter(KeyFilter("route", *("boundary", "landuse", "leisure", "natural", "historic", "tourism"))):
        t = dict(r.tags)
        route = t.get("route") in ("hiking", "foot")
        k = "trail" if route else kind_of(t, True)
        n = names(t) if k else []
        n += KNOWN.get(("r", r.id), (0, []))[1]
        if n and t.get("boundary") != "administrative":
            w = [m.ref for m in r.members if m.type == "w" and m.role != "inner"]
            rels.append((n, k, w))
            need.update(dict.fromkeys(w))
    log("relations", len(rels))
    for w in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(EntityFilter(WAY)).with_filter(
            osmium.filter.KeyFilter("name", "name:he") if not need else _Either(need)):
        xy = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(xy) < 2:
            continue
        if w.id in need:
            need[w.id] = xy
        t = dict(w.tags)
        if t.get("waterway") in ("stream", "river", "wadi") and (n := names(t)):
            streams.setdefault(n[0], []).append(shapely.LineString(xy))
        if w.is_closed() and len(xy) > 3 and (k := kind_of(t, True)) and (n := names(t)):
            g = shapely.Polygon(xy)
            areas.append((n, "small" if k == "park" and shapely.area(g) < 5e-5 else k, g))  # גינה עירונית, עד חצי קמ"ר
    for n, k, w in rels:
        g = [need[i] for i in w if need[i]]
        if not g:
            continue
        lines = shapely.MultiLineString(g)
        poly = shapely.union_all(shapely.get_parts(shapely.polygonize([lines]))) if k != "trail" else None
        areas.append((n, k, poly if poly is not None and not poly.is_empty else lines))
    # נחל מחולק במפה להרבה קטעים עם אותו שם. שני נחלים באותו שם במקומות שונים נשארים נפרדים
    for n, ls in streams.items():
        near = shapely.get_parts(shapely.union_all(shapely.buffer(ls, 0.005, quad_segs=2)))
        for zone in near:
            m = shapely.MultiLineString([l for l in ls if shapely.intersects(zone, l)])
            if m.length > MIN_STREAM:
                areas.append(([n], "stream", m))
    log("areas", len(areas))
    for n in osmium.FileProcessor(pbf, NODE).with_filter(KEYS):
        t = dict(n.tags)
        k, more = KNOWN.get(("n", n.id), (None, []))
        k = k or kind_of(t, False)
        nm = names(t) if k else []
        nm += [m for m in more if m not in nm]
        if nm:
            pts.append((nm, k, n.location.lon, n.location.lat))
    log("nodes", len(pts))

    with open(net, "rb") as f:
        d = pickle.load(f)
    allowed = d["allowed"]
    shapely.prepare(allowed)
    # צמתים: כאלה ששביל עובר בהם, וכאלה ששביל פוגש בהם רחוב
    trail, road = {}, set()
    for e in d["edges"]:
        for v, p in ((e[0], e[2][0]), (e[1], e[2][-1])):
            if e[3] <= 1:
                trail[v] = p
            elif e[3] in (3, 4):
                road.add(v)
    del d["edges"]
    scale = 1e7 if abs(next(iter(trail.values()))[0]) > 1000 else 1
    ids = list(trail)
    P = shapely.points(np.array([trail[v] for v in ids], float) / scale)
    head = np.array([v in road for v in ids])
    heads, tree = shapely.STRtree(P[head]), shapely.STRtree(P)
    HP = P[head]

    def entry(g):
        c = g.centroid if g.geom_type != "MultiLineString" else shapely.line_interpolate_point(max(g.geoms, key=lambda x: x.length), 0.5, normalized=True)
        box = shapely.buffer(shapely.simplify(shapely.make_valid(g), 0.0003), 0.002 if g.geom_type != "MultiLineString" else 0.0004)
        for t, pool in ((heads, HP), (tree, P)):
            hit = t.query(box, predicate="contains")
            if len(hit):
                return pool[hit[np.argmin(shapely.distance(pool[hit], c))]]
        return None

    cand = [(n, k, x, y) for n, k, x, y in pts]
    for n, k, g in areas:
        if k in SETTLED or k in ("suburb", "neighbourhood", "isolated_dwelling", "locality"):
            continue  # ליישובים יש נקודה
        p = entry(g)
        if p is not None:
            cand.append((n, k, p.x, p.y))
        elif k in BIG and shapely.distance(allowed, g) < 0.15 and shapely.area(g) > 2e-5:
            c = g.representative_point()  # פארק או יער גדולים מחוץ לאזור: גם להם מגיע הסבר, ולא "לא נמצא"
            cand.append((n, k, c.x, c.y))
    ok = shapely.contains(allowed, shapely.points([(c[2], c[3]) for c in cand]))
    border = shapely.union_all([shapely.Polygon(p.exterior) for p in shapely.get_parts(d["supported"])])
    best = {}
    for (nm, k, x, y), o in sorted(zip(cand, ok), key=lambda c: (RANK[c[0][1]], not c[1])):
        rank, label = RANK[k], LABEL.get(k, "")
        if not o:
            if k not in SETTLED and k not in BIG:
                continue
            near = shapely.distance(border, shapely.Point(x, y)) < 0.03 and y > 32.9
            rank, label = (8, "צמוד לגבול") if near else (9, "מחוץ לאזור המחולל")
        near = [q for q in best.get(nm[0], []) if abs(q[2] - x) < 0.05 and abs(q[3] - y) < 0.05]
        if near:
            old = set(near[0][5].split("|")) if near[0][5] else set()
            near[0][5] = "|".join(sorted(old | set(nm[1:])))
            continue
        best.setdefault(nm[0], []).append([nm[0], label, round(x, 4), round(y, 4), rank, "|".join(nm[1:])])
    rows = [r if r[5] else r[:5] for v in best.values() for r in v]
    rows.sort(key=lambda r: r[4])
    path = os.path.join(out, rid, "places.json")
    with open(path, "w", encoding="utf8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    log("places", len(rows), "KB", os.path.getsize(path) // 1024)


class _Either:
    """דרך שחברה ביחס שצריך, או דרך עם שם. מסנן בפייתון, אחרי הסינון המהיר לסוג."""

    def __init__(self, need):
        self.need = need

    def way(self, w):
        return not (w.id in self.need or "name" in w.tags or "name:he" in w.tags)


if __name__ == "__main__":
    main(*sys.argv[1:5])
