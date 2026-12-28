"""שביל ישראל כולו, מהחרמון לאילת, מחולק ל-56 המקטעים המקובלים.

python israel.py <region> <region.osm.pbf> <WORK/xx.pkl> <WORK/dem> <out.json>

במפה השביל הוא קו רציף אחד בלי חלוקה. החלוקה היא עובדה ידועה, ולקחנו ממנה רק את מקום ההתחלה והסיום של כל מקטע.
הנקודות כאן הן המקום על הקו שבמפה, ליד המקום שנתן למקטע את שמו: כביש, חניון לילה או חניון ביום שבו נבחרו (24.12.2026).
הפלט באותו מבנה של tracks.py, ו-library.ts בונה ממנו מקטעים שלמים. למה מקטע לא עובר את הסינון: why. בלי שטח צבאי, גבול ויהודה ושומרון: base.
"""
import json
import pickle
import sys

import numpy as np
import osmium
import shapely
from osmium.filter import EntityFilter, IdFilter
from osmium.osm import NODE, RELATION, WAY

from build import Dem, areas
from regions import REGIONS
from routes import WHY, chain, metres, reasons
from tracks import outlines, palestinian_areas

sys.stdout.reconfigure(encoding="utf8")
TRAIL = 282071
NEAR = 60  # מטר. השביל זז במפה יותר מזה: ההרצה נעצרת, וצריך לבחור נקודה חדשה
ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential"}
POINTS = [
    ("החרמון", 35.7616, 33.2890),
    ("הבניאס", 35.6947, 33.2462),
    ("תל חי וכפר גלעדי", 35.5749, 33.2309),
    ('מצודת כ"ח', 35.5566, 33.1144),
    ("דישון", 35.5145, 33.0752),
    ("ברעם", 35.4378, 33.0443),
    ("מירון", 35.4437, 32.9798),
    ("כביש 85 ונחל עמוד", 35.4863, 32.9102),
    ("מגדל", 35.5099, 32.8359),
    ("מושבת כנרת", 35.5673, 32.7215),
    ("כפר קיש", 35.4392, 32.6609),
    ("נוף הגליל", 35.3399, 32.7227),
    ("צומת המוביל", 35.2323, 32.7596),
    ("יגור", 35.0763, 32.7434),
    ("צומת אורן", 34.9734, 32.7116),
    ('כרם מהר"ל', 34.9793, 32.6395),
    ("בית חנניה", 34.9252, 32.5320),
    ("בית ינאי", 34.8633, 32.3864),
    ("יקום", 34.8357, 32.2479),
    ("תל אביב", 34.7934, 32.0980),
    ("תל אפק", 34.9293, 32.1016),
    ("מצפה מודיעין", 34.9556, 31.9493),
    ("לטרון", 34.9788, 31.8317),
    ("צובה", 35.1171, 31.7841),
    ("צור הדסה", 35.0902, 31.7288),
    ("צומת האלה", 34.9429, 31.6884),
    ("בית גוברין", 34.8918, 31.6064),
    ("תל קשת", 34.7631, 31.5394),
    ("דביר", 34.8280, 31.4159),
    ("מיתר", 34.9295, 31.3393),
    ("הר עמשא", 35.0975, 31.3383),
    ("ערד", 35.2064, 31.2637),
    ("ברכת צפירה", 35.2788, 31.3311),
    ("מצדה", 35.3471, 31.3177),
    ("מלונות ים המלח", 35.3617, 31.2047),
    ("מישור עמיעז", 35.3531, 31.0705),
    ("נחל תמר", 35.2721, 31.0022),
    ("נחל עקרבים", 35.1515, 30.9350),
    ("מפעל אורון", 35.0156, 30.9204),
    ("נחל מדור", 34.9302, 30.8410),
    ("חוד עקב", 34.8323, 30.8366),
    ("נחל חווה", 34.8962, 30.7291),
    ("מצפה רמון", 34.8048, 30.6122),
    ("נחל גוונים", 34.9181, 30.5916),
    ("גב חולית", 35.0517, 30.6329),
    ("ספיר", 35.1752, 30.6120),
    ("צוקים", 35.1425, 30.5087),
    ("נחל ברק", 35.1414, 30.4166),
    ("צומת ציחור", 35.0011, 30.2795),
    ("צומת שיזפון", 35.0103, 30.0482),
    ("שחרות", 34.9956, 29.9204),
    ("באר מלחן", 34.9277, 29.8323),
    ("פארק תמנע", 34.9889, 29.7873),
    ("באר אורה", 34.9650, 29.7169),
    ("קניון שחורת", 34.9343, 29.6203),
    ("הר יהורם", 34.8821, 29.5887),
    ("אילת", 34.9224, 29.5102),
]


