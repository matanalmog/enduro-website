"""קווי המתאר של שטחי האימונים במפה (training.json), כדי שהדף יוכל לומר שמסלול עובר לידם.

python training.py <region> <WORK/xx.pkl> <public/trail-data>

רץ אחרי build.py, ולא משנה את האריחים: המחולל כבר לא נכנס לשטחים האלה (ZONE_MARGIN ב-build.py).
רק military=training_area, או range ו-danger_area גדולים. בסיסים ומחנות לא נכנסים: הם לא שטחי אש.
הפלט: רשימת טבעות [lon, lat, lon, lat, ...], בדיוק של כ-25 מטר.
"""
import gc
import json
import os
import pickle
import sys

import numpy as np
import shapely

from build import rel_polygon

gc.disable()
KM2 = 1 / 10450  # קילומטר רבוע במעלות רבועות, בקווי הרוחב של ישראל
MIN_RANGE = 0.3 * KM2  # מטווח ירי קטן הוא לא שטח אימונים
NEAR = 0.01  # מעלות, כקילומטר: שטח רחוק מזה מהאזור הנתמך לא ישפיע על אף מסלול


def main(region, src, out):
    d = pickle.load(open(src, "rb"))
    folder = os.path.join(out, region)
    area = shapely.Polygon()
    for r in json.load(open(os.path.join(folder, "index.json"), encoding="utf8"))["area"]:
        area = area.symmetric_difference(shapely.make_valid(shapely.Polygon(np.array(r).reshape(-1, 2))))
    area = area.buffer(NEAR)
    shapes = []
    for kind, items in (("way", d["area_ways"]), ("rel", d["area_rels"])):
        for _, t, g in items:
            m = t.get("military")
            if m not in ("training_area", "range", "danger_area") or kind == "way" and len(g) < 4:
                continue
            p = shapely.make_valid(shapely.Polygon(np.array(g) / 1e7) if kind == "way" else rel_polygon(d, g))
            if (m == "training_area" or p.area > MIN_RANGE) and p.intersects(area):
                shapes.append(p)
    rings = []
    # שטחים צמודים מתאחדים, כדי שלא יישאר גבול פנימי
    for g in shapely.get_parts(shapely.unary_union(shapes).simplify(0.00025)):
        if g.geom_type == "Polygon":
            rings += [[round(v, 4) for q in r.coords for v in q] for r in (g.exterior, *g.interiors)]
    path = os.path.join(folder, "training.json")
    with open(path, "w", encoding="utf8", newline="\n") as f:
        json.dump(rings, f, separators=(",", ":"))
    print(len(shapes), "training areas,", len(rings), "rings,", os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main(*sys.argv[1:4])
