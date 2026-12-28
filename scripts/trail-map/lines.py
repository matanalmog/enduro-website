"""הקו של מסלול שפורסם, שלם וכמו שהוא, עם גובה מהמפה שלנו. הפלט הוא הקלט של library.ts למסלולים עם הערות (site.whole).

python -I lines.py <region> <region.osm.pbf> <WORK/xx.pkl> <WORK/dem> <WORK/lines/> <out.json>

בתיקייה: קבצי gpx מבחוץ, או routes.json ו-singles.json (routes.py, singles.py). קוראים רק קואורדינטות, כמו ב-tracks.py.
לא פוסלים כאן כלום (החלטה של תומר, 24.12.2026): מה שיש בדרך נכתב כהערה, ב-annotate.py. שני מצבים נעצרים ונרשמים ב-stop עם
הק"מ, כדי שתומר יחליט עליהם: קו שנכנס לשדה מוקשים או לשטח A לפי המפה.
"""
import json
import os
import pickle
import sys

import numpy as np
import shapely

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I לא מוסיף את התיקייה לבד
from build import Dem, areas, rel_polygon
from extract import zone_kind
from regions import REGIONS
from tracks import STEP, outlines, palestinian_areas, read, scale


def lines(folder):
    for name in sorted(os.listdir(folder), key=lambda n: (len(n), n)):
        path = os.path.join(folder, name)
        if name.endswith(".gpx"):
            yield name[:-4], read(path)
        elif name.endswith(".json"):
            with open(path, encoding="utf8") as f:
                for r in json.load(f)["routes"]:
                    yield f'{r["id"]}.{r["part"]}', np.array(r["xy"]) / 1e7


def spans(line, poly):
    """איפה הקו בתוך השטח, במטרים מההתחלה"""
    out = []
    for i in np.flatnonzero(shapely.intersects(poly, line["seg"])):
        a, b = line["s"][i], line["s"][i + 1]
        if out and a - out[-1][1] < 150:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [[round(float(a)), round(float(b))] for a, b in out]


def main(rid, pbf, pkl, dem_dir, folder, dst):
    all_ = {}
    for name, p in lines(folder):
        k = scale(p[0, 1])
        s = np.r_[0, np.cumsum(np.hypot(*(np.diff(p, axis=0) * k).T))]
        keep = np.r_[True, np.diff(s) > 0]
        p, s = p[keep], s[keep]
        at = np.union1d(s, np.arange(0, s[-1], STEP))
        xy = np.c_[np.interp(at, s, p[:, 0]), np.interp(at, s, p[:, 1])]
        all_[name] = dict(xy=xy, s=at, seg=shapely.linestrings(np.stack([xy[:-1], xy[1:]], axis=1)))
    print(len(all_), "lines", flush=True)
    with open(pkl, "rb") as f:
        d = pickle.load(f)
    region = REGIONS[rid]
    allowed, supported, *_ = areas(d, region)
    whole = shapely.box(34, 29, 36, 34)  # כל הארץ: annotate.py עובר גם על מסלולים שלא בתיקייה הזאת
    zones = outlines(d, rid, allowed, supported, whole)
    # בלי מרווח ביטחון: כאן השאלה היא אם הקו עצמו נכנס
    mines = shapely.union_all(
        [shapely.make_valid(shapely.Polygon(np.array(xy) / 1e7)) for _, t, xy in d["area_ways"] if len(xy) > 3 and zone_kind(t) == "mines"]
        + [shapely.make_valid(rel_polygon(d, g)) for _, t, g in d["area_rels"] if zone_kind(t) == "mines"])
    del d
    a = palestinian_areas(pbf)["A"]
    for g in (mines, a):
        shapely.prepare(g)
    print("mines", len(shapely.get_parts(mines)), flush=True)
    dem = Dem(dem_dir, region["dem_lat"], region["dem_lon"])
    out, stop = [], []
    for name, t in all_.items():
        hit = {k: v for k, v in (("mines", spans(t, mines)), ("A", spans(t, a))) if v}
        if hit:
            stop.append(dict(id=name, km=round(t["s"][-1] / 1000, 2), **hit))
            print("stop", stop[-1], flush=True)
            continue
        z = dem.sample(t["xy"][:, 0], t["xy"][:, 1])
        out.append(dict(id=name, km=round(t["s"][-1] / 1000, 2), xy=np.round(t["xy"] * 1e7).astype(int).tolist(), z=[round(float(v), 1) for v in z], why=[], base=[]))
    with open(dst, "w", encoding="utf8") as f:
        json.dump(dict(why=[""], zones=zones, stop=stop, tracks=out), f, separators=(",", ":"))
    print("done", len(out), "stopped", len(stop), flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:7])
