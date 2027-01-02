"""שלב א של ספריית המסלולים: מסלולי ההליכה המסומנים ב-OpenStreetMap, כל אחד כקו אחד רציף, ולאורכו הסיבה שבגללה אסור לתכנן שם.

python routes.py <region> <region.osm.pbf> <WORK/xx.pkl> <out.json>

רץ אחרי extract.py. הפלט נקרא ב-library.ts, שמצמיד כל קו לרשת של המחולל. קטע שלא נמצא ברשת לא נכנס לספרייה,
והסיבה כאן (why) משמשת רק להסבר ולדוח: הכלל עצמו נקבע ב-build.py, אותו כלל כמו במחולל.
"""
import gc
import heapq
import json
import math
import pickle
import sys
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from osmium.filter import EntityFilter, KeyFilter
from osmium.osm import NODE, RELATION, WAY

from build import BAD_SAC, areas, classify
from regions import REGIONS

sys.stdout.reconfigure(encoding="utf8")
gc.disable()
MIN_KM = 5
# חלק ארוך מזה נספר קודם, ולכן מספרי החלקים שלו לא תלויים בחלקים הקצרים ממנו. הגבול השני: מה שנכנס כשהמינימום היה 7 ק"מ
TIERS = (9, 6.3)
# חבר ביחס שהוא לא המסלול הראשי
SIDE = {"connection", "excursion", "approach", "alternative", "link", "stop", "platform", "stop_position", "outer", "inner", "Old"}
JOIN = 40.0  # מטר. שני קצוות קרובים מזה הם אותו שביל, עם טעות קטנה בשרטוט
WHY = ["", "border", "military", "mines", "pit", "closed", "water", "motorway", "rail", "fence", "river", "gate", "access", "none", "scramble", "reserve"]


def metres(p, q):
    return math.hypot((q[0] - p[0]) * 111320e-7 * math.cos(math.radians(p[1] / 1e7)), (q[1] - p[1]) * 110900e-7)


def chain(ways, min_km=MIN_KM, full=False):
    """מחבר דרכים לקו אחד. מחזיר (רשימת נקודות: צומת, x, y, מספר הדרך), ומה האורך של מה שנשאר בחוץ.
    full: ברשת עם קיצורי דרך והסתעפויות מוותרים על הקטעים הקצרים ביותר, במקום לקחת רק את הדרך בין שני הקצוות."""
    junction = Counter()
    for _, refs, _ in ways:
        for r in set(refs):
            junction[r] += 1
        junction[refs[0]] += 1
        junction[refs[-1]] += 1
    pos, edges = {}, []
    seen = set()
    for wid, refs, xy in ways:
        s = 0
        for i in range(1, len(refs)):
            if junction[refs[i]] > 1 or i == len(refs) - 1:
                key = (min(refs[s], refs[i]), max(refs[s], refs[i]), round(sum(metres(a, b) for a, b in zip(xy[s:i], xy[s + 1:i + 1]))))
                if key not in seen:  # דרך שרשומה פעמיים ביחס
                    seen.add(key)
                    edges.append((refs[s], refs[i], refs[s:i + 1], xy[s:i + 1], wid, key[2]))
                pos[refs[s]], pos[refs[i]] = xy[s], xy[i]
                s = i
    adj = defaultdict(list)
    for k, e in enumerate(edges):
        adj[e[0]].append(k)
        adj[e[1]].append(k)
    # קצוות שכמעט נוגעים: מחברים בקו ישר קצר
    ends = [n for n in adj if len(adj[n]) == 1]
    for i, a in enumerate(ends):
        near = min((b for b in ends if b != a), key=lambda b: metres(pos[a], pos[b]), default=None)
        if near is not None and metres(pos[a], pos[near]) < JOIN and a < near and len(adj[a]) == len(adj[near]) == 1:
            k = len(edges)
            edges.append((a, near, [a, near], [pos[a], pos[near]], 0, round(metres(pos[a], pos[near]))))
            adj[a].append(k)
            adj[near].append(k)
    total = sum(e[5] for e in edges)
    # החלק המחובר הגדול ביותר, וכל האחרים שארוכים מ-MIN_KM
    todo, comps = set(adj), []
    while todo:
        stack, comp = [todo.pop()], set()
        while stack:
            v = stack.pop()
            comp.add(v)
            for k in adj[v]:
                w = edges[k][1] if edges[k][0] == v else edges[k][0]
                if w in todo:
                    todo.discard(w)
                    stack.append(w)
        comps.append(comp)
    out = []
    for comp in comps:
        ks = {k for v in comp for k in adj[v]}
        ln = sum(edges[k][5] for k in ks)
        if ln < min_km * 1000 * 0.9:
            continue
        if full:
            trim(edges, adj, comp)
            comp = {v for v in comp if adj[v]}
        odd = [v for v in comp if len(adj[v]) % 2]
        walk = euler(edges, adj, odd[0] if odd else edges[min(k for v in comp for k in adj[v])][0]) if len(odd) in (0, 2) else longest(edges, adj, odd)
        pts, prev = [], None
        for k, v in walk:  # v: הצומת שממנו נכנסים לקטע
            e = edges[k]
            fw = e[0] == v
            refs, xy = (e[2], e[3]) if fw else (e[2][::-1], e[3][::-1])
            for r, p in list(zip(refs, xy))[1 if pts else 0:]:
                pts.append((r, p[0], p[1], e[4]))
        out.append((pts, ln, len(odd)))
    return out, total