def main(rid, pbf, pkl, dem_dir, dst):
    ids = [m.ref for r in osmium.FileProcessor(pbf, RELATION).with_filter(IdFilter([TRAIL])) if r.id == TRAIL for m in r.members if m.type == "w"]
    need, geo, roads = set(ids), {}, []
    at = np.array([p[1:] for p in POINTS])
    for w in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(EntityFilter(WAY)):
        road = w.tags.get("highway") in ROADS and w.tags.get("surface") not in ("unpaved", "dirt", "gravel", "ground", "compacted", "sand")
        if w.id not in need and not road:
            continue
        ns = [n for n in w.nodes if n.location.valid()]
        if len(ns) < 2:
            continue
        if w.id in need:
            geo[w.id] = (dict(w.tags), [n.ref for n in ns], [(n.x, n.y) for n in ns])
        if road and np.abs(at - (ns[0].lon, ns[0].lat)).max(1).min() < 0.2:
            roads.append(shapely.LineString([(n.lon, n.lat) for n in ns]))
    got, _ = chain([(w, *geo[w][1:]) for w in dict.fromkeys(ids) if w in geo], 1)
    if len(got) != 1:
        raise SystemExit(f"השביל מקוטע במפה: {len(got)} חלקים")
    line = got[0][0]
    if line[0][2] < line[-1][2]:
        line = line[::-1]
    xy = np.array([(p[1], p[2]) for p in line]) / 1e7
    s = np.r_[0, np.cumsum([metres(a[1:3], b[1:3]) for a, b in zip(line, line[1:])])]
    print(round(s[-1] / 1000, 1), "km", flush=True)

    cuts = []
    for name, lon, lat in POINTS:
        d = np.hypot((xy[:, 0] - lon) * 111320 * np.cos(np.radians(lat)), (xy[:, 1] - lat) * 110900)
        d[: cuts[-1] + 1 if cuts else 0] = 1e9
        i = int(np.argmax(d < NEAR)) if d.min() < NEAR else -1
        if i < 0:
            raise SystemExit(f"{name}: השביל כבר לא עובר כאן")
        i += int(np.argmin(d[i:i + 40]))
        cuts.append(i)
    if cuts[0] != 0 or cuts[-1] != len(xy) - 1:
        raise SystemExit("ההתחלה או הסיום של השביל זזו")
    tree = shapely.STRtree(roads)

    def to_road(p):
        k = np.array([111320 * np.cos(np.radians(p[1])), 110900.0])
        m = lambda g: shapely.transform(g, lambda a: a * k)
        near = tree.query(shapely.Point(p).buffer(0.15))
        return round(min(float(shapely.distance(m(roads[j]), m(shapely.Point(p)))) for j in near))

    with open(pkl, "rb") as f:
        d = pickle.load(f)
    allowed, supported, zones, water, _, _ = areas(d, REGIONS[rid])
    why = reasons(geo, d, allowed, zones, water)
    wide = areas(d, REGIONS[rid + "-open"])[0]
    shapely.prepare(allowed)
    shapely.prepare(wide)
    a_area = palestinian_areas(pbf)["A"]
    z = Dem(dem_dir, REGIONS[rid]["dem_lat"], REGIONS[rid]["dem_lon"]).sample(xy[:, 0], xy[:, 1])
    out = []
    for n, (i, j) in enumerate(zip(cuts, cuts[1:])):
        pts = line[i:j + 1]
        k = np.array([111320 * np.cos(np.radians(xy[i, 1])), 110900.0])
        m = lambda g: shapely.transform(g, lambda a: a * k)
        far = shapely.distance(m(a_area), m(shapely.LineString(xy[i:j + 1])))
        if far == 0:
            raise SystemExit(f"{POINTS[n][0]}: נכנס לשטח A")
        if far < 1000:
            print(f"מקטע {n + 1}: {far:.0f} מטר משטח A", flush=True)
        out.append(dict(id=str(n + 1), km=round((s[j] - s[i]) / 1000, 2), to=[POINTS[n][0], POINTS[n + 1][0]], road=[to_road(xy[i]), to_road(xy[j])],
                        xy=[[p[1], p[2]] for p in pts], z=[round(float(v), 1) for v in z[i:j + 1]], why=why(pts), base=why(pts, wide, ("military",))))
        print(n + 1, *out[-1]["to"], out[-1]["km"], out[-1]["road"], flush=True)
    whole = shapely.union_all([shapely.box(*xy[i:j + 1].min(0), *xy[i:j + 1].max(0)).buffer(0.01) for i, j in zip(cuts, cuts[1:])])
    with open(dst, "w", encoding="utf8") as f:
        json.dump(dict(why=WHY, zones=outlines(d, rid, allowed, supported, whole), tracks=out), f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main(*sys.argv[1:6])
