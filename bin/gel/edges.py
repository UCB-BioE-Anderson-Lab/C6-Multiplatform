#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Every long straight edge in a gel photo, numbered; the gel cut out along the four named (c11 gel.edges).

    bin/gel/edges.py PHOTO --out DIR [--params P] [--set EDG_...=VALUE ...] [--json]

Chris 2026-12-10: "first algorithmically draw all the edges, then you pick the edges therein that are the
right ones by eye." The measuring is the tool's; the choosing is a dial, EDG_PICK, set in the tuning loop
(bin/gel/tune.py --tool edges) with a note saying why each edge is a side of the gel.

  1. colour change: the photo, smoothed (EDG_SMOOTH_PX), is differentiated in R, G and B; a pixel's edge
     strength is the size of its colour change, its direction the direction of that change. Edge pixels are
     the strongest (above the EDG_STRENGTH_PCT percentile), thinned to the ridge of the change.
  2. straight lines: every edge pixel votes for the lines through it that it runs along (angle within
     EDG_ANGLE_TOL_DEG), weighted by strength; the peaks are candidate lines.
  3. edges: along each candidate line, the stretches actually covered by edge pixels, gaps up to EDG_GAP_PX
     bridged; a stretch at least EDG_MIN_LEN_FRAC of the photo's long side is an edge, refitted to its own
     pixels. The EDG_MAX_LINES longest are numbered, longest first.
  4. each edge is described by the colour on its two sides (so a gel edge, translucent gel on one side and
     tray on the other, can be told from a label's edge, opaque paper) and its length and angle.
  5. with EDG_PICK naming four edges (or T, B, L, R for the photo's own border, where the gel runs off it), the gel's corners are where consecutive sides meet (sides ordered
     around their midpoints), and the photo is cropped to them as gel.isolate does.

  6. curves (Chris 2026-12-10, "including subtle curves"): edge pixels are also traced into chains, through
     pixels above EDG_WEAK_PCT connected to one above EDG_STRENGTH_PCT, junctions cut, and split where the
     chain turns more sharply than EDG_TURN_MAX_DEG; a chain at least EDG_CURVE_MIN_LEN_FRAC long that does
     not lie along a numbered straight edge is drawn as c1, c2, ..., with how much it bends (0 straight).
  7. outline (EDG_OUTLINE, instead of EDG_PICK): any number of straight edges, curves and photo borders in
     order round the gel. Two straight edges meeting at a real corner (at least EDG_CORNER_MIN_DEG, crossing
     within EDG_JOIN_REACH_FRAC) meet at their crossing; anything else is joined end to end with a straight
     piece, which bridges a chunk out of the gel or a stretch of edge never drawn. The crop is the smallest
     rectangle round the outline, with everything outside the outline blacked out.

Writes edges_<photo>.json, overlay_<photo>.png (every edge drawn and numbered; the picked four and their
corners in yellow when picked), gel_<photo>.png (the crop, when picked) and settings.json.
"""
import colorsys
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402
from isolate import box_mean, crop  # noqa: E402

TOOL = "gel.edges"
PALETTE = [(255, 80, 80), (80, 200, 255), (120, 255, 120), (255, 160, 40), (220, 120, 255), (255, 255, 255),
           (60, 255, 220), (255, 120, 200), (170, 170, 255), (200, 255, 80)]


def colour_change(a, r):
    sm = np.stack([box_mean(a[..., c], r) for c in range(3)], -1)
    gx = np.zeros_like(sm); gy = np.zeros_like(sm)
    gx[:, 1:-1] = (sm[:, 2:] - sm[:, :-2]) / 2
    gy[1:-1] = (sm[2:] - sm[:-2]) / 2
    # the direction of greatest colour change: the leading eigenvector of the 2x2 colour structure tensor
    gxx, gyy, gxy = (gx * gx).sum(2), (gy * gy).sum(2), (gx * gy).sum(2)
    ang = 0.5 * np.arctan2(2 * gxy, gxx - gyy)
    mag = np.sqrt(np.maximum(0, 0.5 * (gxx + gyy + np.sqrt((gxx - gyy) ** 2 + 4 * gxy ** 2))))
    return sm, mag, ang


def thin(mag, ang):
    """Keep a pixel only where its strength is a ridge across the direction of change."""
    dx = np.rint(np.cos(ang)).astype(int); dy = np.rint(np.sin(ang)).astype(int)
    H, W = mag.shape
    yy, xx = np.mgrid[0:H, 0:W]
    a = mag[np.clip(yy + dy, 0, H - 1), np.clip(xx + dx, 0, W - 1)]
    b = mag[np.clip(yy - dy, 0, H - 1), np.clip(xx - dx, 0, W - 1)]
    return (mag >= a) & (mag >= b)


def find_edges(a, P):
    H, W = a.shape[:2]
    sm, mag, ang = colour_change(a, int(P["EDG_SMOOTH_PX"]))
    border = 3 + int(P["EDG_SMOOTH_PX"])
    mag[:border] = mag[-border:] = 0; mag[:, :border] = mag[:, -border:] = 0
    pos = mag[mag > 0]
    thr = max(P["EDG_MIN_CHANGE"], np.percentile(pos, P["EDG_STRENGTH_PCT"])) if len(pos) else 1e9
    on = (mag >= thr) & thin(mag, ang)
    ys, xs = np.nonzero(on)
    w = mag[ys, xs]; ga = ang[ys, xs]
    # Hough: a line is (theta, rho), its normal at angle theta; an edge pixel votes near its own change direction
    nth = 180
    thetas = np.deg2rad(np.arange(nth))
    diag = int(math.hypot(H, W)) + 1
    tol = np.deg2rad(P["EDG_ANGLE_TOL_DEG"])
    acc = np.zeros((nth, 2 * diag + 1))
    for k in range(-int(P["EDG_ANGLE_TOL_DEG"]), int(P["EDG_ANGLE_TOL_DEG"]) + 1, 2):
        th = np.mod(ga + np.deg2rad(k), np.pi)
        ti = np.clip(np.rint(np.rad2deg(th)).astype(int) % nth, 0, nth - 1)
        rho = xs * np.cos(thetas[ti]) + ys * np.sin(thetas[ti])
        ri = np.rint(rho).astype(int) + diag
        np.add.at(acc, (ti, ri), w)
    # peaks, strongest first, each suppressing its neighbourhood
    cand = []
    A = acc.copy()
    min_len = P["EDG_MIN_LEN_FRAC"] * max(H, W)
    for _ in range(int(P["EDG_MAX_LINES"]) * 4):
        i = int(np.argmax(A))
        ti, ri = divmod(i, A.shape[1])
        if A[ti, ri] <= 0:
            break
        cand.append((thetas[ti], ri - diag))
        for dt in range(-4, 5):
            A[(ti + dt) % nth, max(0, ri - 8):ri + 9] = 0
    # stretches along each candidate line covered by edge pixels whose change runs across the line
    tree = np.zeros((H, W)); has = np.zeros((H, W), bool)
    tree[ys, xs] = ga; has[ys, xs] = True
    edges = []
    for th, rho in cand:
        n = np.array([math.cos(th), math.sin(th)]); d = np.array([-n[1], n[0]])
        p0 = n * rho
        t = np.arange(-diag, diag + 1)
        pts = p0[None] + t[:, None] * d[None]
        inside = (pts[:, 0] >= 0) & (pts[:, 0] < W) & (pts[:, 1] >= 0) & (pts[:, 1] < H)
        t, pts = t[inside], pts[inside]
        hit = np.zeros(len(t), bool)
        who = [[] for _ in range(len(t))]
        for off in (-2, -1, 0, 1, 2):
            q = pts + off * n[None]
            xi = np.clip(np.rint(q[:, 0]).astype(int), 0, W - 1); yi = np.clip(np.rint(q[:, 1]).astype(int), 0, H - 1)
            g = tree[yi, xi]
            ok = has[yi, xi] & (np.abs(np.angle(np.exp(2j * (g - th)))) / 2 <= tol)
            hit |= ok
            for j in np.nonzero(ok)[0]:
                who[j].append((xi[j], yi[j]))
        # bridge gaps, then runs
        gap = int(P["EDG_GAP_PX"])
        idx = np.nonzero(hit)[0]
        if len(idx) == 0:
            continue
        runs, s0, prev = [], idx[0], idx[0]
        for j in idx[1:]:
            if j - prev > gap + 1:
                runs.append((s0, prev)); s0 = j
            prev = j
        runs.append((s0, prev))
        for s0, s1 in runs:
            if s1 - s0 < min_len:
                continue
            px = np.array([p for j in range(s0, s1 + 1) for p in who[j]], float)
            if len(px) < 10:
                continue
            c = px.mean(0)
            _, _, vt = np.linalg.svd(px - c)
            dd = vt[0]
            tt = (px - c) @ dd
            dev = np.abs((px - c) @ np.array([-dd[1], dd[0]]))
            if np.percentile(dev, 90) > P["EDG_STRAIGHT_TOL_PX"]:
                continue                                            # bent: a curve's chord, left to the curve tracer
            e0, e1 = c + tt.min() * dd, c + tt.max() * dd
            cover = float(hit[s0:s1 + 1].mean())
            edges.append({"p0": e0.tolist(), "p1": e1.tolist(), "len": float(np.linalg.norm(e1 - e0)), "cover": round(cover, 2)})
    # drop near-duplicates (same line, overlapping), keep the longer
    edges.sort(key=lambda e: -e["len"])
    kept = []
    for e in edges:
        a0, a1 = np.array(e["p0"]), np.array(e["p1"])
        dup = False
        for k in kept:
            b0, b1 = np.array(k["p0"]), np.array(k["p1"])
            db = (b1 - b0) / np.linalg.norm(b1 - b0); nb = np.array([-db[1], db[0]])
            if abs(np.dot((a1 - a0) / np.linalg.norm(a1 - a0), nb)) < 0.06 and max(abs(np.dot(a0 - b0, nb)), abs(np.dot(a1 - b0, nb))) < 6:
                ta = sorted([np.dot(a0 - b0, db), np.dot(a1 - b0, db)])
                if min(ta[1], np.linalg.norm(b1 - b0)) - max(ta[0], 0) > 0.5 * e["len"]:
                    dup = True; break
        if not dup:
            kept.append(e)
        if len(kept) >= int(P["EDG_MAX_LINES"]):
            break
    for i, e in enumerate(kept, 1):
        e["id"] = i
        e.update(sides(sm, e))
    return kept, on, mag, ang


def _neighbours(m):
    p = np.pad(m.astype(np.int32), 1)
    return sum(p[1 + dy:p.shape[0] - 1 + dy, 1 + dx:p.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)


def skeleton(m):
    """Zhang-Suen thinning: a mask cut down to one-pixel-wide lines."""
    m = np.pad(m.astype(np.uint8), 1)
    while True:
        changed = False
        for step in (0, 1):
            P2, P3, P4, P5 = m[:-2, 1:-1], m[:-2, 2:], m[1:-1, 2:], m[2:, 2:]
            P6, P7, P8, P9 = m[2:, 1:-1], m[2:, :-2], m[1:-1, :-2], m[:-2, :-2]
            nb = [P2, P3, P4, P5, P6, P7, P8, P9]
            B = sum(x.astype(int) for x in nb)
            A = sum(((nb[i] == 0) & (nb[(i + 1) % 8] == 1)).astype(int) for i in range(8))
            c = m[1:-1, 1:-1] == 1
            if step == 0:
                rm = c & (B >= 2) & (B <= 6) & (A == 1) & ((P2 * P4 * P6) == 0) & ((P4 * P6 * P8) == 0)
            else:
                rm = c & (B >= 2) & (B <= 6) & (A == 1) & ((P2 * P4 * P8) == 0) & ((P2 * P6 * P8) == 0)
            if rm.any():
                m[1:-1, 1:-1][rm] = 0
                changed = True
        if not changed:
            return m[1:-1, 1:-1].astype(bool)


def _branches(m):
    """For each pixel, how many separate runs of set pixels surround it (3 or more: a junction). Unlike a
    neighbour count, a staircase step on a one-pixel line counts 2."""
    p = np.pad(m.astype(np.uint8), 1)
    ring = [p[:-2, 1:-1], p[:-2, 2:], p[1:-1, 2:], p[2:, 2:], p[2:, 1:-1], p[2:, :-2], p[1:-1, :-2], p[:-2, :-2]]
    return sum(((ring[i] == 0) & (ring[(i + 1) % 8] == 1)).astype(int) for i in range(8))


def _comps8(m):
    """8-connected pixel sets of a boolean mask (breadth first)."""
    H, W = m.shape
    seen = np.zeros_like(m)
    out = []
    for y0, x0 in zip(*np.nonzero(m)):
        if seen[y0, x0]:
            continue
        stack, comp = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            comp.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < H and 0 <= xx < W and m[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        out.append(comp)
    return out


def _walk(comp):
    """Order a chain's pixels from one end to the other."""
    pts = set(comp)
    deg = {p: sum((p[0] + dy, p[1] + dx) in pts for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx) for p in pts}
    start = min(pts, key=lambda p: (deg[p], p))
    path, cur, seen = [start], start, {start}
    while True:
        nb = [(cur[0] + dy, cur[1] + dx) for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1))]
        nxt = next((q for q in nb if q in pts and q not in seen), None)
        if nxt is None:
            break
        path.append(nxt); seen.add(nxt); cur = nxt
    return np.array([(x, y) for y, x in path], float)


