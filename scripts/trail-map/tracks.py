"""קבצי GPX מבחוץ, לפני שהם נוגעים בשאר הקוד: קו, גובה מהמפה שלנו, ולאורכו הסיבה שבגללה אסור לתכנן שם.

python -I tracks.py <region> <region.osm.pbf> <WORK/xx.pkl> <WORK/dem> <WORK/tracks/<אתר>> <out.json>

הקובץ הוא נתונים מבחוץ. לוקחים ממנו רק קואורדינטות: אין מפענח XML, ולכן אין ישויות ואין DTD, והשעות, הדופק, השם והתיאור נשארים בחוץ.
הגובה שבקובץ לא נקרא. קבצי המקור לא נכנסים לריפו. הפלט באותו מבנה של routes.py, ונקרא ב-library.ts.
base: אותן סיבות בלי שטח צבאי, יהודה ושומרון וגבול. משמש למסלולים שמציגים שלמים, עם אזהרה (site.marked).
zones: קווי המתאר של שטחי האימונים (fire), רצועת הגבול (strip) ויהודה ושומרון (js) סביב המסלולים.
קובץ שנכנס לשטח A עוצר את ההרצה: אותו לא מציגים בכלל.
"""
import json
import os
import pickle
import re
import sys

import numpy as np
import osmium
import shapely
from osmium.filter import EntityFilter
from osmium.osm import AREA, NODE, WAY

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I לא מוסיף את התיקייה לבד
from build import BAD_SAC, DEAD_SEA_FLOOR, EXCLUDE_MARGIN, Dem, areas, classify, rel_polygon
from regions import REGIONS
from routes import WHY

MAX_BYTES = 8_000_000
MAX_KM = 200
AREAS = {3791783: "A", 3791784: "B"}  # הגבולות לפי OpenStreetMap, לא מקור רשמי
FIRE = ("training_area", "range", "danger_area")
STEP = 20.0  # מטר. נקודה לפחות בכל מרחק כזה, כדי שהגובה והסיבות יהיו צפופים
ON_WAY = 20.0  # מטר. עד כאן הקו שייך לדרך שבמפה
POINT = re.compile(r"<(?:trkpt|rtept)\b([^>]*)>")
ATTR = {k: re.compile(rf"""\b{k}\s*=\s*["'](-?\d{{1,3}}(?:\.\d+)?)["']""") for k in ("lat", "lon")}


def read(path):
    if os.path.getsize(path) > MAX_BYTES:
        raise ValueError("too big")
    with open(path, encoding="utf8", errors="strict") as f:
        s = f.read()
    if "<!DOCTYPE" in s or "<!ENTITY" in s:
        raise ValueError("doctype")
    out = []
    for a in POINT.findall(s):
        lat, lon = ATTR["lat"].search(a), ATTR["lon"].search(a)
        if not lat or not lon:
            raise ValueError("bad point")
        p = (float(lon[1]), float(lat[1]))
        if not out or p != out[-1]:
            out.append(p)
    if len(out) < 2:
        raise ValueError("no track")
    return np.array(out)


def rings(poly, tol):
    """טבעות [lon, lat, ...]. נקודה בפנים אם היא בתוך מספר אי זוגי של טבעות."""
    return [[round(v, 5) for p in r.coords for v in p] for g in shapely.get_parts(poly.simplify(tol)) if g.geom_type == "Polygon" for r in (g.exterior, *g.interiors)]


def palestinian_areas(pbf):
    wkb = osmium.geom.WKBFactory()
    ids = osmium.filter.IdFilter(list(AREAS))
    out = {AREAS[o.orig_id()]: shapely.from_wkb(wkb.create_multipolygon(o)) for o in osmium.FileProcessor(pbf).with_areas(ids).with_filter(EntityFilter(AREA))
           if not o.from_way() and o.orig_id() in AREAS}
    if set(out) != set(AREAS.values()):
        raise ValueError("אין במפה גבולות של שטח A ו-B, ואי אפשר לבדוק")
    return out


def outlines(d, rid, allowed, supported, whole):
    """קווי המתאר סביב המסלולים (whole): שטחי אימונים, רצועת הגבול, יהודה ושומרון."""
    js = areas(d, REGIONS[rid + "-open"])[1].difference(supported)
    strip = supported.difference(allowed).difference(js.buffer(EXCLUDE_MARGIN * 1.01))
    fire = [np.array(xy) / 1e7 for _, t, xy in d["area_ways"] if len(xy) > 3 and t.get("military") in FIRE]
    fire = shapely.union_all([shapely.make_valid(shapely.Polygon(p)) for p in fire] + [shapely.make_valid(rel_polygon(d, g)) for _, t, g in d["area_rels"] if t.get("military") in FIRE])
    return {k: rings(g.intersection(whole), tol) for k, g, tol in (("fire", fire, 0.00005), ("strip", strip, 0.0003), ("js", js, 0.0001))}


def is_park(t):
    return (t.get("name") or "").startswith(("שמורת", "גן לאומי"))


def scale(lat):
    return np.array([111320 * np.cos(np.radians(lat)), 110900.0])


