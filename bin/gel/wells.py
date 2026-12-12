#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Every row of repeated shapes in a gel photo, numbered; the wells picked by eye, and the gel turned so they
sit level on top with the DNA running down (c11 gel.wells).

    bin/gel/wells.py PHOTO --out DIR [--params P] [--set WEL_...=VALUE ...] [--json]

Chris 2026-12-10: "you are looking for a particular shape, and repeats of them on a straight line. So, make
an algorithm that will find shapes in lines, draw over image, then pick the right ones by eye." As with
gel.edges, the measuring is the tool's and the choosing is a dial (WEL_PICK), set in the tuning loop
(bin/gel/tune.py --tool wells) with a note saying why that row is the wells. PHOTO is best the gel's crop
from gel.edges (gel_<photo>.png), where black outside the outline is ignored.

  1. shapes: at each size in WEL_SIZES (pixels at a long side of WEL_WORK), each pixel's square is compared
     with the squares of the same size one size away above, below, left and right. Where the centre is
     darker than all four (or brighter than all four; a straight edge, dark one side and bright the other, is
     not a shape),
     by WEL_MIN_Z times the photo's typical difference at that size, and more so than anywhere near, is a
     shape: dark ones are drawn as boxes, bright ones as circles. The strongest WEL_MAX_SHAPES are kept.
  2. a shape's look: the brightness in a small grid over it and its surround, so two shapes can be compared
     (1: the same pattern; 0: unrelated).
  3. rows: from each shape to a near one of the same kind (dark or bright), size within WEL_SIZE_RATIO and
     look at least WEL_SHAPE_MIN alike, the step between them is repeated both ways; a shape of the same kind
     and look within WEL_STEP_TOL of a step at each repeat joins the row (up to WEL_MAX_GAP repeats in a row
     may be empty: a missing or unloaded well). A row of at least WEL_MIN_WELLS shapes lying on a straight
     line is drawn, numbered R1, R2, ... strongest first (number of shapes x their contrast x how alike).
  4. DNA side: wells are cast near one end of the gel, so the DNA runs toward the side of the row with more
     gel. For each row, how far the gel (not black, not off the photo) runs out from its shapes on each side;
     the longer side is downstream, sure when it is at least 1.5 times the shorter (a gel cut off by the
     photo's edge can fool it: WEL_DOWN flip).
  3b. with WEL_COUNT = N (the wells counted by eye, Chris 2026-12-10: "first look at the gel and count how
     many there are, then your algorithm can be looking for a pattern of that many shapes that are equally
     spaced on a line"), steps 1 to 3 are replaced: along every line near the gel's two axes (within
     WEL_ANGLE_TOL_DEG), for every step that puts the N within WEL_SPAN of the gel's length, the N patches
     (3/4 of a step wide, 1/2 tall, shading removed) are compared with each other and with the patches halfway
     between them; where they are most alike each other and least like what lies between, whatever they look
     like (a dark slot, glints, speckle), is a row. (A straight edge is alike all along, gaps included, so it
     scores nothing.) The strongest distinct rows are drawn,
     scored by how alike (contrast_z is ten times the likeness, 0 to 10). Each row is then slid along itself onto
     the middle of its wells, but not across: the lanes repeat at the wells' spacing and would pull it down.
  3c. with WEL_READ (Chris 2026-12-11: "llm first, math second"), steps 1 to 3 are replaced by a reading
     of the wells by eye: a JSON file with "wells", the centres as pixels of PHOTO (read off a grid drawn by
     bin/gel/grid.py, --ruler or --tiles for a precise read). A well's centre is the middle of the
     incision's opening at the gel's surface (Chris 2026-12-11: "the rectangle where the surface of the
     incision exists"): the rim of the cut, not the walls or floor seen through the gel below it, and not
     the glow of DNA in or below the well, which in a photo at an angle sit off the opening. Where the wells
     have broken off (a gel torn along its well row), the break runs through them and each notch left in
     the torn edge is where a well was (Chris 2026-12-12: "just looking at the fragments of the break off, I
     can tell where the wells are"): put each centre in its notch, just beyond the edge, at the spacing the
     notches give, not along the edge at a spacing carried over from the wells that survive. And optionally "dna" (up, down, left or right in PHOTO: the way the DNA runs; else
     found as in step 4), "partial" (numbers of wells cut by the gel's edge, counted from 1 in "wells":
     the row is fitted to the whole wells and a partial well is put where the row says, since its middle
     is not seen), "confidence" and "notes", copied to the output. The row is fitted to the centres
     (WEL_READ_FIT: even, a straight row at one step; line; asread), and each centre's distance from the
     fit, in steps, is reported; one further than WEL_READ_TOL is listed off the row, a read to look at
     again. The row is the wells: no WEL_PICK is needed. On 17 gels Chris clicked, read this way without
     his clicks: 96 of his 99 wells within half a spacing, RMSD 0.15 of a spacing; the search's first row
     61, RMSD 0.28.
  5. with WEL_PICK naming a row (or rows joined with '+', where one row of wells is drawn as two), the wells
     are its shapes, numbered along it; the turn is the clockwise angle that puts the row level with the DNA
     side down (WEL_DOWN flip: the other side), and the photo is written turned.

Writes wells_<photo>.json, overlay_<photo>.png (every row drawn and numbered; the picked row's wells
numbered in yellow with an arrow to the DNA side), oriented_<photo>.png (when picked) and settings.json.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from numpy.lib.stride_tricks import sliding_window_view

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402
from isolate import box_mean  # noqa: E402

TOOL = "gel.wells"
PALETTE = [(255, 80, 80), (80, 200, 255), (120, 255, 120), (255, 160, 40), (220, 120, 255), (255, 255, 255),
           (60, 255, 220), (255, 120, 200), (170, 170, 255), (200, 255, 80)]
GRID = 9


def _max_filter(a, r):
    if r <= 0:
        return a
    p = np.pad(a, r, mode="edge")
    return sliding_window_view(sliding_window_view(p, 2 * r + 1, axis=0).max(-1), 2 * r + 1, axis=1).max(-1)


def _max_filter2(a, ry, rx):
    p = np.pad(a, ((ry, ry), (rx, rx)), mode="edge")
    return sliding_window_view(sliding_window_view(p, 2 * ry + 1, axis=0).max(-1), 2 * rx + 1, axis=1).max(-1)


def _robust_sd(v):
    v = v[np.isfinite(v)]
    if v.size == 0:
        return 1.0
    return max(1e-6, 1.4826 * float(np.median(np.abs(v - np.median(v)))))


def rect_mean(a, ry, rx):
    """Mean over a (2ry+1) x (2rx+1) rectangle, by summed-area table; edges use the part inside."""
    H, W = a.shape
    c = np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    y0 = np.clip(np.arange(H) - ry, 0, H); y1 = np.clip(np.arange(H) + ry + 1, 0, H)
    x0 = np.clip(np.arange(W) - rx, 0, W); x1 = np.clip(np.arange(W) + rx + 1, 0, W)
    s = c[y1][:, x1] - c[y0][:, x1] - c[y1][:, x0] + c[y0][:, x0]
    return s / ((y1 - y0)[:, None] * (x1 - x0)[None, :])


def _shift(a, dy, dx):
    """a moved so out[y, x] = a[y + dy, x + dx], edge values repeated."""
    H, W = a.shape
    ys = np.clip(np.arange(H) + dy, 0, H - 1); xs = np.clip(np.arange(W) + dx, 0, W - 1)
    return a[np.ix_(ys, xs)]


def shapes(L, valid, P):
    """Dark and bright rectangular shapes at every size and aspect: dicts x, y, w, h, s, dark, z."""
    widths = [float(v) for v in str(P["WEL_SIZES"]).split(",") if v.strip()]
    aspects = [float(v) for v in str(P["WEL_ASPECTS"]).split(",") if v.strip()]
    dims = set()
    for wd in widths:
        for asp in aspects:
            ht = wd / asp
            if ht >= 3:
                dims.add((int(round(wd)), int(round(ht))))
                dims.add((int(round(ht)), int(round(wd))))
    found = []
    vf = valid.astype(np.float32)
    for w, h in sorted(dims):
        rx, ry = max(0, w // 2), max(0, h // 2)
        cen = rect_mean(L, ry, rx)
        # the strips just beside it, half as thick, on all four sides; a shape is darker than ALL four (or
        # brighter than all): a straight edge, dark on one side and bright on the other, is not a shape
        qx, qy = max(1, w // 4), max(1, h // 4)
        sx = rect_mean(L, ry, max(0, qx // 2)); sy = rect_mean(L, max(0, qy // 2), rx)
        ox, oy = rx + 1 + qx // 2, ry + 1 + qy // 2
        side = np.stack([_shift(sx, 0, ox), _shift(sx, 0, -ox), _shift(sy, oy, 0), _shift(sy, -oy, 0)])
        dark = (side - cen).min(0)
        bright = (cen - side).min(0)
        mx, my = rx + qx + 2, ry + qy + 2
        ok = rect_mean(vf, my, mx) > 0.995
        ok[:my] = ok[-my:] = False; ok[:, :mx] = ok[:, -mx:] = False
        if not ok.any():
            continue
        sd = _robust_sd(np.concatenate([dark[ok], bright[ok]]))
        for is_dark, v in ((True, dark), (False, bright)):
            v = np.where(ok, v / sd, 0)
            vm = _max_filter2(v, ry + 1, rx + 1)                     # one shape per place at each size
            peak = (v >= vm) & (v >= P["WEL_MIN_Z"])
            ys, xs = np.nonzero(peak)
            here = sorted(({"x": float(x), "y": float(y), "w": w, "h": h, "s": math.sqrt(w * h), "dark": is_dark,
                            "z": float(v[y, x])} for y, x in zip(ys, xs)), key=lambda f: -f["z"])
            found += here[:int(P["WEL_MAX_SHAPES"])]
    return found


def strongest(sh):
    """One shape per place over all sizes (the strongest), for drawing."""
    kept = []
    for i in sorted(range(len(sh)), key=lambda i: -sh[i]["z"]):
        f = sh[i]
        if any(k["dark"] == f["dark"] and abs(k["x"] - f["x"]) < 0.6 * max(k["w"], f["w"])
               and abs(k["y"] - f["y"]) < 0.6 * max(k["h"], f["h"]) for k in kept):
            continue
        kept.append(f)
    return kept


def looks(L, sh):
    """Each shape's look: brightness on a GRID x GRID grid spanning three times its width and height."""
    H, W = L.shape
    t = np.linspace(-1.5, 1.5, GRID)
    out = np.zeros((len(sh), GRID * GRID), np.float32)
    for i, f in enumerate(sh):
        xs = np.clip(np.round(f["x"] + t * f["w"]).astype(int), 0, W - 1)
        ys = np.clip(np.round(f["y"] + t * f["h"]).astype(int), 0, H - 1)
        p = L[np.ix_(ys, xs)].ravel()
        p = p - p.mean()
        out[i] = p / max(1e-6, np.linalg.norm(p))
    return out


def _fit(pts):
    c = pts.mean(0)
    u = np.linalg.svd(pts - c)[2][0]
    return c, u


def _rows_in(X, Z, sim, size, idx, P):
    """Rows among shapes of one size and kind (indices idx into X): {frozenset(members): score}."""
    lo, hi = [float(v) for v in str(P["WEL_SPACING"]).split(",")]
    smin = P["WEL_SHAPE_MIN"]; tol = P["WEL_STEP_TOL"]; gapmax = int(P["WEL_MAX_GAP"])
    Xi = X[idx]
    dist = np.hypot(*(Xi[:, None, :] - Xi[None, :, :]).transpose(2, 0, 1))
    S = sim[np.ix_(idx, idx)]
    like = S >= smin
    pairok = like & (dist >= lo * size) & (dist <= hi * size)
    found = {}
    n = len(idx)
    for i in range(n):
        js = [j for j in np.argsort(dist[i]) if j != i and pairok[i, j]][:4]
        for j in js:
            members = [i, j]
            for direction in (1, -1):
                d = (Xi[j] - Xi[i]) * direction
                last = Xi[j] if direction == 1 else Xi[i]
                miss = 0
                pred = last + d
                cand = np.nonzero(like[i])[0]
                while True:
                    cc = [k for k in cand if k not in members]
                    if not cc:
                        break
                    dd = np.hypot(*(Xi[cc] - pred).T)
                    b = int(np.argmin(dd))
                    if dd[b] <= tol * np.hypot(*d):
                        k = cc[b]
                        members.append(k)
                        d = 0.5 * d + 0.5 * (Xi[k] - last) / (miss + 1)
                        last = Xi[k]; miss = 0
                        pred = last + d
                    else:
                        miss += 1
                        if miss > gapmax:
                            break
                        pred = pred + d
            if len(members) < P["WEL_MIN_WELLS"]:
                continue
            c, u = _fit(Xi[members])
            off = np.abs((Xi[members] - c) @ np.array([-u[1], u[0]]))
            if off.max() > tol * dist[i, j] * 1.5:
                continue
            key = frozenset(int(idx[m]) for m in members)
            if key not in found:
                found[key] = len(members) * float(np.mean(Z[list(key)])) * float(np.mean(S[np.ix_(members, members)]))
    return found


def rows(sh, look, P):
    """Straight, evenly stepped rows of like shapes, found among shapes of each size and kind separately:
    list of member-index lists, strongest first; a row lying on the same places as a stronger one is dropped."""
    if len(sh) < 2:
        return []
    X = np.array([[f["x"], f["y"]] for f in sh])
    Z = np.array([f["z"] for f in sh])
    sim = look @ look.T
    groups = {}
    for i, f in enumerate(sh):
        groups.setdefault((f["w"], f["h"], f["dark"]), []).append(i)
    found = {}
    for (w, h, _), idx in groups.items():
        if len(idx) >= P["WEL_MIN_WELLS"]:
            found.update(_rows_in(X, Z, sim, math.sqrt(w * h), np.array(idx), P))
    ranked = sorted(found.items(), key=lambda kv: -kv[1])

    def same_place(i, j):
        a, b = sh[i], sh[j]
        return abs(a["x"] - b["x"]) < 0.5 * max(a["w"], b["w"]) and abs(a["y"] - b["y"]) < 0.5 * max(a["h"], b["h"])
    out = []
    for key, score in ranked:
        if any(sum(any(same_place(i, j) for j in o) for i in key) >= 0.5 * len(key) for o in out):
            continue
        out.append(sorted(key))
        if len(out) >= P["WEL_MAX_ROWS"]:
            break
    return out


def describe(members, sh, look, valid):
    """A row's line, step, kind, likeness and how far the gel runs out from it on each side."""
    X = np.array([[sh[k]["x"], sh[k]["y"]] for k in members])
    c, u = _fit(X)
    t = (X - c) @ u
    order = np.argsort(t)
    members = [members[k] for k in order]; X = X[order]; t = t[order]
    steps = np.diff(t)
    step = float(np.median(steps)) if len(steps) else 1.0
    nrm = np.array([-u[1], u[0]])
    H, W = valid.shape
    side = []                                                       # how far the gel runs out from the row, each way
    for sgn in (1, -1):
        reach = []
        for p in X:
            r = 0.0
            while True:
                q = p + sgn * (r + 1) * nrm
                xi, yi = int(round(q[0])), int(round(q[1]))
                if not (0 <= xi < W and 0 <= yi < H and valid[yi, xi]):
                    break
                r += 1
            reach.append(r)
        side.append(float(np.median(reach)))
    sim = look[members] @ look[members].T
    return {"members": members, "X": X, "c": c, "u": u, "nrm": nrm, "step": step,
            "dark": bool(sh[members[0]]["dark"]), "alike": round(float(sim.mean()), 2),
            "size": float(np.median([sh[k]["s"] for k in members])),
            "z": round(float(np.mean([sh[k]["z"] for k in members])), 1), "gel_reach": side}


def _sample(a, xs, ys):
    """Bilinear samples of a at float coordinates (arrays of one shape); outside: edge values."""
    H, W = a.shape
    xs = np.clip(xs, 0, W - 1.001); ys = np.clip(ys, 0, H - 1.001)
    x0 = xs.astype(int); y0 = ys.astype(int); fx = xs - x0; fy = ys - y0
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
            + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


def combs(L, valid, P):
    """With WEL_COUNT = N (the wells counted by eye): every straight line, step and start where N patches at an
    even step look alike, whatever they look like. Returns the strongest distinct combs, each a dict with the N
    centres (work pixels), the step, the angle and the score (mean likeness of the N patches, 0 to 1)."""
    N = int(P["WEL_COUNT"])
    D = 16                                                          # the step, in pixels of the resampled strip
    H, W = L.shape
    lo, hi = [float(v) for v in str(P["WEL_SPAN"]).split(",")]
    tol = float(P["WEL_ANGLE_TOL_DEG"])
    angles = sorted(set(round(b + o, 2) for b in (0.0, 90.0) for o in np.arange(-tol, tol + 0.01, 0.5)))
    found = []
    for th in angles:
        t = math.radians(th)
        u = np.array([math.cos(t), math.sin(t)]); v = np.array([-math.sin(t), math.cos(t)])
        corners = np.array([[0, 0], [W, 0], [0, H], [W, H]], float)
        cu, cv = corners @ u, corners @ v
        extent = cu.max() - cu.min()
        d = lo * extent / max(1, N - 1)
        while d <= hi * extent / max(1, N - 1):
            s0 = d / D                                              # original pixels per resampled pixel
            sm = box_mean(L, int(s0 // 2)) if s0 >= 2 else L
            nj = int((cu.max() - cu.min()) / s0) + 1; ni = int((cv.max() - cv.min()) / s0) + 1
            jj, ii = np.meshgrid(np.arange(nj), np.arange(ni))
            px = cu.min() * u[0] + cv.min() * v[0] + jj * s0 * u[0] + ii * s0 * v[0]
            py = cu.min() * u[1] + cv.min() * v[1] + jj * s0 * u[1] + ii * s0 * v[1]
            inside = (px >= 0) & (px <= W - 1) & (py >= 0) & (py <= H - 1)
            Ls = _sample(sm, px, py)
            ok = inside & (_sample(valid.astype(np.float32), px, py) > 0.99)
            hp = Ls - box_mean(Ls, D)                               # high-passed: the pattern, not the shading
            hp = np.where(ok, hp, 0)
            h2 = hp[: ni // 2 * 2, : nj // 2 * 2].reshape(ni // 2, 2, nj // 2, 2).mean((1, 3))
            ok2 = ok[: ni // 2 * 2: 2, : nj // 2 * 2: 2]
            pw, ph = 6, 4                                           # a patch: 3/4 of the step wide, 1/2 tall
            if h2.shape[0] < ph or h2.shape[1] < pw + 8 * (N - 1):
                d *= 1.04
                continue
            win = sliding_window_view(h2, (ph, pw)).reshape(h2.shape[0] - ph + 1, h2.shape[1] - pw + 1, ph * pw)
            win = win - win.mean(-1, keepdims=True)
            nrm = np.linalg.norm(win, axis=-1)
            okw = ok2[ph // 2: ph // 2 + win.shape[0], pw // 2: pw // 2 + win.shape[1]]
            floor = float(np.median(nrm[okw])) if okw.any() else 1.0
            vec = win / np.maximum(nrm, max(floor, 1e-6))[..., None]
            span = 8 * (N - 1)
            Wc = vec.shape[1] - span
            S = np.zeros(vec.shape[:1] + (Wc, ph * pw)); sq = np.zeros((vec.shape[0], Wc)); allok = np.ones((vec.shape[0], Wc), bool)
            for k in range(N):
                part = vec[:, 8 * k: 8 * k + Wc]
                S += part; sq += (part ** 2).sum(-1); allok &= okw[:, 8 * k: 8 * k + Wc]
            Bt = np.zeros_like(S)                                    # the patches halfway between
            for k in range(N - 1):
                Bt += vec[:, 8 * k + 4: 8 * k + 4 + Wc]
            pair = ((S ** 2).sum(-1) - sq) / (N * (N - 1))
            cross = (S * Bt).sum(-1) / (N * (N - 1))
            # alike with each other, unlike what lies between: a straight edge or an even texture looks the same
            # everywhere along it, so its in-between patches are as alike as its wells and it scores nothing
            score = np.where(allok, pair - np.maximum(cross, 0), -1)
            # every one of the N patches must hold something: a row one place off the wells, with a patch on
            # plain gel, otherwise loses little (an empty patch adds nothing, but takes nothing away)
            ek = np.stack([nrm[:, 8 * k: 8 * k + Wc] for k in range(N)])
            score = np.where(score > 0, score * np.clip(ek.min(0) / np.maximum(0.5 * ek.mean(0), 1e-6), 0, 1), score)
            peak = (score >= _max_filter2(score, 3, 4)) & (score > 0.05)
            for a_, b_ in zip(*np.nonzero(peak)):
                ci = (a_ + ph / 2) * 2; cj0 = (b_ + pw / 2) * 2          # resampled pixel of the first patch's centre
                pts = []
                for k in range(N):
                    cj = cj0 + 16 * k
                    pts.append([cu.min() * u[0] + cv.min() * v[0] + cj * s0 * u[0] + ci * s0 * v[0],
                                cu.min() * u[1] + cv.min() * v[1] + cj * s0 * u[1] + ci * s0 * v[1]])
                found.append({"score": float(score[a_, b_]), "angle": th, "step": d, "pts": np.array(pts),
                              "dark": bool(np.mean([h2[min(h2.shape[0] - 1, int(a_ + ph / 2)), min(h2.shape[1] - 1, int(b_ + pw / 2 + 8 * k))]
                                                    for k in range(N)]) < 0)})
            d *= 1.04
    found.sort(key=lambda c: -c["score"])
    out = []
    for c in found:                                                 # distinct: not half or more on the places of a stronger one
        if any(sum(np.min(np.hypot(*(o["pts"] - p).T)) < 0.5 * min(c["step"], o["step"]) for p in c["pts"]) >= 0.5 * len(c["pts"])
               for o in out):
            continue
        out.append(c)
        if len(out) >= P["WEL_MAX_ROWS"]:
            break
    for c in out:
        _centre(L, valid, c)
        _align(L, c)
    return out


def _align(L, c, rounds=4):
    """Align and average: the N patches of a row, a step square each, are averaged into this gel's own well;
    each well is then slid (a quarter step at most each round, 0.4 in all) to where its patch best matches
    the average of the others, and an evenly spaced straight row is fitted through where they went. The
    search's angle and step are on a coarse grid and its place along the row on the sharpest edge the wells
    share; this sets angle and step from every well's own place."""
    N = len(c["pts"])
    if N < 3:
        return
    d = c["step"]; pts0 = c["pts"].astype(float); pts = pts0.copy()
    u = (pts[-1] - pts[0]) / max(1e-9, np.hypot(*(pts[-1] - pts[0]))); v = np.array([-u[1], u[0]])
    Hp = L - box_mean(L, max(2, int(d)))
    g = np.linspace(-0.5 * d, 0.5 * d, 13); gu, gv = np.meshgrid(g, g)
    off = np.linspace(-0.25 * d, 0.25 * d, 11); ou, ov = np.meshgrid(off, off)
    def patch(q):
        x = _sample(Hp, q[0] + gu * u[0] + gv * v[0], q[1] + gu * u[1] + gv * v[1]).ravel()
        x = x - x.mean(); return x / max(np.linalg.norm(x), 1e-6)
    for _ in range(rounds):
        P_ = np.array([patch(q) for q in pts]); tot = P_.sum(0)
        new = []
        for i, q in enumerate(pts):
            T = tot - P_[i]; T = T / max(np.linalg.norm(T), 1e-6)
            best, bq = -2.0, q
            for du, dv in zip(ou.ravel(), ov.ravel()):
                cand = q + du * u + dv * v
                if np.hypot(*(cand - pts0[i])) > 0.4 * d:
                    continue
                r = patch(cand) @ T
                if r > best:
                    best, bq = r, cand
            new.append(bq)
        pts = np.array(new)
    k = np.arange(N)
    A = np.vstack([k, np.ones(N)]).T                                # evenly spaced, straight: centre = a + k * s
    sx, ax = np.linalg.lstsq(A, pts[:, 0], rcond=None)[0]; sy, ay = np.linalg.lstsq(A, pts[:, 1], rcond=None)[0]
    c["pts"] = np.stack([ax + k * sx, ay + k * sy], 1)
    c["step"] = float(np.hypot(sx, sy))
    c["angle"] = float(np.degrees(np.arctan2(sy, sx)) % 180)


def _centre(L, valid, c):
    """Slide a comb along its row so each patch sits on the middle of its well: the detail round all N wells,
    added up, is centred within half a step each way. It is not moved across the row: the lanes below the
    wells repeat at the same spacing and carry the most detail, so any centre of detail across the row sinks
    onto the wells' lower lip or the lanes. Against Chris's 99 clicked wells the search's own height is
    unbiased (mean 0.03 of a step off); sliding across by detail made it 0.26 off."""
    d = c["step"]; pts = c["pts"]
    u = (pts[-1] - pts[0]) / max(1e-9, np.hypot(*(pts[-1] - pts[0]))); v = np.array([-u[1], u[0]])
    E = np.abs(L - box_mean(L, max(2, int(d / 2))))
    tu, tv = np.meshgrid(np.linspace(-0.45 * d, 0.45 * d, 25), np.linspace(-0.3 * d, 0.3 * d, 13))
    for _ in range(3):
        acc = np.zeros_like(tu)
        for p in pts:
            acc += _sample(E, p[0] + tu * u[0] + tv * v[0], p[1] + tu * u[1] + tv * v[1])
        acc = np.maximum(acc - np.median(acc), 0)
        if acc.sum() <= 0:
            break
        pts = pts + (acc * tu).sum() / acc.sum() * u
    c["pts"] = pts


def read_wells(path, k, P):
    """The wells read by eye (WEL_READ): the centres in work pixels, fitted (WEL_READ_FIT), and the check."""
    try:
        with open(path) as f:
            rd = json.load(f)
    except (OSError, ValueError) as e:
        raise gk.Refused("%s: WEL_READ: cannot read %s (%s)" % (TOOL, path, e))
    X = np.array(rd.get("wells", []), float).reshape(-1, 2) * k
    if len(X) < 2:
        raise gk.Refused("%s: WEL_READ: %s has %d wells; at least 2 are needed for a row" % (TOOL, path, len(X)))
    dna = str(rd.get("dna", "auto")).lower()
    if dna not in ("auto", "up", "down", "left", "right"):
        raise gk.Refused("%s: WEL_READ: dna is one of auto/up/down/left/right, got %r" % (TOOL, dna))
    part = rd.get("partial", [])                                    # wells cut by the gel's edge: their middle is not seen
    try:
        part = sorted(set(int(j) for j in part))
    except (TypeError, ValueError):
        raise gk.Refused("%s: WEL_READ: partial lists well numbers (1 is the first in wells), got %r" % (TOOL, part))
    if any(j < 1 or j > len(X) for j in part):
        raise gk.Refused("%s: WEL_READ: partial %s names wells outside 1 to %d" % (TOOL, part, len(X)))
    whole = np.array([j + 1 not in part for j in range(len(X))])
    if whole.sum() < 2:
        raise gk.Refused("%s: WEL_READ: at least 2 wells must be whole (not partial) to fit a row" % TOOL)
    c, u = _fit(X[whole])
    t = (X - c) @ u
    o = np.argsort(t); X = X[o]; t = t[o]; whole = whole[o]
    i = np.arange(len(X)) - (len(X) - 1) / 2
    A = np.c_[np.ones(len(X)), i]
    even = A @ np.linalg.lstsq(A[whole], X[whole], rcond=None)[0]   # a straight row at one step, fitted to the whole wells
    step = float(np.linalg.norm(even[-1] - even[0]) / (len(X) - 1)) if len(X) > 1 else 1.0
    off = np.linalg.norm(X - even, axis=1) / max(step, 1e-6)
    fit = P["WEL_READ_FIT"]
    pts = even if fit == "even" else (c + np.outer(t, u) if fit == "line" else X.copy())
    pts[~whole] = even[~whole]                                      # a partial well sits where the row puts it
    gaps = np.diff(t[whole])
    check = {"from_fit_steps": [round(float(v), 3) for v in off],
             "off_row": [int(j) + 1 for j in np.nonzero((off > float(P["WEL_READ_TOL"])) & whole)[0]],
             "partial": [int(j) + 1 for j in np.nonzero(~whole)[0]],
             "gap_spread": round(float((gaps.max() - gaps.min()) / max(step, 1e-6)), 3) if len(gaps) else 0.0}
    return pts, step, dna, check, {kk: rd[kk] for kk in ("confidence", "notes") if kk in rd}


def picked(spec, rws, sh, look, valid):
    names = [s.strip() for s in str(spec).split("+") if s.strip()]
    ids = {"R%d" % (i + 1): r for i, r in enumerate(rws)}
    bad = [s for s in names if s.upper() not in ids]
    if bad:
        raise gk.Refused("%s: WEL_PICK names rows that were not drawn: %s (drawn: %s)" % (TOOL, ", ".join(bad), ", ".join(ids) or "none"))
    members = sorted(set(k for s in names for k in ids[s.upper()]))
    return [s.upper() for s in names], describe(members, sh, look, valid)


def main(argv=None):
    a = _cli.parser(__doc__).parse_args(argv)
    P, preset = gk.resolve(a.params, a.set, TOOL)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    gk.guard_out(a.out, [a.photo], TOOL)
    st = _cli.stem(a.photo)
    im = ImageOps.exif_transpose(Image.open(a.photo)).convert("RGB")
    W0, H0 = im.size
    k = P["WEL_WORK"] / max(W0, H0)
    small = im.resize((max(1, round(W0 * k)), max(1, round(H0 * k))), Image.BILINEAR)
    arr = np.asarray(small, np.float32)
    Hh, Ww = arr.shape[:2]
    L = box_mean(arr.mean(-1), 1)
    valid = arr.max(-1) > 6                                          # black outside a gel.edges outline is not gel
    reading = None
    if str(P["WEL_READ"]).strip():
        # the wells read by eye: one row, fitted to the centres read, and it is the pick
        pts, step, dna, check, said = read_wells(P["WEL_READ"], k, P)
        sh = [{"x": float(p[0]), "y": float(p[1]), "w": int(0.75 * step), "h": int(0.5 * step), "s": 0.6 * step,
               "dark": True, "z": 0.0} for p in pts]
        rws = [list(range(len(sh)))]
        look = looks(L, sh)
        reading = {"file": os.path.abspath(P["WEL_READ"]), "fit": P["WEL_READ_FIT"], "dna": dna, **check, **said}
    elif int(P["WEL_COUNT"]) >= 2:
        # the count known: the strongest combs of N alike patches, each drawn as a row of N shapes
        sh, rws = [], []
        for c in combs(L, valid, P):
            idx = []
            for p in c["pts"]:
                idx.append(len(sh))
                sh.append({"x": float(p[0]), "y": float(p[1]), "w": int(0.75 * c["step"]), "h": int(0.5 * c["step"]),
                           "s": 0.6 * c["step"], "dark": c["dark"], "z": round(10 * c["score"], 2)})
            rws.append(idx)
        look = looks(L, sh) if sh else np.zeros((0, GRID * GRID), np.float32)
    else:
        sh = shapes(L, valid, P)
        look = looks(L, sh)
        rws = rows(sh, look, P)
    descs = [describe(r, sh, look, valid) for r in rws]
    fx = lambda p: [round(float(p[0]) / Ww, 4), round(float(p[1]) / Hh, 4)]
    res = {"size": [W0, H0], "n_shapes": len(sh), "rows": [
        {"id": "R%d" % (i + 1), "n": len(d["members"]), "kind": "dark" if d["dark"] else "bright", "alike": d["alike"],
         "contrast_z": d["z"], "step_frac": round(d["step"] / max(Ww, Hh), 4),
         "angle_deg": round(math.degrees(math.atan2(d["u"][1], d["u"][0])) % 180, 1),
         "gel_side_ratio": round(max(d["gel_reach"]) / max(1.0, min(d["gel_reach"])), 2),
         "centres": [fx(p) for p in d["X"]]} for i, d in enumerate(descs)]}
    pick = None
    if reading is not None and str(P["WEL_PICK"]).strip():
        raise gk.Refused("%s: WEL_READ gives the wells; leave WEL_PICK empty" % TOOL)
    if str(P["WEL_PICK"]).strip() or reading is not None:
        names, pick = picked(P["WEL_PICK"] or "R1", rws, sh, look, valid)
        a_, b_ = pick["gel_reach"]
        n = pick["nrm"] * (1 if a_ >= b_ else -1)
        auto_ratio = max(a_, b_) / max(1.0, min(a_, b_))
        said_dna = reading["dna"] if reading is not None else "auto"
        if said_dna != "auto":                                      # the way the DNA runs, as read by eye
            dv = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}[said_dna]
            n = pick["nrm"] * (1 if pick["nrm"] @ np.array(dv) >= 0 else -1)
        if P["WEL_DOWN"] == "flip":
            n = -n
        u = pick["u"]
        if u @ np.array([n[1], -n[0]]) < 0:                        # wells numbered left to right once turned (image y runs down)
            u = -u
        X = pick["X"] if (pick["X"][-1] - pick["X"][0]) @ u > 0 else pick["X"][::-1]
        phi = math.degrees(math.atan2(n[1], n[0]))
        turn = (90 - phi + 180) % 360 - 180                         # clockwise, as seen
        res.update(found=True, rows_picked=names, n_wells=len(X), kind="dark" if pick["dark"] else "bright",
                   wells=[fx(p) for p in X], well_size_frac=round(pick["size"] / max(Ww, Hh), 4),
                   step_frac=round(pick["step"] / max(Ww, Hh), 4), turn_cw_deg=round(turn, 1),
                   dna_side=("read by eye" if reading is not None and reading["dna"] != "auto" else "auto") + ("" if P["WEL_DOWN"] == "auto" else ", flipped by hand"),
                   dna_side_ratio=round(auto_ratio, 2), dna_side_sure=bool(auto_ratio >= 1.5))
        if reading is not None:
            res["reading"] = reading
    else:
        res.update(found=False, why="no WEL_PICK: rows drawn and numbered only")
    # overlay: every row in its own colour (boxes: dark shapes, circles: bright), numbered; the picked in yellow
    ov = Image.fromarray((arr * 0.55).astype(np.uint8))
    d = ImageDraw.Draw(ov)
    for f in strongest(sh):                                         # every shape, faint (the strongest size at each place)
        rx, ry = f["w"] / 2, f["h"] / 2
        (d.rectangle if f["dark"] else d.ellipse)([f["x"] - rx, f["y"] - ry, f["x"] + rx, f["y"] + ry], outline=(90, 90, 90))
    pickset = set(pick["members"]) if pick else set()
    for i, ds in enumerate(descs):
        mine = set(ds["members"]) <= pickset and pick is not None
        col = (255, 255, 0) if mine else PALETTE[i % len(PALETTE)]
        w = 3 if mine else 1
        d.line([tuple(ds["X"][0]), tuple(ds["X"][-1])], fill=col, width=w)
        for p, kk in zip(ds["X"], ds["members"]):
            rx, ry = sh[kk]["w"] / 2 + 1, sh[kk]["h"] / 2 + 1
            (d.rectangle if ds["dark"] else d.ellipse)([p[0] - rx, p[1] - ry, p[0] + rx, p[1] + ry], outline=col, width=w + 1)
        m = ds["X"][0] - ds["nrm"] * (ds["size"] + 8) - ds["u"] * 4
        tx = "R%d" % (i + 1)
        d.rectangle([m[0] - 2, m[1] - 2, m[0] + 7 * len(tx) + 3, m[1] + 12], fill=(0, 0, 0))
        d.text((m[0] + 1, m[1]), tx, fill=col)
    files = {}
    if pick is not None:
        X = np.array([[p[0] * Ww, p[1] * Hh] for p in res["wells"]])
        for j, p in enumerate(X, 1):
            d.text((p[0] - 3 - n[0] * (pick["size"] + 6), p[1] - 6 - n[1] * (pick["size"] + 6)), str(j), fill=(255, 255, 0))
        c = X.mean(0)
        tip = c + n * 3 * pick["step"]
        d.line([tuple(c), tuple(tip)], fill=(120, 255, 120), width=3)
        hd = 0.6 * pick["step"]
        for sgn in (1, -1):
            back = tip - n * hd + sgn * np.array([-n[1], n[0]]) * hd * 0.6
            d.line([tuple(tip), tuple(back)], fill=(120, 255, 120), width=3)
        d.text(tuple(tip + n * 6), "DNA", fill=(120, 255, 120))
        op = os.path.join(a.out, "oriented_%s.png" % st)
        im.rotate(-res["turn_cw_deg"], expand=True, resample=Image.BICUBIC).save(op)
        files["oriented"] = op
    ovp = os.path.join(a.out, "overlay_%s.png" % st)
    ov.save(ovp)
    files = {"overlay": ovp, **files}
    res["photo"] = os.path.abspath(a.photo)
    jp = os.path.join(a.out, "wells_%s.json" % st)
    with open(jp, "w") as f:
        json.dump(res, f, indent=1)
    with open(os.path.join(a.out, "settings.json"), "w") as f:
        json.dump(gk.settings("wells.py", "wells", P, preset, [a.photo], a.params), f, indent=1)
    result = dict(file=jp, settings=os.path.join(a.out, "settings.json"), **files,
                  **{kk: res[kk] for kk in res if kk not in ("photo", "rows")}, n_rows=len(rws))
    print(json.dumps(result, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in result.items()))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except gk.Refused as e:
        raise SystemExit(str(e))