def _split_turns(path, span, max_deg):
    """Cut a traced chain where its direction turns more than max_deg over span pixels."""
    if len(path) < 2 * span + 2:
        return [path]
    d = path[span:] - path[:-span]
    ang = np.arctan2(d[:, 1], d[:, 0])
    turn = np.abs(np.angle(np.exp(1j * (ang[span:] - ang[:-span]))))
    cuts = np.nonzero(turn > math.radians(max_deg))[0] + span
    pieces, last = [], 0
    for c in cuts:
        if c - last > span:
            pieces.append(path[last:c]); last = c
    pieces.append(path[last:])
    return pieces


def _simplify(pts, tol=1.5):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    d = b - a
    nrm = np.hypot(*d) or 1.0
    dist = np.abs(d[0] * (pts[:, 1] - a[1]) - d[1] * (pts[:, 0] - a[0])) / nrm
    i = int(np.argmax(dist))
    if dist[i] <= tol:
        return np.array([a, b])
    return np.vstack([_simplify(pts[:i + 1], tol)[:-1], _simplify(pts[i:], tol)])


def _seg_dist(pts, p0, p1):
    p0, p1 = np.array(p0), np.array(p1)
    d = p1 - p0
    t = np.clip(((pts - p0) @ d) / max(1e-9, d @ d), 0, 1)
    return np.hypot(*(pts - (p0 + t[:, None] * d)).T)


