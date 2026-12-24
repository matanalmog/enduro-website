"""שלב 2: הכנת רשת הריצה לדפדפן: אריחים בינאריים קטנים, רשימת מקומות לחיפוש ומניפסט.

python build.py network <region> <il.pkl>
python build.py write <region> <il.pkl> <dem_dir> <out_dir>

פורמט האריח מתועד ב-README.md, והקורא נמצא ב-src/lib/trail/tiles.ts.
"""
import gc
import json
import math
import os
import pickle
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import date

import numpy as np
import rasterio
import shapely
from scipy.ndimage import gaussian_filter
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree

from extract import is_water, zone_kind
from regions import REGIONS

sys.stdout.reconfigure(encoding="utf8")
gc.disable()  # מיליוני רשימות קטנות: ניקוי הזיכרון האוטומטי רק מאט
T0 = time.time()
log = lambda *a: print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)

Q = 100  # OSM שומר ביחידות 1e-7 מעלה, אנחנו שומרים ב-1e-5 (כמטר)
TILE = 10000  # 0.1 מעלה ביחידות 1e-5
ELE_STEP = 40.0  # מטר בין דגימות גובה
BORDER_BUFFER_DEG = 0.0095  # כקילומטר: לא מתכננים צמוד לגבול מדינה
# מרווח ביטחון סביב שטח חסום, במעלות (0.0011 = לפחות 100 מטר לכל כיוון בקווי הרוחב של ישראל).
# שטח פרטי או סגור נחסם בלי מרווח: שביל שעובר לאורך הגדר הוא בדרך כלל חוקי.
ZONE_MARGIN = {"military": 0.0011, "mines": 0.0011, "pit": 0.00033, "closed": 0.0}
EXCLUDE_MARGIN = 0.0011

# סוגי דרך. הסדר חייב להתאים ל-src/lib/trail/tiles.ts
PATH, TRACK, PAVED, STREET, ROAD, BUSY, STEPS = range(7)
UNPAVED = {
    "unpaved", "ground", "dirt", "earth", "gravel", "fine_gravel", "sand", "compacted", "grass", "rock", "pebblestone",
    "mud", "stone", "rocks", "woodchips", "clay", "stepping_stones",
}
OK_FOOT = {"yes", "designated", "permissive", "official"}
BAD_ACCESS = {"no", "private", "military", "customers", "permit", "agricultural", "forestry", "delivery", "restricted"}
BAD_SAC = {"demanding_mountain_hiking", "alpine_hiking", "demanding_alpine_hiking", "difficult_alpine_hiking"}
# סוג החצייה בצומת, כפי שנשמר באריח. חייב להתאים ל-CROSS ב-src/lib/trail/tiles.ts
X_ROAD, X_ROAD_MARKED, X_MAJOR_MARKED, X_RAIL_MARKED = 1, 2, 3, 4
FLAT, TECH = 1, 2  # דגלי קטע: גשר או מנהרה, שביל מצוקי
DEAD_SEA_FLOOR = -400  # מטר. מתחת לזה, על הבוצה של חוף ים המלח, הבולענים נפוצים (נוהל רישוי בולענים, 2016)
COLOURS = {"none": 0, "red": 1, "blue": 2, "green": 3, "black": 4, "orange": 5, "other": 6}


def classify(t):
    """מחזיר את סוג הדרך, או None אם לא מתכננים עליה ריצה."""
    hw = t["highway"]
    foot, access = t.get("foot"), t.get("access")
    if "military" in t:
        return None
    if foot in ("no", "private", "use_sidepath", "customers", "permit"):
        return None
    if access in BAD_ACCESS and foot not in OK_FOOT:
        return None
    if t.get("sac_scale") in BAD_SAC or t.get("trail_visibility") in ("no", "horrible"):
        return None
    if t.get("indoor") == "yes" or t.get("area") == "yes":
        return None
    if t.get("service") in ("parking_aisle", "driveway", "drive-through", "emergency_access", "slipway"):
        return None
    s = t.get("surface", "")
    unpaved = s in UNPAVED
    paved = bool(s) and not unpaved
    if hw == "steps":
        return STEPS
    if hw in ("path", "bridleway"):
        return PAVED if paved else PATH
    if hw == "footway":
        return PATH if unpaved and "footway" not in t else PAVED
    if hw == "track":
        return PAVED if paved or t.get("tracktype") == "grade1" and not unpaved else TRACK
    if hw in ("cycleway", "pedestrian"):
        return TRACK if unpaved else PAVED
    if hw in ("residential", "living_street", "service", "unclassified", "road"):
        return TRACK if unpaved else STREET
    if hw in ("tertiary", "tertiary_link"):
        return ROAD
    if hw in ("secondary", "secondary_link", "primary", "primary_link"):
        return BUSY
    return None