def trim(edges, adj, comp):
    """מוריד את הקטעים הקצרים ביותר עד שאפשר לעבור על כל מה שנשאר בפעם אחת. החלק נשאר מחובר."""
    def joined(skip):
        left = {v for v in comp if set(adj[v]) - {skip}}
        stack, seen = [next(iter(left))], set()
        while stack:
            v = stack.pop()
            if v not in seen:
                seen.add(v)
                stack += [edges[k][1] if edges[k][0] == v else edges[k][0] for k in adj[v] if k != skip]
        return seen == left

    while True:
        odd = {v for v in comp if len(adj[v]) % 2}
        if len(odd) <= 2:
            return
        ks = sorted({k for v in odd for k in adj[v] if edges[k][0] != edges[k][1]}, key=lambda k: edges[k][5])
        # קודם קטע ששני קצותיו אי זוגיים: הורדה שלו פותרת שניים
        k = next((k for k in ks if {*edges[k][:2]} <= odd and joined(k)), None)
        k = next((k for k in ks if joined(k)), None) if k is None else k
        if k is None:
            return
        adj[edges[k][0]].remove(k)
        adj[edges[k][1]].remove(k)


def euler(edges, adj, start):
    """מסלול שעובר בכל קטע פעם אחת. בצומת ממשיכים קודם לקטע הבא לפי הסדר שבמפה."""
    used, stack, path = set(), [(start, None)], []
    while stack:
        v, k = stack[-1]
        nxt = [j for j in adj[v] if j not in used]
        if nxt:
            j = min(nxt, key=lambda j: abs(j - k) if k is not None else j)
            used.add(j)
            e = edges[j]
            stack.append((e[1] if e[0] == v else e[0], j))
        else:
            stack.pop()
            if k is not None:
                path.append((k, stack[-1][0]))
    return path[::-1]


def longest(edges, adj, odd):
    """מסלול עם הסתעפויות: הדרך הקצרה ביותר בין שני הקצוות הרחוקים. ההסתעפויות נשארות בחוץ."""
    ends = [v for v in odd if len(adj[v]) == 1] or odd
    best = (0, None, None, None)
    for s in ends:
        dist, via, heap = {s: 0}, {}, [(0, s)]
        while heap:
            d, v = heapq.heappop(heap)
            if d > dist[v]:
                continue
            for k in adj[v]:
                e = edges[k]
                w = e[1] if e[0] == v else e[0]
                if d + e[5] < dist.get(w, 1e18):
                    dist[w], via[w] = d + e[5], (k, v)
                    heapq.heappush(heap, (d + e[5], w))
        t = max((v for v in ends if v in dist), key=lambda v: dist[v])
        if dist[t] > best[0]:
            best = (dist[t], s, t, via)
    _, s, v, via = best
    path = []
    while v != s:
        k, u = via[v]
        path.append((k, u))
        v = u
    return path[::-1]