def find_curves(sm, mag, ang, straight, P):
    """Edges of any shape: chains of edge pixels traced with hysteresis, split at sharp turns; a chain
    that mostly lies on a straight edge already numbered is left out."""
    H, W = mag.shape
    pos = mag[mag > 0]
    if not len(pos):
        return []
    strong = max(P["EDG_MIN_CHANGE"], np.percentile(pos, P["EDG_STRENGTH_PCT"]))
    weak = max(P["EDG_MIN_CHANGE"], np.percentile(pos, P["EDG_WEAK_PCT"]))
    ridge = thin(mag, ang)
    m = (mag >= weak) & ridge
    keep = np.zeros_like(m)
    for comp in _comps8(m):
        ys, xs = zip(*comp)
        if (mag[ys, xs] >= strong).any() and len(comp) >= 8:
            keep[ys, xs] = True
    keep = skeleton(_neighbours(keep) + keep > 0)                    # one-pixel gaps bridged, then thinned to a line
    for _ in range(3):                                              # spurs of up to 3 pixels pruned
        keep &= ~(_neighbours(keep) == 1)
    keep &= _branches(keep) <= 2                                    # junctions removed: chains only
    min_len = P["EDG_CURVE_MIN_LEN_FRAC"] * max(H, W)
    curves = []
    for comp in _comps8(keep):
        if len(comp) < min_len:
            continue
        for piece in _split_turns(_walk(comp), int(P["EDG_TURN_SPAN_PX"]), P["EDG_TURN_MAX_DEG"]):
            L = float(np.hypot(*np.diff(piece, axis=0).T).sum()) if len(piece) > 1 else 0
            if L < min_len:
                continue
            # left out if one straight edge already covers it (a curve much longer than every straight edge
            # along it is kept: the straight ones are its chords)
            on_line = any((_seg_dist(piece, e["p0"], e["p1"]) <= 3).mean() > 0.7 and e["len"] >= 0.8 * L for e in straight)
            if on_line:
                continue
            curves.append({"pts": _simplify(piece), "len": L})
    curves.sort(key=lambda c: -c["len"])
    curves = curves[:int(P["EDG_MAX_CURVES"])]
    for i, c in enumerate(curves, 1):
        c["id"] = "c%d" % i
        pts = c["pts"]
        mid = len(pts) // 2
        c["p0"], c["p1"] = pts[0].tolist(), pts[-1].tolist()
        chord = np.hypot(*(pts[-1] - pts[0]))
        c["bend"] = round(float(c["len"] / max(chord, 1e-9) - 1), 3)   # 0 for straight
        c.update({k: v for k, v in sides(sm, {"p0": pts[max(0, mid - 1)].tolist(), "p1": pts[min(len(pts) - 1, mid + 1)].tolist()}).items() if k != "angle_deg"})
    return curves