def is_tech(t):
    """שביל שהמפה עצמה מסמנת כטכני: יתדות, סולם, כבל או הליכת הרים."""
    return t.get("sac_scale") == "mountain_hiking" or any(t.get(k) not in (None, "no") for k in ("assisted_trail", "ladder", "rungs", "safety_rope"))


def colour_of(tags):
    """צבע הסימון של שביל. מספיק שהשביל מסומן, גם אם הצבע לא מוכר לנו."""
    c = (tags.get("colour") or (tags.get("osmc:symbol") or "").split(":")[0] or "").lower()
    if c in COLOURS and c != "none":
        return COLOURS[c]
    m = re.search(r"red|blue|green|black|orange", tags.get("osmc:symbol") or "")
    return COLOURS[m.group(0)] if m else COLOURS["other"]


class Dem:
    """גובה מ-Copernicus GLO-30, אחרי החלקה קלה (הנתון כולל צמרות עצים ורעש)."""

    def __init__(self, folder, lats, lons):
        self.t = {}
        for la in lats:
            for lo in lons:
                p = os.path.join(folder, f"Copernicus_DSM_COG_10_N{la:02d}_00_E{lo:03d}_00_DEM.tif")
                if os.path.exists(p) and os.path.getsize(p) > 10000:
                    with rasterio.open(p) as r:
                        self.t[(la, lo)] = np.pad(gaussian_filter(r.read(1), 1.0), 1, mode="edge")

    def sample(self, lon, lat):
        out = np.zeros(len(lon), dtype=np.float32)
        fl, fo = np.floor(lat).astype(int), np.floor(lon).astype(int)
        for (la, lo), a in self.t.items():
            m = (fl == la) & (fo == lo)
            if not m.any():
                continue
            n = a.shape[0] - 2
            r = (la + 1 - lat[m]) * n + 1  # מרכז הפיקסל הראשון יושב על קו הרוחב השלם
            c = (lon[m] - lo) * n + 1
            r0, c0 = np.clip(r.astype(int), 0, n), np.clip(c.astype(int), 0, n)
            fr, fc = r - r0, c - c0
            out[m] = (a[r0, c0] * (1 - fr) * (1 - fc) + a[r0, c0 + 1] * (1 - fr) * fc
                      + a[r0 + 1, c0] * fr * (1 - fc) + a[r0 + 1, c0 + 1] * fr * fc)
        return out


def rel_polygon(d, ways):
    def poly(roles):
        ls = [shapely.LineString(np.array(d["rel_geoms"][w]) / 1e7) for w, r in ways
              if r in roles and len(d["rel_geoms"].get(w, ())) > 1]
        return unary_union(list(polygonize(unary_union(ls)))) if ls else shapely.Polygon()
    inner = poly({"inner"})
    outer = poly({"outer", ""})
    return outer.difference(inner) if not inner.is_empty else outer


def rings(poly):
    """קווי המתאר של השטח הנתמך, בדיוק של כ-50 מטר, לבדיקת נקודת ההתחלה בדפדפן."""
    out = []
    for g in shapely.get_parts(poly.simplify(0.0005)):
        for r in [g.exterior, *g.interiors]:
            if shapely.Polygon(r).area > 1e-6:
                out.append([round(v, 4) for p in r.coords for v in p])
    return out


