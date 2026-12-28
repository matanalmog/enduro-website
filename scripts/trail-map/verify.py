"""בדיקה עצמאית של המסלולים מול קובץ המפה הגולמי, בלי להשתמש בקוד הבנייה.

python verify.py <region.osm.pbf> <routes.json>     (routes.json נוצר ב-test.ts)

מחפש: חציית כביש מהיר (motorway, trunk) או מסילה בלי מעבר מסומן, חציית גדר או נהר, כניסה לשטח צבאי, למחצבה או לשטח סגור.
חצייה נבדקת בשתי דרכים: צומת משותף עד 3 מטר מהקו, וחצייה של הקווים עצמם.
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
src, routes_file = sys.argv[1:3]
KX, KY = 111320 * math.cos(math.radians(31.8)), 110900
WALK = ("yes", "designated", "permissive")
yes = lambda t, k: t.get(k) not in (None, "no")

routes = []
for c in json.load(open(routes_file, encoding="utf8")):
    for i, r in enumerate(c["routes"]):
        routes.append((f'{c["name"]} {c["km"]} {c["shape"]} {c["climb"]} #{i + 1}', shapely.LineString(np.array(r["line"]) * (KX, KY)), r))
print(len(routes), "routes")

# ---------- קריאת המפה ----------
okcross, gates, gate_pts = {}, set(), []
for n in osmium.FileProcessor(src, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("highway", "railway", "crossing", "barrier", "entrance", "ford")):
    t = n.tags
    c = t.get("crossing")
    if c is not None or t.get("highway") in ("crossing", "traffic_signals") or t.get("railway") in ("level_crossing", "crossing"):
        okcross[n.id] = c not in ("no", "unmarked", "unknown")
    locked = t.get("access") in ("no", "private", "military") or t.get("locked") == "yes"
    if "barrier" in t and t["barrier"] not in ("fence", "wall", "ditch") and (not locked or t.get("foot") in WALK) or "entrance" in t or yes(t, "ford"):
        gates.add(n.id)
        gate_pts.append((n.lon * KX, n.lat * KY))

lines, over, zones = defaultdict(list), [], []
for w in osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    t = w.tags
    hw = t.get("highway")
    kind = None
    if hw in ("motorway", "motorway_link", "trunk", "trunk_link"):
        kind = hw.split("_")[0]
    elif t.get("railway") in ("rail", "light_rail"):
        kind = "rail"
    elif t.get("waterway") == "river" and t.get("intermittent") != "yes" and not yes(t, "seasonal"):
        kind = "river"
    elif t.get("barrier") in ("fence", "wall") and hw is None:
        kind = "fence"
    bridge = yes(t, "bridge") or yes(t, "tunnel") or (hw and t.get("layer") not in (None, "0")) or (hw and yes(t, "ford"))
    zone = w.is_closed() and hw is None and (
        t.get("landuse") in ("military", "quarry", "landfill") and t.get("disused") != "yes"
        or t.get("military") in ("training_area", "range", "danger_area", "base", "barracks", "airfield", "naval_base", "minefield"))
    if not (kind and not bridge) and not (hw and bridge) and not zone:
        continue
    nodes = [(n.ref, n.lon * KX, n.lat * KY) for n in w.nodes if n.location.valid()]
    if len(nodes) < 2:
        continue
    xy = [(x, y) for _, x, y in nodes]
    if zone and len(xy) > 3:
        zones.append(shapely.make_valid(shapely.Polygon(xy)))
    elif kind and not bridge:
        lines[kind].append((nodes, shapely.LineString(xy)))
    elif hw and bridge:
        over.append(shapely.LineString(xy))
print({k: len(v) for k, v in lines.items()}, "zones", len(zones), "bridges", len(over))

# ---------- בדיקה ----------
def sides(line, p, wall, good):
    """האם המסלול באמת עובר מצד לצד. שביל שרץ צמוד למסילה יכול לגעת בה בגלל עיגול של מטר, וזו לא חצייה."""
    at = line.project(p)
    for r in (12, 30):
        a, b = line.interpolate(max(0, at - r)), line.interpolate(min(line.length, at + r))
        if good.distance(p) < r:  # עברו לצד השני במעבר המסומן הסמוך
            continue
        if min(a.distance(wall), b.distance(wall)) > 2.5 and shapely.LineString([a, b]).intersects(wall):
            return True
    return False


bridges = STRtree(over)
gtree = STRtree(shapely.points(gate_pts))
okpts = {}
found = Counter()
bad_routes = defaultdict(set)
where = defaultdict(dict)
for kind, items in lines.items():
    tree = STRtree([g for _, g in items])
    nodes = {r: (x, y) for ns, _ in items for r, x, y in ns}
    refs = list(nodes)
    ptree = STRtree(shapely.points([nodes[r] for r in refs]))
    allow = okcross if kind in ("motorway", "trunk", "rail") else {r: True for r in gates}
    for rid, line, _ in routes:
        near = [refs[i] for i in ptree.query(line, predicate="dwithin", distance=3)]
        good = shapely.MultiPoint([nodes[r] for r in near if allow.get(r)] or [(0, 0)])
        spots = []
        if kind in ("motorway", "trunk", "rail"):
            # צומת משותף: אותה בדיקת צדדים, מול כל הדרכים שעוברות בו
            for r in near:
                if not allow.get(r):
                    p = shapely.Point(nodes[r])
                    if any(sides(line, p, items[i][1], good) for i in tree.query(p, predicate="dwithin", distance=0.5)):
                        spots.append(p)
        for i in tree.query(line, predicate="intersects"):
            for p in shapely.get_parts(shapely.intersection(line, items[i][1])):
                # קצה של גדר קצרה: עוקפים אותה, לא עוברים דרכה
                if kind == "fence" and p.distance(items[i][1].boundary) < 1:
                    continue
                if p.geom_type == "Point" and sides(line, p, items[i][1], good):
                    spots.append(p)
        for p in spots:
            # מותר: יש מעבר מסומן בדיוק שם, או שאחת הדרכים שם היא גשר, מנהרה או מפלס אחר
            if good.distance(p) < 12 or kind in ("fence", "river") and len(gtree.query(p, predicate="dwithin", distance=25)) or len(bridges.query(p, predicate="dwithin", distance=6)):
                continue
            found[kind] += 1
            bad_routes[kind].add(rid)
            where[kind][(round(p.y / KY, 5), round(p.x / KX, 5))] = rid
ztree = STRtree(zones)
for rid, line, _ in routes:
    m = sum(shapely.intersection(line, zones[i]).length for i in ztree.query(line, predicate="intersects"))
    if m > 3:
        found["zone"] += 1
        bad_routes["zone"].add(rid)
        where["zone"][rid] = round(m)
for k in ("motorway", "trunk", "rail", "river", "fence", "zone"):
    print(f"{k}: {len(bad_routes[k])} מסלולים, {len(where[k])} מקומות")
    for spot, rid in list(where[k].items())[:12]:
        print("   ", spot, rid)
sys.exit(1 if any(bad_routes[k] for k in ("motorway", "trunk", "rail", "zone")) else 0)