def outline_from(edges, curves, spec, W, H, P):
    """The gel's outline from EDG_OUTLINE: pieces in order round the gel; consecutive straight pieces meet at
    their crossing when it is a real corner, anything else is joined end to end."""
    by = {str(e["id"]): {"id": e["id"], "pts": np.array([e["p0"], e["p1"]]), "straight": True} for e in edges}
    by.update({c["id"]: {"id": c["id"], "pts": np.array(c["pts"]), "straight": False} for c in curves})
    frame = {"T": [[0, 0], [W - 1, 0]], "B": [[0, H - 1], [W - 1, H - 1]], "L": [[0, 0], [0, H - 1]], "R": [[W - 1, 0], [W - 1, H - 1]]}
    by.update({k: {"id": k, "pts": np.array(v, float), "straight": True} for k, v in frame.items()})
    toks = [t for t in str(spec).replace(" ", "").split(",") if t]
    toks = [t.upper() if t.upper() in frame else t.lower() for t in toks]
    if len(toks) < 2 or len(set(toks)) != len(toks):
        raise gk.Refused("%s: EDG_OUTLINE names at least two different edges in order round the gel; got %r" % (TOOL, spec))
    missing = [t for t in toks if t not in by]
    if missing:
        raise gk.Refused("%s: EDG_OUTLINE names %s, not drawn this run" % (TOOL, ", ".join(missing)))
    pcs = [dict(by[t]) for t in toks]
    # orient: each piece runs from the end nearer the previous piece; the first toward the second
    a, b = pcs[0]["pts"], pcs[1]["pts"]
    if min(np.hypot(*(a[0] - b[0])), np.hypot(*(a[0] - b[-1]))) < min(np.hypot(*(a[-1] - b[0])), np.hypot(*(a[-1] - b[-1]))):
        pcs[0]["pts"] = a[::-1]
    for i in range(1, len(pcs)):
        e = pcs[i - 1]["pts"][-1]; p = pcs[i]["pts"]
        if np.hypot(*(p[-1] - e)) < np.hypot(*(p[0] - e)):
            pcs[i]["pts"] = p[::-1]
    reach = P["EDG_JOIN_REACH_FRAC"] * max(W, H)
    n = len(pcs)
    corner = [None] * n                                             # corner[i]: between piece i and i+1
    joins = []
    for i in range(n):
        A, B = pcs[i], pcs[(i + 1) % n]
        ea, sb = A["pts"][-1], B["pts"][0]
        kind, gap = "join", float(np.hypot(*(sb - ea)))
        fa, fb = A["id"] in frame, B["id"] in frame                  # the photo's border has no ends: any crossing will do

        def fits(pc, x, end, border):
            # a piece may be cut anywhere along itself; carried past its end only within reach, or any distance
            # when it runs to a picked photo border (the gel goes off the photo there)
            if pc["id"] in frame or border:
                return True
            p0, p1 = pc["pts"][0], pc["pts"][-1]
            L = np.hypot(*(p1 - p0)); t = (x - p0) @ (p1 - p0) / max(1e-9, L * L)
            return 0 <= t <= 1 or np.hypot(*(x - end)) <= reach
        if A["straight"] and B["straight"]:
            da, db = A["pts"][-1] - A["pts"][0], B["pts"][-1] - B["pts"][0]
            cosang = abs(da @ db) / max(1e-9, np.hypot(*da) * np.hypot(*db))
            if math.degrees(math.acos(min(1, cosang))) >= P["EDG_CORNER_MIN_DEG"]:
                x = meet({"p0": A["pts"][0], "p1": A["pts"][-1]}, {"p0": B["pts"][0], "p1": B["pts"][-1]})
                if x is not None and fits(A, x, ea, fb) and fits(B, x, sb, fa):
                    corner[i] = x; kind = "corner"
        elif A["straight"] != B["straight"]:
            # a straight edge meeting a curve: the straight one is cut (or carried on) to the point on its line
            # nearest the curve's end, if that is within reach
            S_, C_, cend = (A, B, sb) if A["straight"] else (B, A, ea)
            p0, p1 = S_["pts"][0], S_["pts"][-1]
            d = (p1 - p0) / max(1e-9, np.hypot(*(p1 - p0)))
            foot = p0 + ((cend - p0) @ d) * d
            send = ea if A["straight"] else sb
            if np.hypot(*(foot - cend)) <= reach and fits(S_, foot, send, False):
                corner[i] = foot; kind = "meet"
        joins.append({"after": A["id"], "before": B["id"], "kind": kind, "gap_frac": round(gap / max(W, H), 3),
                      "_seg": [tuple(map(float, ea)), tuple(map(float, sb))]})
    poly = []
    for i, pc in enumerate(pcs):
        pts = [tuple(x) for x in pc["pts"]]
        if corner[i - 1] is not None:
            if pc["straight"]:
                pts[0] = tuple(corner[i - 1])
            else:
                pts.insert(0, tuple(corner[i - 1]))
        if corner[i] is not None:
            if pc["straight"]:
                pts[-1] = tuple(corner[i])
            else:
                pts.append(tuple(corner[i]))
        for q in pts:
            if not poly or np.hypot(q[0] - poly[-1][0], q[1] - poly[-1][1]) > 0.5:
                poly.append((float(q[0]), float(q[1])))
    if np.hypot(poly[0][0] - poly[-1][0], poly[0][1] - poly[-1][1]) <= 0.5:
        poly.pop()
    return poly, [pc["id"] for pc in pcs], joins


