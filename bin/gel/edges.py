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
    thr = np.percentile(mag[mag > 0], P["EDG_STRENGTH_PCT"]) if (mag > 0).any() else 1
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
    return kept, on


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
    edges, on = find_edges(arr, P)
    res = {"size": [W0, H0], "edge_pixels_frac": round(float(on.mean()), 4), "edges": [
        {**{kk: e[kk] for kk in ("id", "cover", "angle_deg", "side_a", "side_b")}, "len_frac": round(e["len"] / max(arr.shape[:2]), 3),
         "p0": [round(e["p0"][0] / arr.shape[1], 4), round(e["p0"][1] / arr.shape[0], 4)],
         "p1": [round(e["p1"][0] / arr.shape[1], 4), round(e["p1"][1] / arr.shape[0], 4)]} for e in edges]}
    q = None
    if str(P["EDG_PICK"]).strip():
        q, order, angles = quad_from(edges, P["EDG_PICK"], arr.shape[1], arr.shape[0])
        res.update(found=True, sides=order, corner_angles_deg=angles,
                   corners=[[round(x / arr.shape[1], 4), round(y / arr.shape[0], 4)] for x, y in q])
    else:
        res.update(found=False, why="no EDG_PICK: edges drawn and numbered only")
    # overlay: photo dimmed, every edge numbered; the picked four in yellow
    ov = Image.fromarray((arr * 0.55).astype(np.uint8))
    d = ImageDraw.Draw(ov)
    picked = set(res.get("sides", []))
    for e in edges:
        col = (255, 255, 0) if e["id"] in picked else PALETTE[(e["id"] - 1) % len(PALETTE)]
        d.line([tuple(e["p0"]), tuple(e["p1"])], fill=col, width=4 if e["id"] in picked else 2)
    for e in edges:
        col = (255, 255, 0) if e["id"] in picked else PALETTE[(e["id"] - 1) % len(PALETTE)]
        m = (np.array(e["p0"]) * 0.45 + np.array(e["p1"]) * 0.55)
        tx = str(e["id"])
        d.rectangle([m[0] - 2, m[1] - 2, m[0] + 7 * len(tx) + 3, m[1] + 12], fill=(0, 0, 0))
        d.text((m[0] + 1, m[1]), tx, fill=col)
    if q is not None:
        d.line(q + [q[0]], fill=(255, 255, 0), width=1)
        for i, p in enumerate(q):
            d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], outline=(255, 255, 0), width=2)
    op = os.path.join(a.out, "overlay_%s.png" % st)
    ov.save(op)
    files = {"overlay": op}
    if q is not None:
        gp = os.path.join(a.out, "gel_%s.png" % st)
        crop(im, [(x / k, y / k) for x, y in q], 0.0).save(gp)
        files["gel"] = gp
    res["photo"] = os.path.abspath(a.photo)
    jp = os.path.join(a.out, "edges_%s.json" % st)
    with open(jp, "w") as f:
        json.dump(res, f, indent=1)
    with open(os.path.join(a.out, "settings.json"), "w") as f:
        json.dump(gk.settings("edges.py", "edges", P, preset, [a.photo], a.params), f, indent=1)
    result = dict(file=jp, settings=os.path.join(a.out, "settings.json"), **files,
                  **{kk: res[kk] for kk in res if kk not in ("photo", "edges")}, n_edges=len(edges))
    print(json.dumps(result, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in result.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