def samples_for(length):
    """מספר המרווחים בין דגימות הגובה. חייב להתאים בדיוק ל-Math.round ב-tiles.ts, ולכן לא round של פייתון."""
    return np.maximum(1, np.floor(np.asarray(length) / ELE_STEP + 0.5)).astype(int)


def varint(buf, n):
    while n > 127:
        buf.append(n & 127 | 128)
        n >>= 7
    buf.append(n)


def zz(buf, n):
    varint(buf, n * 2 if n >= 0 else -n * 2 - 1)


def areas(d, region):
    """גבולות, שטחים חסומים ושמורות. גם routes.py משתמש בזה, כדי לומר למה מסלול נחתך."""
    admin = {i: rel_polygon(d, w) for i, t, w in d["area_rels"] if t.get("boundary") == "administrative"}
    inc = unary_union([admin[i] for i in region["include"]])
    exc = unary_union([admin[i] for i in region["exclude"]])
    supported = inc.difference(exc)  # רק מכאן אפשר לצאת. ההתחלה נבדקת מולו בדפדפן
    allowed = supported.difference(exc.buffer(EXCLUDE_MARGIN))
    # מתרחקים מגבולות מדינה, אבל לא מהקו שבין ישראל לשטחי יהודה ושומרון (שם פשוט לא חוצים)
    judea = unary_union([admin[i] for i in region["exclude"] if i != 1473938])
    outer = unary_union([supported, judea]).buffer(0.0005)
    border = outer.exterior if outer.geom_type == "Polygon" else unary_union([g.exterior for g in outer.geoms])
    if not region.get("open"):
        allowed = allowed.difference(border.simplify(0.0003).buffer(BORDER_BUFFER_DEG))
    shapely.prepare(allowed)

    zones, reserves, water = [], [], []
    count = Counter()
    for kind, items in (("way", d["area_ways"]), ("rel", d["area_rels"])):
        for i, t, g in items:
            if t.get("boundary") == "administrative":
                continue
            p = shapely.Polygon(np.array(g) / 1e7) if kind == "way" and len(g) > 3 else rel_polygon(d, g) if kind == "rel" else None
            if p is None or p.is_empty:
                continue
            p = shapely.make_valid(p)
            z = zone_kind(t)
            if z == "military" and region.get("open"):
                continue
            if z:
                zones.append((z, p.buffer(ZONE_MARGIN[z], quad_segs=3)))
                count[z] += 1
            elif is_water(t):
                if p.area * 1.05e10 > 1500:  # מטר רבוע. בריכות נוי לא מעניינות
                    water.append(p.buffer(-0.00004))
            elif t.get("boundary") in ("protected_area", "national_park") or t.get("leisure") == "nature_reserve":
                name = t.get("name:he") or t.get("name")
                if name and re.search(r"[א-ת]", name) and p.area * 10500 > 0.05:
                    reserves.append((name.strip(), p))
    return allowed, supported, zones, [p for p in water if not p.is_empty], reserves, count