def min_rect(poly):
    """The smallest rotated rectangle round the outline, corners ordered from top left, clockwise."""
    from isolate import hull
    h = np.array(hull([(round(x, 2), round(y, 2)) for x, y in poly]), float)
    best = None
    for i in range(len(h)):
        d = h[(i + 1) % len(h)] - h[i]
        th = math.atan2(d[1], d[0])
        R = np.array([[math.cos(th), math.sin(th)], [-math.sin(th), math.cos(th)]])
        r = h @ R.T
        lo, hi = r.min(0), r.max(0)
        ar = (hi - lo).prod()
        if best is None or ar < best[0]:
            best = (ar, R, lo, hi)
    _, R, lo, hi = best
    cs = np.array([[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]]) @ R
    c = cs.mean(0)
    q = sorted(cs.tolist(), key=lambda p: math.atan2(p[1] - c[1], p[0] - c[0]))
    s0 = int(np.argmin([p[0] + p[1] for p in q]))
    return [tuple(p) for p in q[s0:] + q[:s0]]


def polygon_area(poly):
    x = np.array([p[0] for p in poly]); y = np.array([p[1] for p in poly])
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def describe(rgb):
    h, s, v = colorsys.rgb_to_hsv(*(np.clip(rgb, 0, 255) / 255.0))
    return {"rgb": [int(x) for x in rgb], "hue": round(h * 360), "sat": round(s, 2), "val": round(v * 255)}


