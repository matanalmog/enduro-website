"""סינגלים ומסלולי אופני שטח מ-OpenStreetMap (route=mtb, והרשימה BICYCLE), כל אחד כקו רציף, כמו ב-routes.py.

python singles.py <region> <region.osm.pbf> <WORK/xx.pkl> <out.json>

why: הסיבות לפי כללי המחולל. base: אותן סיבות בלי שטח צבאי, יהודה ושומרון וגבול, בשביל המסלולים שמוצגים שלמים עם אזהרה.
לא נכנסים: סינגל שלפי המפה סגור, בבנייה, לשעבר או הרוס, מסלול ירידה מהיר, וסינגל שנכנס לשטח A או עובר פחות מ-500 מטר ממנו.
"""
import json
import pickle
import re
import sys

import numpy as np
import osmium
import shapely
from osmium.filter import EntityFilter, KeyFilter
from osmium.osm import NODE, RELATION, WAY

from build import areas
from regions import REGIONS
from routes import SIDE, WHY, chain, metres, reasons
from tracks import outlines, palestinian_areas, rings

sys.stdout.reconfigure(encoding="utf8")
MIN_KM = 5
FROM_A = 500  # מטר. מסלול שמתקרב יותר לשטח A מוצג רק עם הערה
# מה שכתוב בתיאור של המסלול במפה, 24.12.2026. קוראים שוב אחרי כל רענון של המפה: singles.py מדפיס תיאור חדש שנראה כמו סגירה.
# מסלול כזה לא נכנס לספרייה הרגילה. הוא מוצג שלם, עם הכתוב כאן בראש הדף (shut). stop: כתוב שם שאסור להיכנס
NOTE = {
    1558881: ("במפה כתוב שמסלול באזור הזה סגור לרכיבה עד הודעה חדשה", True), 10822578: ("במפה כתוב שהמסלול סגור לרכיבה עד הודעה חדשה", True),
    2706443: ("במפה כתוב שהמסלול סגור וצריך תחזוקה, נכון לקיץ 2025", True), 4140415: ("במפה כתוב שהמסלול סגור בגלל עבודות", True),
    3332267: ("במפה כתוב לבדוק אם הסתיימו שם עבודות השיקום", False), 18592522: ("במפה כתוב שהמסלול עדיין בבנייה", True), 19541733: ("במפה כתוב שהמסלול עדיין בבנייה", True),
    6168978: ("במפה כתוב שהמסלול כבר לא קיים", False), 3224358: ("במפה כתוב שהמסלול לא מתוחזק ושנשאר רק חלק ממנו", False), 3822582: ("במפה כתוב שהמסלול נהרס", False),
    6998592: ("במפה כתוב שהמסלול לא מתוחזק ושיש בחלקו חסימות", False), 13547398: ("במפה כתוב שיש בנייה בתחילת המסלול", False),
    15021700: ("במפה כתוב שזה המסלול הישן ושחלקו כבר לא עביר לאופניים", False), 4754950: ("במפה כתוב שהמסלול לא רשמי", False), 20415548: ("במפה כתוב שהמסלול לא רשמי", False),
    21213302: ("זה מסלול מעגלי, אבל חלק ממנו חסר במפה. הקו נקטע באמצע, ליד כפר פלסטיני", True),
}
# סינגלים ומסלולי שטח שרשומים במפה כמסלול אופניים רגיל (route=bicycle)
BICYCLE = {1854409, 8456491, 12746827, 14905588, 14935584, 14965462, 17162967, 19138518, 19603968, 19967010, 20960992}
DOWN = ("במפה כתוב שזה מסלול ירידה לאופניים. הרוכבים יורדים בו מהר מאוד", False)
ASK = {10477887: "במפה כתוב שהנחל חשוד במיקוש"}  # לא נכנס עד שתומר מחליט
READ = {3667413, 3355700, 12468443, 14981013, 14935584}  # התיאור מזכיר סגירה או תחזוקה, והמסלול פתוח לפי אותו תיאור
CLOSED = re.compile(r"סגור|לשעבר|בהקמה|בבני|נהרס|חסימות|מתוחזק|מיקוש|מוקש|פיראט|לא רשמי|closed|former|under construction")
NAMES = {20823889: "סינגל בית קמה", 11085528: "סינגל יער אודם"}  # בלי שם בעברית במפה, לפי השם באנגלית


def ride(t):
    """כיוון הרכיבה, אם הוא כתוב במפה."""
    s = " ".join(t.get(k, "") for k in ("description:he", "description"))
    d = t.get("direction", "")
    ccw = d in ("anticlockwise", "counterclockwise") or "נגד כיוון השעון" in s
    cw = d == "clockwise" or "עם כיוון השעון" in s
    if ccw != cw:
        return "ccw" if ccw else "cw"
    if ccw:
        return None  # התיאורים במפה סותרים
    return "oneway" if t.get("oneway") == "yes" else None