def main(rid, pbf, pkl, dem_dir, folder, dst):
    tracks = {}
    for name in sorted(os.listdir(folder), key=lambda n: (len(n), n)):
        if not name.endswith(".gpx"):
            continue
        p = read(os.path.join(folder, name))
        k = scale(p[0, 1])
        seg = np.hypot(*(np.diff(p, axis=0) * k).T)
        s = np.r_[0, np.cumsum(seg)]
        if s[-1] > MAX_KM * 1000:
            raise ValueError(name)
        at = np.union1d(s, np.arange(0, s[-1], STEP))
        tracks[name[:-4]] = (np.c_[np.interp(at, s, p[:, 0]), np.interp(at, s, p[:, 1])], s[-1], k)
    print(len(tracks), "tracks", flush=True)

    # הדרכים שליד הקווים
    boxes = shapely.STRtree([shapely.box(*t.min(0), *t.max(0)).buffer(0.002) for t, _, _ in tracks.values()])
    ways = []
    for w in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(EntityFilter(WAY)):
        if "highway" not in w.tags:
            continue
        xy = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(xy) > 1 and len(boxes.query(shapely.LineString(xy), predicate="intersects")):
            t = dict(w.tags)
            ways.append((shapely.LineString(xy), "" if classify(t) is not None else "motorway" if t["highway"].startswith(("motorway", "trunk")) else "scramble" if t.get("sac_scale") in BAD_SAC else "access"))
    tree = shapely.STRtree([w[0] for w in ways])

    with open(pkl, "rb") as f:
        d = pickle.load(f)
    region = REGIONS[rid]
    allowed, supported, zones, water, _, _ = areas(d, region)
    whole = shapely.union_all([shapely.box(*t.min(0), *t.max(0)).buffer(0.01) for t, _, _ in tracks.values()])
    shown = outlines(d, rid, allowed, supported, whole)
    ab = palestinian_areas(pbf)
    for name, (xy, _, k) in tracks.items():
        m = lambda g: shapely.transform(g, lambda a: a * k)
        far = {a: shapely.distance(m(g), m(shapely.LineString(xy))) for a, g in ab.items()}
        if min(far.values()) < 5000:
            print(name, {a: f"{v:.0f} m" for a, v in far.items()}, flush=True)
        if far["A"] == 0:
            raise SystemExit(f"{name}: נכנס לשטח A")
    by = {k: shapely.union_all([p for z, p in zones if z == k]) for k in ("mines", "military", "pit", "closed")}
    by["water"] = shapely.union_all(water)
    for g in (allowed, *by.values()):
        shapely.prepare(g)
    # בשמורת טבע ובגן לאומי הולכים רק בשבילים מסומנים (רשות הטבע והגנים), ולכן קטע בלי שביל במפה נחתך שם
    parks = [(np.array(xy) / 1e7) for _, t, xy in d["area_ways"] if len(xy) > 3 and is_park(t)]
    park = shapely.union_all([shapely.make_valid(shapely.Polygon(p)) for p in parks] + [shapely.make_valid(rel_polygon(d, g)) for _, t, g in d["area_rels"] if is_park(t)])
    shapely.prepare(park)
    # מה שאסור לחצות מחוץ לדרך
    bars = [(k, shapely.LineString(np.array(xy) / 1e7)) for k, flat, _, _, xy in d["lines"] if not flat and len(xy) > 1 and k in ("motorway", "trunk", "rail", "fence", "river")]
    btree = shapely.STRtree([b[1] for b in bars])
    del d
    dem = Dem(dem_dir, region["dem_lat"], region["dem_lon"])

    out = []
    for name, (xy, length, k) in tracks.items():
        seg = shapely.linestrings(np.stack([xy[:-1], xy[1:]], axis=1))
        why = np.zeros(len(seg), dtype=int)
        m = lambda g: shapely.transform(g, lambda a: a * k)
        for i, s in enumerate(seg):
            mid = m(shapely.Point((xy[i] + xy[i + 1]) / 2))
            near = [(m(ways[j][0]).distance(mid), ways[j][1]) for j in tree.query(shapely.Point((xy[i] + xy[i + 1]) / 2).buffer(ON_WAY / 90000))]
            near = [(dist, x) for dist, x in near if dist <= ON_WAY]
            if any(not x for _, x in near):
                continue
            if near:
                why[i] = WHY.index(min(near)[1])
                continue
            hit = {bars[j][0] for j in btree.query(s, predicate="intersects")}
            b = min(hit, key=("motorway", "trunk", "rail", "river", "fence").index) if hit else "none"
            why[i] = WHY.index("motorway" if b == "trunk" else b)
        off = why == WHY.index("none")
        why[off & shapely.intersects(park, seg)] = WHY.index("reserve")
        z = dem.sample(xy[:, 0], xy[:, 1])
        sink = off & (z[1:] < DEAD_SEA_FLOOR)  # בולענים, כמו ב-build.py
        for q in ("water", "closed", "pit", "mines"):
            why[shapely.intersects(by[q], seg)] = WHY.index(q)
        base = np.where(sink, WHY.index("pit"), why)
        why[shapely.intersects(by["military"], seg)] = WHY.index("military")
        why[~shapely.covers(allowed, seg)] = WHY.index("border")
        why[sink] = WHY.index("pit")
        out.append(dict(id=name, km=round(length / 1000, 2), xy=np.round(xy * 1e7).astype(int).tolist(),
                        z=[round(float(v), 1) for v in z], why=why.tolist(), base=base.tolist()))
    with open(dst, "w", encoding="utf8") as f:
        json.dump(dict(why=WHY, zones=shown, tracks=out), f, separators=(",", ":"))
    print("done", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:7])