def sides(sm, e):
    """Mean colour 6 pixels either side of the edge, over its middle 80%."""
    H, W = sm.shape[:2]
    p0, p1 = np.array(e["p0"]), np.array(e["p1"])
    d = (p1 - p0) / np.linalg.norm(p1 - p0); n = np.array([-d[1], d[0]])
    s = np.linspace(0.1, 0.9, 30)
    base = p0[None] + s[:, None] * (p1 - p0)[None]
    out = {}
    for name, sg in (("side_a", 1), ("side_b", -1)):
        q = base + sg * 6 * n[None]
        xi = np.clip(np.rint(q[:, 0]).astype(int), 0, W - 1); yi = np.clip(np.rint(q[:, 1]).astype(int), 0, H - 1)
        out[name] = describe(np.median(sm[yi, xi], 0))
    out["angle_deg"] = round(math.degrees(math.atan2(d[1], d[0])) % 180, 1)
    return out


def meet(e, f):
    p, r = np.array(e["p0"]), np.array(e["p1"]) - np.array(e["p0"])
    q, s = np.array(f["p0"]), np.array(f["p1"]) - np.array(f["p0"])
    den = r[0] * s[1] - r[1] * s[0]
    if abs(den) < 1e-9:
        return None
    t = ((q - p)[0] * s[1] - (q - p)[1] * s[0]) / den
    return p + t * r


FRAME = ("T", "B", "L", "R")


