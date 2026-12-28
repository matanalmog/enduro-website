"""שלב 1: קריאת קובץ OSM (pbf) ושמירת דרכים, שבילים מסומנים, שמורות, שטחים צבאיים וגבולות לקובץ ביניים.

python extract.py <region.osm.pbf> <out.pkl>
"""
import pickle
import sys
import time
from collections import defaultdict

import osmium
from osmium.filter import KeyFilter
from osmium.osm import NODE, RELATION, WAY

T0 = time.time()
log = lambda *a: print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)

SKIP_HIGHWAY = {
    "motorway", "motorway_link", "trunk", "trunk_link", "construction", "proposed", "planned", "corridor",
    "raceway", "platform", "bus_guideway", "busway", "abandoned", "razed", "elevator", "rest_area", "services",
}
KEEP_TAGS = (
    "highway", "access", "foot", "surface", "tracktype", "sac_scale", "trail_visibility", "service", "sidewalk",
    "bridge", "tunnel", "name", "area", "footway", "indoor", "ford", "military", "smoothness",
    "colour", "osmc:symbol", "layer", "crossing", "crossing:markings", "assisted_trail", "ladder", "rungs", "safety_rope",
)
# גבולות מינהליים שהבנייה צריכה (מזהי OSM), לפי אזור. ראו regions.py
from regions import REGIONS  # noqa: E402

ADMIN_IDS = {i for r in REGIONS.values() for i in r["include"] + r["exclude"]}


def line_kind(t):
    """קו שאסור לחצות סתם כך: כביש מהיר, מסילה, גדר, נהר. אחרת None. primary ו-secondary: מותר, אבל סופרים ומזהירים."""
    hw = t.get("highway")
    if hw in ("motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link"):
        return hw.replace("_link", "")
    if t.get("railway") in ("rail", "light_rail", "narrow_gauge"):
        return "rail"
    if t.get("waterway") in ("river", "canal") and t.get("intermittent") != "yes" and t.get("seasonal") in (None, "no"):
        return "river"
    if t.get("barrier") in ("fence", "wall", "city_wall") and hw is None:
        return "fence"
    if t.get("natural") == "cliff":
        return "cliff"
    return None


def is_flat(t):
    return t.get("bridge") not in (None, "no") or t.get("tunnel") not in (None, "no")


GATES = {"gate", "lift_gate", "swing_gate", "sliding_gate", "kissing_gate", "wicket_gate", "hampshire_gate", "stile", "entrance",
         "cattle_grid", "bollard", "cycle_barrier", "turnstile", "full-height_turnstile", "sally_port", "bump_gate", "yes"}


def crossing_ok(t):
    """מעבר חציה מסומן או מפלס רכבת. מעבר שתויג unmarked לא נחשב, וגם לא רמזור שהמפה לא אומרת שיש בו מעבר להולכי רגל."""
    c = t.get("crossing")
    if c in ("no", "unmarked", "unknown") or t.get("crossing:markings") == "no" and c != "traffic_signals":
        return False
    return c is not None or t.get("highway") == "crossing" or t.get("railway") in ("level_crossing", "crossing")


def is_water(t):
    """אגם או מאגר קבועים."""
    return (t.get("natural") == "water" or t.get("landuse") == "reservoir") and t.get("intermittent") != "yes" and t.get("seasonal") in (None, "no")


def is_pit(t):
    """מחצבה או מטמנה פעילה: מקום מסוכן לרץ, גם אם עוברת בו דרך."""
    return t.get("landuse") in ("quarry", "landfill") and t.get("disused") != "yes" and t.get("abandoned") != "yes"


MILITARY_POINTS = {"checkpoint", "bunker", "trench"}  # מבנים בודדים, הרבה מהם אתרי מורשת פתוחים


def zone_kind(t):
    """שטח שאסור לתכנן בו: military, mines, pit, closed. אחרת None. גם build.py משתמש בזה."""
    if t.get("hazard") in ("minefield", "mines") or t.get("landuse") == "minefield" or t.get("military") == "minefield":
        return "mines"
    if t.get("landuse") == "military" or t.get("boundary") == "military" or ("military" in t and t["military"] not in MILITARY_POINTS):
        return "military"
    if is_pit(t):
        return "pit"
    closed = t.get("access") in ("no", "private", "military") and t.get("foot") not in ("yes", "designated", "permissive")
    # חניה, בניין או דרך פרטיים הם לא שטח שחוסם מעבר לידו
    if closed and "highway" not in t and "building" not in t and t.get("amenity") != "parking" and t.get("boundary") != "administrative":
        return "closed"
    return None


