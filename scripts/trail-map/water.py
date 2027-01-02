"""נקודות מים מ-OpenStreetMap (water.json), לספריית המסלולים ולמחולל.

python water.py <region> <region.osm.pbf> <public/trail-data> [WORK/open/il-open]

שורה: [lon, lat, סוג, שם]. סוג 0: מי שתייה לפי המפה. סוג 1: ברז שהמפה לא אומרת אם המים שלו לשתייה. סוג 2: מעיין, לא מי שתייה.
il-open: המעיינות נלקחים מכל האזור שלה, גם ביהודה ושומרון וליד הגבול, כי יש בספרייה מסלולים שעוברים שם (תומר, 2.1.2027). הברזים נשארים באזור של המחולל.
לא נכנסים: מים שמסומנים כפרטיים או ללקוחות, ברז בתוך בניין, ומים שכתוב עליהם שהם לא לשתייה (חוץ ממעיין).
"""
import json
import os
import re
import sys

import numpy as np
import osmium
import shapely
from osmium.osm import NODE, WAY

CLOSED = ("no", "private", "customers", "permit", "military", "restricted", "delivery")
HE = re.compile(r"[א-ת]")


def water_kind(t):
    if t.get("access") in CLOSED or t.get("indoor") not in (None, "no") or t.get("disused") == "yes" or t.get("abandoned") == "yes":
        return None
    # מעיין נשאר מעיין גם כשכתוב במפה שהמים שלו לשתייה: אף אחד לא בדק אותם (תומר, 2.1.2027)
    if t.get("natural") == "spring":
        return 2
    ok = t.get("drinking_water")
    if t.get("amenity") == "drinking_water" or t.get("man_made") == "water_tap":
        if ok == "no":
            return None
        return 0 if t.get("amenity") == "drinking_water" or ok == "yes" else 1
    return None


def area_of(folder):
    area = shapely.Polygon()
    for r in json.load(open(os.path.join(folder, "index.json"), encoding="utf8"))["area"]:
        area = area.symmetric_difference(shapely.make_valid(shapely.Polygon(np.array(r).reshape(-1, 2))))
    shapely.prepare(area)
    return area


def main(rid, pbf, out, wide=None):
    folder = os.path.join(out, rid)
    area = area_of(folder)
    springs = area_of(wide) if wide else area
    rows = []
    for o in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(osmium.filter.KeyFilter("amenity", "man_made", "natural")):
        t = dict(o.tags)
        k = water_kind(t)
        if k is None:
            continue
        p = [o.location] if o.is_node() else [n.location for n in o.nodes if n.location.valid()]
        if not p:
            continue
        x, y = sum(q.lon for q in p) / len(p), sum(q.lat for q in p) / len(p)
        if not shapely.contains_xy(springs if k == 2 else area, x, y):
            continue
        name = next((t[n].strip() for n in ("name:he", "name") if HE.search(t.get(n, ""))), "")
        # שם של ברז הוא לרוב הקדשה או כתובת. שם של מעיין עוזר לזהות אותו
        rows.append([round(x, 5), round(y, 5), k, *([name] if k == 2 and name and len(name) <= 40 else [])])
    rows.sort()
    path = os.path.join(folder, "water.json")
    with open(path, "w", encoding="utf8", newline="\n") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    print(len(rows), "points", [sum(r[2] == k for r in rows) for k in range(3)], os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main(*sys.argv[1:5])