def quad_from(edges, pick, W=None, H=None):
    """Four sides from EDG_PICK: edge numbers, or T, B, L, R for the photo's own top, bottom, left, right
    border (a gel running off the photo)."""
    ids = []
    for x in str(pick).replace(" ", "").upper().split(","):
        if not x:
            continue
        if x in FRAME:
            ids.append(x)
            continue
        try:
            ids.append(int(x))
        except ValueError:
            raise gk.Refused("%s: EDG_PICK is four edge numbers or T, B, L, R, as '3,7,12,R'; got %r" % (TOOL, pick))
    if len(ids) != 4 or len(set(ids)) != 4:
        raise gk.Refused("%s: EDG_PICK names exactly four different edges; got %r" % (TOOL, pick))
    by = {e["id"]: e for e in edges}
    if W is not None:
        by.update({"T": {"id": "T", "p0": [0.0, 0.0], "p1": [W - 1.0, 0.0]}, "B": {"id": "B", "p0": [0.0, H - 1.0], "p1": [W - 1.0, H - 1.0]},
                   "L": {"id": "L", "p0": [0.0, 0.0], "p1": [0.0, H - 1.0]}, "R": {"id": "R", "p0": [W - 1.0, 0.0], "p1": [W - 1.0, H - 1.0]}})
    missing = [i for i in ids if i not in by]
    if missing:
        raise gk.Refused("%s: EDG_PICK names edges %s, not drawn this run (1 to %d)" % (TOOL, missing, len(edges)))
    es = [by[i] for i in ids]
    mids = np.array([(np.array(e["p0"]) + np.array(e["p1"])) / 2 for e in es])
    c = mids.mean(0)
    order = np.argsort([math.atan2(m[1] - c[1], m[0] - c[0]) for m in mids])
    es = [es[i] for i in order]
    corners = []
    for i in range(4):
        m = meet(es[i - 1], es[i])
        if m is None:
            raise gk.Refused("%s: edges %d and %d are parallel, they make no corner" % (TOOL, es[i - 1]["id"], es[i]["id"]))
        corners.append(m)
    cc = np.mean(corners, 0)
    q = sorted(corners, key=lambda p: math.atan2(p[1] - cc[1], p[0] - cc[0]))
    s0 = int(np.argmin([p[0] + p[1] for p in q]))
    q = q[s0:] + q[:s0]
    angles = []
    for i in range(4):
        u, v = q[i - 1] - q[i], q[(i + 1) % 4] - q[i]
        angles.append(round(math.degrees(math.acos(np.clip(np.dot(u, v) / np.linalg.norm(u) / np.linalg.norm(v), -1, 1))), 1))
    return [tuple(map(float, p)) for p in q], [e["id"] for e in es], angles