def is_area_tags(t):
    return (
        zone_kind(t) is not None
        or is_water(t)
        or t.get("boundary") in ("protected_area", "national_park")
        or t.get("leisure") == "nature_reserve"
    )


def main(src, dst):
    routes, area_rels = [], []
    need_ways = set()
    for r in osmium.FileProcessor(src, RELATION).with_filter(KeyFilter("route", "boundary", "landuse", "military", "leisure", "access", "hazard", "natural")):
        t = dict(r.tags)
        if t.get("route") in ("hiking", "foot") and t.get("type") != "superroute":
            ways = [m.ref for m in r.members if m.type == "w"]
            routes.append((r.id, {k: t.get(k) for k in ("name", "colour", "osmc:symbol", "network", "route")}, ways))
        elif r.id in ADMIN_IDS or is_area_tags(t):
            ways = [(m.ref, m.role) for m in r.members if m.type == "w"]
            area_rels.append((r.id, t, ways))
            need_ways.update(w for w, _ in ways)
    log("relations", len(routes), "routes,", len(area_rels), "areas")

    highways, area_ways, rel_geoms, lines = [], [], {}, []
    for w in osmium.FileProcessor(src, NODE | WAY).with_locations().with_filter(osmium.filter.EntityFilter(WAY)):
        t = w.tags
        hw = t.get("highway")
        is_hw = hw is not None and hw not in SKIP_HIGHWAY
        is_need = w.id in need_ways
        is_area = w.is_closed() and is_area_tags(t)
        line = line_kind(t)
        if not (is_hw or is_need or is_area or line):
            continue
        refs, xy = [], []
        for n in w.nodes:
            if n.location.valid():
                refs.append(n.ref)
                xy.append((n.x, n.y))  # יחידות של 1e-7 מעלה
        if len(refs) < 2:
            continue
        if is_hw:
            highways.append((w.id, {k: t[k] for k in KEEP_TAGS if k in t}, refs, xy))
        if line:
            lines.append((line, is_flat(t), t.get("layer"), refs, xy))
        if is_need:
            rel_geoms[w.id] = xy
        if is_area and len(refs) > 3:
            area_ways.append((w.id, dict(t), xy))
    log("ways", len(highways), "highways,", len(area_ways), "areas,", len(lines), "lines")

    barriers, crossings, gates, fords = {}, {}, set(), set()
    for n in osmium.FileProcessor(src, NODE).with_filter(KeyFilter("barrier", "highway", "railway", "crossing", "ford", "entrance")):
        t = n.tags
        b, access, foot = t.get("barrier"), t.get("access"), t.get("foot")
        walk = foot in ("yes", "designated", "permissive")
        if b:
            # שער נעול או פרטי, או גדר בלי שער
            if foot in ("no", "private") or not walk and (
                access in ("no", "private", "military", "customers", "permit") or t.get("locked") == "yes"
                or b in ("fence", "wall", "border_control", "ditch")
            ):
                barriers[n.id] = b
            elif b in GATES:
                gates.add(n.id)
        elif "entrance" in t:
            gates.add(n.id)
        if t.get("highway") in ("crossing", "traffic_signals") or t.get("railway") in ("level_crossing", "crossing") or "crossing" in t:
            crossings[n.id] = crossing_ok(t)
        if t.get("ford") not in (None, "no"):
            fords.add(n.id)
    log("closed barriers", len(barriers), "gates", len(gates), "crossings", len(crossings))

    with open(dst, "wb") as f:
        pickle.dump(dict(routes=routes, area_rels=area_rels, rel_geoms=rel_geoms, area_ways=area_ways,
                         highways=highways, barriers=barriers, crossings=crossings, gates=gates,
                         fords=fords, lines=lines), f, protocol=5)
    log("saved")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