def reasons(geo, d, allowed, zones, water):
    """פונקציה שמחזירה לכל קו בין נקודה לנקודה את מספר הסיבה ב-WHY. הסדר: מה שהכי חשוב לומר מנצח."""
    by = {k: shapely.union_all([p for z, p in zones if z == k]) for k in ("mines", "military", "pit", "closed")}
    by["water"] = shapely.union_all(water)
    for g in by.values():
        shapely.prepare(g)
    on = defaultdict(set)
    for k, flat_, _, refs, _ in d["lines"]:
        if not flat_:
            on[k].update(refs)
    crossings, gates, fords, barriers = d["crossings"], d["gates"], d["fords"], d["barriers"]

    def why(pts, allowed=allowed, skip=()):
        xy = np.array([(p[1], p[2]) for p in pts]) / 1e7
        seg = np.atleast_1d(shapely.linestrings(np.stack([xy[:-1], xy[1:]], axis=1)))
        out = np.zeros(len(seg), dtype=int)
        for i, (a, b) in enumerate(zip(pts, pts[1:])):
            t = geo.get(b[3], ({},))[0]
            bridge = t.get("bridge") not in (None, "no") or t.get("tunnel") not in (None, "no")
            if b[3] and classify({"highway": "", **t}) is None:
                hw = t.get("highway", "")
                out[i] = WHY.index("motorway" if hw.startswith(("motorway", "trunk")) else "none" if not hw else "scramble" if t.get("sac_scale") in BAD_SAC else "access")
            for r in (a[0], b[0]):
                k = (
                    "gate" if r in barriers
                    else "motorway" if (r in on["motorway"] or r in on["trunk"]) and not crossings.get(r)
                    else "rail" if r in on["rail"] and not crossings.get(r)
                    else "fence" if r in on["fence"] and r not in gates and not bridge
                    else "river" if r in on["river"] and r not in fords and not bridge
                    else None
                )
                if k:
                    out[i] = WHY.index(k)
        for k in ("water", "closed", "pit", "mines", "military"):
            if k not in skip:
                out[shapely.intersects(by[k], seg)] = WHY.index(k)
        out[~shapely.covers(allowed, seg)] = WHY.index("border")
        return out.tolist()

    return why


def main(rid, pbf, pkl, dst):
    rels = {}
    for r in osmium.FileProcessor(pbf, RELATION).with_filter(KeyFilter("route")):
        t = dict(r.tags)
        if t.get("route") in ("hiking", "foot"):
            rels[r.id] = (t, [(m.type, m.ref, m.role) for m in r.members])
    parts = {ref for _, ms in rels.values() for ty, ref, _ in ms if ty == "r"}

    def flat(i, seen=()):
        for ty, ref, role in rels[i][1]:
            if role in SIDE:
                continue
            if ty == "w":
                yield ref
            elif ty == "r" and ref in rels and ref not in seen:
                yield from flat(ref, (*seen, i))

    need = {w for i in rels for w in flat(i)}
    geo = {}
    for w in osmium.FileProcessor(pbf, NODE | WAY).with_locations().with_filter(EntityFilter(WAY)):
        if w.id in need:
            ns = [n for n in w.nodes if n.location.valid()]
            if len(ns) > 1:
                geo[w.id] = (dict(w.tags), [n.ref for n in ns], [(n.x, n.y) for n in ns])
    print(len(rels), "relations", len(geo), "ways", flush=True)

    with open(pkl, "rb") as f:
        d = pickle.load(f)
    allowed, _, zones, water, _, _ = areas(d, REGIONS[rid])
    why = reasons(geo, d, allowed, zones, water)
    del d
    print("areas ready", flush=True)

    routes, dropped = [], []
    for i, (t, _) in rels.items():
        ws = []
        for w in dict.fromkeys(flat(i)):
            if w in geo:
                ws.append((w, *geo[w][1:]))
        ln = sum(sum(metres(a, b) for a, b in zip(xy, xy[1:])) for _, _, xy in ws) / 1000
        tags = {k: v for k, v in t.items() if k in ("name", "name:he", "name:en", "network", "osmc:symbol", "colour", "operator", "operator:he", "roundtrip", "route")}
        if ln < MIN_KM * 0.9:
            continue
        got, total = chain(ws)
        if not got:
            dropped.append(dict(id=i, tags=tags, km=round(ln, 1), why="broken"))
        tier = lambda g: sum(g[1] < k * 1000 for k in TIERS)
        got.sort(key=tier)
        for n, (pts, comp, odd) in enumerate(got):
            routes.append(dict(id=i, part=n, parts=sum(tier(g) <= tier(got[n]) for g in got), child=i in parts, tags=tags, km=round(ln, 1), comp=round(comp / 1000, 1), odd=odd,
                               xy=[[p[1], p[2]] for p in pts], why=why(pts)))
    with open(dst, "w", encoding="utf8") as f:
        json.dump(dict(why=WHY, routes=routes, dropped=dropped), f, ensure_ascii=False, separators=(",", ":"))
    print(len(routes), "lines", len(dropped), "dropped")


if __name__ == "__main__":
    main(*sys.argv[1:5])