def main(argv=None):
    a = _cli.parser(__doc__).parse_args(argv)
    P, preset = gk.resolve(a.params, a.set, TOOL)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    gk.guard_out(a.out, [a.photo], TOOL)
    st = _cli.stem(a.photo)
    im = ImageOps.exif_transpose(Image.open(a.photo)).convert("RGB")
    W0, H0 = im.size
    k = P["EDG_WORK"] / max(W0, H0)
    small = im.resize((max(1, round(W0 * k)), max(1, round(H0 * k))), Image.BILINEAR)
    arr = np.asarray(small, np.float32)
    edges, on, mag, ang = find_edges(arr, P)
    Hh, Ww = arr.shape[:2]
    sm = np.stack([box_mean(arr[..., c], int(P["EDG_SMOOTH_PX"])) for c in range(3)], -1)
    curves = find_curves(sm, mag, ang, edges, P)
    fx = lambda p: [round(p[0] / Ww, 4), round(p[1] / Hh, 4)]
    res = {"size": [W0, H0], "edge_pixels_frac": round(float(on.mean()), 4), "edges": [
        {**{kk: e[kk] for kk in ("id", "cover", "angle_deg", "side_a", "side_b")}, "len_frac": round(e["len"] / max(Ww, Hh), 3),
         "p0": fx(e["p0"]), "p1": fx(e["p1"])} for e in edges],
        "curves": [{"id": c["id"], "len_frac": round(c["len"] / max(Ww, Hh), 3), "bend": c["bend"], "side_a": c["side_a"],
                    "side_b": c["side_b"], "points": [fx(p) for p in c["pts"]]} for c in curves]}
    if str(P["EDG_PICK"]).strip() and str(P["EDG_OUTLINE"]).strip():
        raise gk.Refused("%s: set EDG_PICK (four straight sides) or EDG_OUTLINE (an outline in order), not both" % TOOL)
    q = poly = None
    used = set()
    if str(P["EDG_PICK"]).strip():
        q, order, angles = quad_from(edges, P["EDG_PICK"], Ww, Hh)
        used = set(map(str, order))
        res.update(found=True, sides=order, corner_angles_deg=angles, corners=[fx(p) for p in q])
    elif str(P["EDG_OUTLINE"]).strip():
        poly, order, joins = outline_from(edges, curves, P["EDG_OUTLINE"], Ww, Hh, P)
        used = set(map(str, order))
        q = min_rect(poly)
        res.update(found=True, sides=order, joins=joins, outline=[fx(p) for p in poly], corners=[fx(p) for p in q],
                   outline_area_frac=round(polygon_area(poly) / (Ww * Hh), 4),
                   rect_fill=round(polygon_area(poly) / max(1e-9, polygon_area(q)), 3))
    else:
        res.update(found=False, why="no EDG_PICK or EDG_OUTLINE: edges drawn and numbered only")
    # overlay: photo dimmed, every edge numbered (straight: 1, 2, ...; curves: c1, c2, ...); the picked in yellow
    ov = Image.fromarray((arr * 0.55).astype(np.uint8))
    d = ImageDraw.Draw(ov)
    def colour(i, key):
        return (255, 255, 0) if str(key) in used else PALETTE[i % len(PALETTE)]
    for i, e in enumerate(edges):
        d.line([tuple(e["p0"]), tuple(e["p1"])], fill=colour(i, e["id"]), width=4 if str(e["id"]) in used else 2)
    for i, c in enumerate(curves):
        d.line([tuple(p) for p in c["pts"]], fill=colour(i + 5, c["id"]), width=4 if c["id"] in used else 2)
    labels = [(np.array(e["p0"]) * 0.45 + np.array(e["p1"]) * 0.55, str(e["id"]), colour(i, e["id"])) for i, e in enumerate(edges)]
    labels += [(c["pts"][len(c["pts"]) // 2], c["id"], colour(i + 5, c["id"])) for i, c in enumerate(curves)]
    for m, tx, col in labels:
        d.rectangle([m[0] - 2, m[1] - 2, m[0] + 7 * len(tx) + 3, m[1] + 12], fill=(0, 0, 0))
        d.text((m[0] + 1, m[1]), tx, fill=col)
    if poly is not None:
        d.line(poly + [poly[0]], fill=(255, 255, 0), width=1)
        for j in res["joins"]:
            seg = j.pop("_seg")
            if j["kind"] == "join" and j["gap_frac"] > 0.002:
                d.line(seg, fill=(255, 60, 255), width=3)              # joins drawn magenta
        d.line(q + [q[0]], fill=(255, 140, 0), width=1)
    elif q is not None:
        d.line(q + [q[0]], fill=(255, 255, 0), width=1)
        for p in q:
            d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], outline=(255, 255, 0), width=2)
    op = os.path.join(a.out, "overlay_%s.png" % st)
    ov.save(op)
    files = {"overlay": op}
    if q is not None:
        src = im
        if poly is not None:                                         # outside the outline blacked out
            mask = Image.new("L", im.size, 0)
            ImageDraw.Draw(mask).polygon([(x / k, y / k) for x, y in poly], fill=255)
            src = Image.composite(im, Image.new("RGB", im.size, (0, 0, 0)), mask)
        gp = os.path.join(a.out, "gel_%s.png" % st)
        crop(src, [(x / k, y / k) for x, y in q], 0.0).save(gp)
        files["gel"] = gp
    res["photo"] = os.path.abspath(a.photo)
    jp = os.path.join(a.out, "edges_%s.json" % st)
    with open(jp, "w") as f:
        json.dump(res, f, indent=1)
    with open(os.path.join(a.out, "settings.json"), "w") as f:
        json.dump(gk.settings("edges.py", "edges", P, preset, [a.photo], a.params), f, indent=1)
    result = dict(file=jp, settings=os.path.join(a.out, "settings.json"), **files,
                  **{kk: res[kk] for kk in res if kk not in ("photo", "edges", "curves", "outline")}, n_edges=len(edges), n_curves=len(curves))
    print(json.dumps(result, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in result.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