def main(rid, pbf, pkl, dst):
    rels = {}
    for r in osmium.FileProcessor(pbf, RELATION).with_filter(KeyFilter("route")):
        t = dict(r.tags)
        if t.get("route") == "mtb" or r.id in BICYCLE:
            rels[r.id] = (t, [m.ref for m in r.members if m.type == "w" and m.role not in SIDE])
    need = {w for _, ws in rels.values() for w in ws}
    geo = {}
    for w in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(EntityFilter(WAY)):
        if w.id in need:
            ns = [n for n in w.nodes if n.location.valid()]
            if len(ns) > 1:
                geo[w.id] = (dict(w.tags), [n.ref for n in ns], [(n.x, n.y) for n in ns])
    print(len(rels), "relations", len(geo), "ways", flush=True)
    with open(pkl, "rb") as f:
        d = pickle.load(f)
    allowed, supported, zones, water, _, _ = areas(d, REGIONS[rid])
    why = reasons(geo, d, allowed, zones, water)
    wide = areas(d, REGIONS[rid + "-open"])[0]
    shapely.prepare(allowed)
    shapely.prepare(wide)
    ab = palestinian_areas(pbf)

    def from_a(pts):
        k = np.array([111320 * np.cos(np.radians(pts[0][2] / 1e7)), 110900.0])
        m = lambda g: shapely.transform(g, lambda a: a * k)
        return shapely.distance(m(ab["A"]), m(shapely.LineString(np.array([(p[1], p[2]) for p in pts]) / 1e7)))

    routes, dropped = [], []
    for i, (t, ids) in rels.items():
        ws = [(w, *geo[w][1:]) for w in dict.fromkeys(ids) if w in geo]
        size = {w: sum(metres(a, b) for a, b in zip(xy, xy[1:])) for w, _, xy in ws}
        km = sum(size.values()) / 1000
        name = NAMES.get(i) or t.get("name:he") or t.get("name") or ""
        note = " ".join(v for k, v in t.items() if k.startswith(("description", "note", "name", "construction")))
        shut = NOTE.get(i) or (("במפה כתוב שהמסלול עדיין בבנייה", True) if t.get("construction") else DOWN if t.get("mtb:type") == "downhill" else None)
        reason = ASK.get(i) or ("קצר מ-5 ק\"מ" if km < MIN_KM * 0.9 else None)
        if not reason and not shut and i not in READ and CLOSED.search(note):
            print("לקרוא:", i, name, "|", note[:300], flush=True)
            reason = "התיאור במפה מזכיר סגירה, ועוד לא קראנו אותו"
        got = [] if reason else chain(ws, MIN_KM, True)[0]
        if not reason and not got:
            reason = "מקוטע במפה"
        if not reason and any(from_a(pts) < FROM_A for pts, _, _ in got):
            shut = shut or ("לפי המפה, המסלול עובר במרחק של פחות מ-500 מטר משטח A. לישראלים אסור להיכנס לשטח A", True)
        if reason:
            dropped.append(dict(id=i, name=name, km=round(km, 1), why=reason))
            continue
        # כמה מהמסלול הוא שביל צר, ולא דרך שרכב יכול לעבור בה
        narrow = sum(m for w, m in size.items() if geo[w][0].get("highway") in ("path", "cycleway", "footway", "bridleway")) / 10 / km
        tags = {k: v for k, v in t.items() if k in ("name:en", "colour")}
        for n, (pts, comp, odd) in enumerate(got):
            kept = sum(metres(a[1:3], b[1:3]) for a, b in zip(pts, pts[1:])) / 1000
            routes.append(dict(id=i, part=n, parts=len(got), name=name, tags=tags, km=round(km, 1), comp=round(kept, 1), single=round(narrow), ride=ride(t), **(dict(shut=shut) if shut else {}),
                               xy=[[p[1], p[2]] for p in pts], why=why(pts), base=why(pts, wide, ("military",))))
    whole = shapely.union_all([shapely.box(*(np.array(r["xy"]).min(0) / 1e7), *(np.array(r["xy"]).max(0) / 1e7)).buffer(0.01) for r in routes])
    with open(dst, "w", encoding="utf8") as f:
        json.dump(dict(why=WHY, zones=outlines(d, rid, allowed, supported, whole), ab=rings(shapely.union_all(list(ab.values())), 0.0003), routes=routes, dropped=dropped), f, ensure_ascii=False, separators=(",", ":"))
    print(len(routes), "lines", len(dropped), "dropped", flush=True)
    for r in routes:
        if r["comp"] < 0.85 * r["km"]:
            print("חלק מהמסלול:", r["id"], r["name"], r["comp"], "מתוך", r["km"])


if __name__ == "__main__":
    main(*sys.argv[1:5])