def network(region_id, src, cache):
    """שלב א: סינון הדרכים ובניית הקטעים. נשמר לקובץ ביניים כדי שאפשר יהיה להריץ שוב רק את הכתיבה."""
    region = REGIONS[region_id]
    with open(src, "rb") as f:
        d = pickle.load(f)
    log("loaded")

    # ---------- גבולות, שטחים צבאיים ושמורות ----------
    allowed, supported, zones, water, reserves, count = areas(d, region)
    zones = [p for _, p in zones]
    blocked = unary_union(zones + water)
    # שטח אחד: מה שמותר, פחות מה שחסום. קטע נשאר רק אם כולו בפנים
    free = allowed.difference(blocked)
    shapely.prepare(free)
    log("blocked areas", dict(count), "|", len(reserves), "reserves")

    marked = {}
    for _, t, ways in d["routes"]:
        c = colour_of(t)
        for w in ways:
            if marked.get(w, 9) > c:
                marked[w] = c
    on_way = 0
    for wid, t, _, _ in d["highways"]:
        # בחלק מהשבילים הסימון רשום על השביל עצמו ולא על מסלול
        if wid not in marked and (t.get("osmc:symbol") or t.get("colour") in COLOURS) and t["highway"] in ("path", "track", "footway", "bridleway"):
            marked[wid] = colour_of(t)
            on_way += 1
    log("marked ways", len(marked), "of them tagged on the way", on_way)

    # ---------- סינון דרכים ----------
    ways = []
    mids = np.array([xy[len(xy) // 2] for _, _, _, xy in d["highways"]]) / 1e7
    pts = shapely.points(mids)
    in_ok = shapely.contains(allowed, pts)
    for k, (wid, t, refs, xy) in enumerate(d["highways"]):
        if not in_ok[k]:
            continue
        kind = classify(t)
        if kind is None:
            continue
        flat = FLAT if t.get("bridge") not in (None, "no") or t.get("tunnel") not in (None, "no") else 0
        ford = t.get("ford") not in (None, "no")
        ways.append((refs, xy, kind, marked.get(wid, 0), flat | (TECH if is_tech(t) else 0), t.get("layer") or "0", ford))
    log("ways kept", len(ways))
    d["highways"] = d["rel_geoms"] = d["routes"] = None

    # בודקים כל קו בין שתי נקודות סמוכות, ולא רק את הנקודות: קו ארוך יכול לחצות פינה של שטח חסום.
    # במנות, כדי לא להחזיק מיליוני צורות בזיכרון.
    lens = np.array([len(w[0]) for w in ways])
    starts = np.concatenate([[0], np.cumsum(lens)[:-1]])
    allxy = np.concatenate([np.array(w[1], dtype=np.int64) for w in ways]) / 1e7
    bad = np.zeros(len(allxy), dtype=bool)  # bad[i] = הקו מנקודה i לנקודה i+1 אסור
    ends = starts + lens - 1
    real = np.ones(len(allxy), dtype=bool)  # בלי הקו המדומה מסוף דרך לתחילת הבאה: הוא ארוך ומאט פי כמה
    real[ends] = False
    segs = np.flatnonzero(real)
    line = lambda i: shapely.linestrings(np.stack([allxy[i], allxy[i + 1]], axis=1))
    for k in range(0, len(segs), 200_000):
        i = segs[k:k + 200_000]
        bad[i] = ~shapely.covers(free, line(i))
    # גשר מעל אגם הוא בסדר, אבל שטח צבאי או גבול חוסמים גם גשר: את המים בודקים שוב רק לגשרים
    if water:
        dry = allowed.difference(unary_union(zones))
        shapely.prepare(dry)
        over = np.repeat(np.array([bool(w[4] & FLAT or w[6]) for w in ways]), lens)
        i = np.flatnonzero(over & bad)
        if len(i):
            bad[i] = ~shapely.covers(dry, line(i))
    log("segment tests done; bad", int(bad.sum()), "of", int((lens - 1).sum()))

    # ---------- קווים שאסור לחצות: כביש מהיר, מסילה, גדר, נהר ----------
    # יש שני מקרים. צומת משותף: עוברים רק אם יש בו מעבר מסומן, רמזור, מפלס, שער או מעברה.
    # חצייה גאומטרית בלי צומת משותף: המפה לא יודעת איך עוברים, ולכן חוסמים, אלא אם אחד מהם גשר, מנהרה או בגובה אחר.
    crossings, gates, fords = d["crossings"], d["gates"], d["fords"]
    onnode = defaultdict(set)
    KINDS = ["motorway", "trunk", "rail", "primary", "secondary", "fence", "river", "cliff"]
    lseg, lkind, llayer, lref = [], [], [], []
    for k, f, layer, refs, xy in d["lines"]:
        if f:
            continue
        onnode[k].update(refs)
        lseg.extend(zip(xy, xy[1:]))
        lref.extend(zip(refs, refs[1:]))
        lkind.extend([KINDS.index(k)] * (len(refs) - 1))
        llayer.extend([hash(layer or "0")] * (len(refs) - 1))
    d["lines"] = None
    lseg = np.array(lseg, dtype=np.int64)
    ltree = STRtree(shapely.linestrings(lseg / 1e7))
    walls = lseg[np.isin(lkind, [KINDS.index(k) for k in ("motorway", "trunk", "rail", "fence", "river")])]
    lkind, llayer, lref = np.array(lkind), np.array(llayer), np.array(lref, dtype=np.int64)
    del lseg
    per_way = lambda v: np.repeat(np.array(v), lens)
    allref = np.fromiter((r for w in ways for r in w[0]), dtype=np.int64, count=len(allxy))
    wflat, wlayer, wford = per_way([w[4] & FLAT for w in ways]), per_way([hash(w[5]) for w in ways]), per_way([w[6] for w in ways])
    isin = lambda s: np.isin(allref, np.fromiter(s, dtype=np.int64, count=len(s)))
    at_gate, at_ford = isin(gates), isin(fords)
    geo = Counter()
    tech = np.zeros(len(allxy), dtype=bool)
    segs = segs[~bad[segs]]
    for k0 in range(0, len(segs), 200_000):
        i = segs[k0:k0 + 200_000]
        a, b = ltree.query(line(i), predicate="intersects")
        i, k = i[a], lkind[b]
        tech[i[k == KINDS.index("cliff")]] = True
        r0, r1, l0, l1 = allref[i], allref[i + 1], lref[b, 0], lref[b, 1]
        ok = (k == KINDS.index("cliff")) | (r0 == l0) | (r0 == l1) | (r1 == l0) | (r1 == l1) | (wflat[i] > 0) | (wlayer[i] != llayer[b])
        ok |= (k == KINDS.index("fence")) & (at_gate[i] | at_gate[i + 1])
        ok |= (k == KINDS.index("river")) & (wford[i] | at_ford[i] | at_ford[i + 1])
        bad[i[~ok]] = True
        geo.update(KINDS[x] for x in k[~ok].tolist())
    log("blocked geometric crossings", dict(geo), "| cliff segments", int(tech.sum()))
    del allxy, ltree, allref, wflat, wlayer, wford, at_gate, at_ford, segs, real
    bad = bad.tolist()
    tech = tech.tolist()

    nodecut = Counter()
    def cut_here(r, ford, f):
        """האם אסור לעבור בצומת הזה."""
        if r in barriers:
            nodecut["closed gate"] += 1
            return True
        for k in ("motorway", "trunk", "rail"):
            if r in onnode[k] and not crossings.get(r):
                nodecut[k] += 1
                return True
        if r in onnode["fence"] and r not in gates and not f & FLAT:
            nodecut["fence"] += 1
            return True
        if r in onnode["river"] and not ford and r not in fords and not f & FLAT:
            nodecut["river"] += 1
            return True
        return False
    special = {}

    use = Counter()
    pieces = []
    barriers = d["barriers"]
    for w, (refs, xy, kind, col, flat, _, ford) in enumerate(ways):
        s0 = int(starts[w])
        b = bad[s0:s0 + int(lens[w])]
        tc = tech[s0:s0 + int(lens[w])]
        cur = []
        def flush():
            if len(cur) > 1:
                f = flat | (TECH if any(tc[i] for i in cur[:-1]) else 0)
                pieces.append(([refs[i] for i in cur], [xy[i] for i in cur], kind, col, f))
        for i, r in enumerate(refs):
            if cut_here(r, ford, flat):
                # הצומת עצמו לא נכנס לרשת, ולכן אי אפשר לעבור דרכו לצד השני
                flush(); cur = []
            else:
                cur.append(i)
                if r in onnode["motorway"] or r in onnode["trunk"]:
                    special[r] = X_MAJOR_MARKED
                elif r in onnode["rail"]:
                    special[r] = X_RAIL_MARKED
                elif kind != BUSY and (r in onnode["primary"] or r in onnode["secondary"]):
                    special[r] = X_ROAD_MARKED if crossings.get(r) else X_ROAD
            if b[i]:
                flush(); cur = []
        flush()
    log("cut at nodes", dict(nodecut), "| crossings kept", dict(Counter(special.values())))
    for refs, *_ in pieces:
        for r in refs:
            use[r] += 1 + (r in special)  # צומת חצייה הוא תמיד קצה של קטע
        use[refs[0]] += 1
        use[refs[-1]] += 1
    log("pieces", len(pieces))

    edges = []  # [a, b, xy, kind, colour, flat]
    for refs, xy, kind, col, flat in pieces:
        s = 0
        for i in range(1, len(refs)):
            if use[refs[i]] > 1:
                edges.append([refs[s], refs[i], xy[s:i + 1], kind, col, flat])
                s = i
    log("raw edges", len(edges))

    # ---------- ניקוי: רכיבים מנותקים, קצוות מתים קצרים בעיר, ואיחוד קטעים רציפים ----------
    def length(xy):
        kx = 111320e-7 * math.cos(math.radians(xy[0][1] / 1e7))
        return sum(math.hypot((q[0] - p[0]) * kx, (q[1] - p[1]) * 110900e-7) for p, q in zip(xy, xy[1:]))

    for e in edges:
        e.append(length(e[2]))
    parent = {}
    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for e in edges:
        ra, rb = find(e[0]), find(e[1])
        if ra != rb:
            parent[ra] = rb
    comp = Counter()
    for e in edges:
        comp[find(e[0])] += e[6]
    edges = [e for e in edges if comp[find(e[0])] > 6000]
    log("after components", len(edges))
    for _ in range(3):
        deg = Counter()
        for e in edges:
            deg[e[0]] += 1; deg[e[1]] += 1
        n0 = len(edges)
        edges = [e for e in edges if not ((deg[e[0]] == 1 or deg[e[1]] == 1) and (
            e[3] in (PAVED, STREET, STEPS, ROAD, BUSY) and e[6] < 150 or e[6] < 25))]
        if len(edges) == n0:
            break
    log("after stubs", len(edges))

    adj = defaultdict(list)
    for i, e in enumerate(edges):
        adj[e[0]].append(i); adj[e[1]].append(i)
    alive = [True] * len(edges)
    for n in list(adj):
        l = adj[n]
        if len(l) != 2 or l[0] == l[1] or n in special:
            continue
        i, j = l
        e, f = edges[i], edges[j]
        if e[3:6] != f[3:6] or e[6] + f[6] > 3000:
            continue
        if e[1] != n:
            e = [e[1], e[0], e[2][::-1], *e[3:]]
        if f[0] != n:
            f = [f[1], f[0], f[2][::-1], *f[3:]]
        if e[0] == f[1]:
            continue
        edges[i] = [e[0], f[1], e[2] + f[2][1:], *e[3:6], e[6] + f[6]]
        alive[j] = False
        adj[f[1]] = [i if x == j else x for x in adj[f[1]]]
        adj[n] = []
    edges = [e for e, a in zip(edges, alive) if a]
    km = Counter()
    for e in edges:
        km[(e[3], e[4] > 0)] += e[6] / 1000
    log("edges", len(edges), "km by kind/marked", {f"{k[0]}{'*' if k[1] else ''}": round(v) for k, v in sorted(km.items())})

    with open(cache, "wb") as f:
        pickle.dump(dict(edges=edges, reserves=reserves, allowed=allowed, supported=supported, special=special, walls=walls), f, protocol=5)
    log("network saved")


def write(region_id, src, cache, dem_dir, out):
    """שלב ב: גובה, שמורות, אריחים ומניפסט."""
    region = REGIONS[region_id]
    with open(cache, "rb") as f:
        d = pickle.load(f)
    edges, reserves, allowed, special = d["edges"], d["reserves"], d["allowed"], d["special"]
    shapely.prepare(allowed)
    log("network loaded", len(edges))

    # ---------- גובה ----------
    dem = Dem(dem_dir, region["dem_lat"], region["dem_lon"])
    # הכול על מערכים אחידים: לולאה על 600 אלף קטעים בנפרד לוקחת דקות
    npts = np.array([len(e[2]) for e in edges])
    p0 = np.concatenate([[0], np.cumsum(npts)])
    flat_xy = np.fromiter((v for e in edges for p in e[2] for v in p), dtype=np.float64, count=2 * p0[-1]).reshape(-1, 2) / 1e7
    owner = np.repeat(np.arange(len(edges)), npts)
    k = np.cos(np.radians(flat_xy[p0[:-1], 1]))[owner]
    step = np.zeros(len(flat_xy))
    step[1:] = np.hypot(np.diff(flat_xy[:, 0]) * 111320 * k[1:], np.diff(flat_xy[:, 1]) * 110900)
    step[p0[:-1]] = 1.0  # רווח בין קטע לקטע, כדי שהציר יישאר עולה
    cum = np.cumsum(step)
    begin, end = cum[p0[:-1]], cum[p0[1:] - 1]
    lens = np.maximum(1, np.floor(end - begin + 0.5)).astype(int)
    m = samples_for(lens)
    offs = np.concatenate([[0], np.cumsum(m + 1)])
    so = np.repeat(np.arange(len(edges)), m + 1)
    at = begin[so] + (end - begin)[so] * (np.arange(offs[-1]) - offs[so]) / m[so]
    ele = dem.sample(np.interp(at, cum, flat_xy[:, 0]), np.interp(at, cum, flat_xy[:, 1]))
    log("elevation samples", len(ele), "range", float(ele.min()), float(ele.max()))
    simple = shapely.simplify(shapely.linestrings(flat_xy * 1e5, indices=owner), 2.5)
    # קו מעוגל יכול "לקפוץ" לצד השני של מסילה או גדר שהשביל רק רץ לידה. במקרה כזה שומרים את הקו המקורי.
    raw = shapely.linestrings(flat_xy * 1e5, indices=owner)
    wtree = STRtree(shapely.linestrings(d["walls"] / 100))
    hit_s = np.stack(wtree.query(simple, predicate="intersects"))
    hit_r = np.stack(wtree.query(raw, predicate="intersects"))
    touchy = np.unique(np.setdiff1d(hit_s[0] * 10_000_000 + hit_s[1], hit_r[0] * 10_000_000 + hit_r[1]) // 10_000_000)
    simple[touchy] = shapely.simplify(raw[touchy], 0.3)
    log("kept exact line for", len(touchy), "edges")
    del raw, wtree
    sxy, sown = shapely.get_coordinates(simple, return_index=True)
    s0 = np.searchsorted(sown, np.arange(len(edges) + 1))
    sxy = np.floor(sxy + 0.5).astype(int).tolist()
    s0 = s0.tolist()
    zi = np.floor(ele + 0.5).astype(int).tolist()
    offs = offs.tolist()
    lens = lens.tolist()
    log("geometry ready")

    # ---------- שמורות ----------
    names = sorted({n for n, _ in reserves})
    nid = {n: i for i, n in enumerate(names)}
    rtree = STRtree([p for _, p in reserves])
    mp = shapely.points(flat_xy[p0[:-1] + npts // 2])
    eres = [0] * len(edges)
    best = {}
    for ei, ri in rtree.query(mp, predicate="intersects").T:
        ar = reserves[ri][1].area
        if ei not in best or ar < best[ei]:
            best[ei] = ar
            eres[ei] = nid[reserves[ri][0]] + 1

    # ---------- צמתים ----------
    node_xy, node_ele, taken = {}, {}, {}
    for i, e in enumerate(edges):
        z = zi[offs[i]:offs[i + 1]]
        for n, p, h in ((e[0], e[2][0], z[0]), (e[1], e[2][-1], z[-1])):
            if n in node_xy:
                continue
            q = (round(p[0] / Q), round(p[1] / Q))
            while taken.get(q, n) != n:  # שני צמתים שונים באותו מטר (גשר מעל דרך): מזיזים ביחידה
                q = (q[0] + 1, q[1])
            taken[q] = n
            node_xy[n] = q
            node_ele[n] = h

    # ---------- כתיבת אריחים ----------
    tiles = defaultdict(list)
    sunk = 0
    for i, e in enumerate(edges):
        if e[3] in (PATH, TRACK) and min(zi[offs[i]:offs[i + 1]]) < DEAD_SEA_FLOOR:
            sunk += 1
            continue
        x, y = node_xy[e[0]]
        tiles[(x // TILE, y // TILE)].append(i)
    log("dead sea shore trails dropped", sunk)
    tdir = os.path.join(out, region_id)
    os.makedirs(tdir, exist_ok=True)
    for f in os.listdir(tdir):
        if f.endswith(".bin"):
            os.remove(os.path.join(tdir, f))
    index, total = {}, 0
    for (tx, ty), ids in sorted(tiles.items()):
        ns = sorted({n for i in ids for n in edges[i][:2]}, key=lambda n: (node_xy[n][1] // 200, node_xy[n][0]))
        loc = {n: k for k, n in enumerate(ns)}
        res = sorted({eres[i] for i in ids if eres[i]})
        rloc = {r: k + 1 for k, r in enumerate(res)}
        ids.sort(key=lambda i: loc[edges[i][0]])
        b = bytearray(b"ETR2")
        varint(b, len(ns)); varint(b, len(ids)); varint(b, len(res))
        for r in res:
            s = names[r - 1].encode("utf8")
            varint(b, len(s)); b += s
        px, py, pz = tx * TILE, ty * TILE, 0
        for n in ns:
            x, y = node_xy[n]
            z = node_ele[n]
            zz(b, x - px); zz(b, y - py); zz(b, z - pz)
            px, py, pz = x, y, z
        pa = 0
        for i in ids:
            na, nb, xy, kind, col, flat, ln = edges[i]
            a, bb = loc[na], loc[nb]
            varint(b, a - pa); pa = a
            zz(b, bb - a)
            r = rloc.get(eres[i], 0)
            b.append(kind | col << 3 | (64 if r else 0) | (128 if flat & FLAT else 0))
            if r:
                varint(b, r)
            varint(b, lens[i])
            inner = sxy[s0[i] + 1:s0[i + 1] - 1]
            varint(b, len(inner))
            qx, qy = node_xy[na]
            for x, y in inner:
                zz(b, x - qx); zz(b, y - qy)
                qx, qy = x, y
            if not flat & FLAT:
                p = node_ele[na]
                for v in zi[offs[i] + 1:offs[i + 1] - 1]:
                    zz(b, v - p); p = v
        # שתי רשימות קצרות בסוף: צמתים שהם חציית כביש או מסילה, וקטעים מצוקיים
        xs = [(k, special[n]) for k, n in enumerate(ns) if n in special]
        varint(b, len(xs)); p = 0
        for k, c in xs:
            varint(b, k - p); b.append(c); p = k
        ts = [k for k, i in enumerate(ids) if edges[i][5] & TECH]
        varint(b, len(ts)); p = 0
        for k in ts:
            varint(b, k - p); p = k
        name = f"{tx}_{ty}"
        with open(os.path.join(tdir, name + ".bin"), "wb") as f:
            f.write(b)
        index[name] = len(b)
        total += len(b)
    log("tiles", len(index), "MB", round(total / 1e6, 2), "biggest KB", sorted(index.values())[-5:])

    # places.json, רשימת המקומות לחיפוש, נבנה בנפרד: places.py
    with open(os.path.join(tdir, "index.json"), "w", encoding="utf8") as f:
        json.dump({"region": region_id, "name": region["name"], "built": date.today().isoformat(),
                   "osmDate": date.fromtimestamp(os.path.getmtime(src)).isoformat(),
                   "tileSize": TILE, "bounds": [round(v, 4) for v in allowed.bounds],
                   "area": rings(d["supported"]),
                   "tiles": sorted(index)}, f, ensure_ascii=False, separators=(",", ":"))
    log("done")


if __name__ == "__main__":
    stage, rid, pkl = sys.argv[1:4]
    if stage == "network":
        network(rid, pkl, pkl + ".net")
    else:
        write(rid, pkl, pkl + ".net", *sys.argv[4:6])
