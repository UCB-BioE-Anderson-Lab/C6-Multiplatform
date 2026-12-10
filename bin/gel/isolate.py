#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Cut the gel out of a photo as one four-sided shape, by a colour range (c11 gel.isolate).

    bin/gel/isolate.py PHOTO --out DIR [--params P] [--set ISO_...=VALUE ...] [--json]

Chris 2026-12-09: approach the gel as the plates were approached. An edge detector looks for the edges
of the region inside a colour range; the photo's overall colour histogram says where the colours are;
the ranges are dials, and the loop (bin/gel/tune.py --tool isolate) adjusts them, looking at the result,
until the gel alone is isolated; then the photo is cropped to the gel.

  1. histogram: hue of every coloured pixel (saturation at least 0.15), weighted by saturation, in 5 degree
     bins; its peaks are listed and drawn with the range in force.
  1b. lighting (ISO_FLAT_PX, off at 0): each pixel divided by the mean brightness around it, so slow
     changes of light (a shadow across half the gel, a hotspot) stop moving the gel in and out of range.
  2. range: a pixel is in range when its hue is in ISO_HUE_MIN..ISO_HUE_MAX, saturation at least
     ISO_SAT_MIN and brightness in ISO_VAL_MIN..ISO_VAL_MAX.
  3. region: in-range pixels closed (ISO_CLOSE_PX), opened (ISO_OPEN_PX), holes filled; the regions are
     cut apart where the range ends, which is the edge sought; ISO_PICK names which region is the gel.
  4. four sides: the largest four-sided shape with corners on the region's convex outline; then, with
     ISO_SIDES 'edges', each side is refitted to the real edge: at ISO_EDGE_SAMPLES points along it, the
     strongest colour change along the side's normal within ISO_EDGE_SEARCH_FRAC; a line is fitted through
     those points, dropping any further than ISO_EDGE_TOL_PX from it (a label overhanging one stretch of
     the edge, a notch), and the corners are where the fitted lines meet. A side whose points do not agree
     (fewer than ISO_EDGE_KEEP_MIN kept) stays where the outline put it. The overlay shows the outline's
     sides thin, the fitted sides thick, kept edge points green and dropped ones red.
  5. crop: the four-sided shape warped to an upright rectangle, the long side vertical (no claim yet about
     which end holds the wells: that is the next tool's job).

Writes isolate_<photo>.json (corners as fractions of the photo, region size, the histogram's peaks),
histogram_<photo>.png, overlay_<photo>.png (in-range pixels tinted, the chosen region's outline, the four
sides), gel_<photo>.png (the crop) and settings.json.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402

TOOL = "gel.isolate"


def _filt(a, n, fn):
    if n <= 0:
        return a
    sw = np.lib.stride_tricks.sliding_window_view
    a = fn(sw(np.pad(a, ((0, 0), (n, n)), mode="edge"), 2 * n + 1, axis=1), -1)
    return fn(sw(np.pad(a, ((n, n), (0, 0)), mode="edge"), 2 * n + 1, axis=0), -1)


def components(mask):
    """Connected regions (4-neighbour), by repeated row-run union: labels array and count."""
    H, W = mask.shape
    lab = np.zeros((H, W), np.int32)
    parent = [0]

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for y in range(H):
        row = mask[y]
        x = 0
        while x < W:
            if not row[x]:
                x += 1
                continue
            x0 = x
            while x < W and row[x]:
                x += 1
            above = set(lab[y - 1, x0:x][lab[y - 1, x0:x] > 0].tolist()) if y else set()
            if above:
                roots = sorted({find(a) for a in above})
                r = roots[0]
                for o in roots[1:]:
                    parent[o] = r
            else:
                parent.append(len(parent)); r = len(parent) - 1
            lab[y, x0:x] = r
    roots = np.array([find(i) for i in range(len(parent))])
    uniq, inv = np.unique(roots, return_inverse=True)
    lab = inv[lab]
    return lab, len(uniq) - 1


def fill_holes(m):
    lab, n = components(~m)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    return m | ((lab > 0) & ~np.isin(lab, list(border)))


def hull(pts):
    pts = sorted(set(map(tuple, pts)))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def area(poly):
    x = np.array([p[0] for p in poly], float); y = np.array([p[1] for p in poly], float)
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def biggest_quad(h):
    """The largest-area quadrilateral with corners on the hull (hull thinned to at most 48 points)."""
    if len(h) > 48:
        step = len(h) / 48.0
        h = [h[int(i * step)] for i in range(48)]
    n = len(h)
    if n < 4:
        return None
    best, bq = -1, None
    for i in range(n):
        for k in range(i + 2, n):
            # best j between i and k, best l between k and i (independent given the diagonal i-k)
            bj = max(range(i + 1, k), key=lambda j: area([h[i], h[j], h[k]]))
            ls = list(range(k + 1, n)) + list(range(0, i))
            if not ls:
                continue
            bl = max(ls, key=lambda l: area([h[k], h[l], h[i]]))
            a = area([h[i], h[bj], h[k]]) + area([h[k], h[bl], h[i]])
            if a > best:
                best, bq = a, [h[i], h[bj], h[k], h[bl]]
    return bq


def hsv(rgb):
    a = np.asarray(Image.fromarray(rgb.astype(np.uint8)).convert("HSV"), np.float32)
    return a[..., 0] * 360.0 / 255.0, a[..., 1] / 255.0, a[..., 2]


def hue_in(h, lo, hi):
    return (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)


def histogram(H, S, P):
    m = S >= 0.15
    hist, edges = np.histogram(H[m], bins=72, range=(0, 360), weights=S[m])
    hist = hist / max(hist.sum(), 1e-9)
    peaks = []
    for i in range(72):
        if hist[i] >= 0.02 and hist[i] >= hist[i - 1] and hist[i] >= hist[(i + 1) % 72]:
            peaks.append({"hue": float(edges[i] + 2.5), "share": round(float(hist[i]), 3)})
    peaks.sort(key=lambda p: -p["share"])
    return hist, peaks, float(m.mean())


def draw_hist(hist, P, path):
    W, Hh = 720, 200
    im = Image.new("RGB", (W, Hh + 30), (20, 20, 24))
    d = ImageDraw.Draw(im)
    lo, hi = P["ISO_HUE_MIN"], P["ISO_HUE_MAX"]
    for x in range(W):
        hue = x / 2.0
        if hue_in(np.array([hue]), lo, hi)[0]:
            d.line([(x, 0), (x, Hh)], fill=(60, 60, 70))
    top = max(hist.max(), 1e-9)
    for i, v in enumerate(hist):
        col = Image.new("HSV", (1, 1), (int(i * 5 * 255 / 360), 255, 255)).convert("RGB").getpixel((0, 0))
        h = int(v / top * (Hh - 10))
        d.rectangle([i * 10, Hh - h, i * 10 + 8, Hh], fill=col)
    for deg in range(0, 361, 30):
        d.text((deg * 2 - 6, Hh + 8), str(deg), fill=(200, 200, 200))
    d.text((6, 4), "hue %g..%g, sat >= %g, val %g..%g" % (lo, hi, P["ISO_SAT_MIN"], P["ISO_VAL_MIN"], P["ISO_VAL_MAX"]), fill=(255, 255, 255))
    im.save(path)


def box_mean(a, r):
    """Mean over a (2r+1) square, by summed-area table; edges use the part of the square inside."""
    if r <= 0:
        return a
    H, W = a.shape
    c = np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    y0 = np.clip(np.arange(H) - r, 0, H); y1 = np.clip(np.arange(H) + r + 1, 0, H)
    x0 = np.clip(np.arange(W) - r, 0, W); x1 = np.clip(np.arange(W) + r + 1, 0, W)
    s = c[y1][:, x1] - c[y0][:, x1] - c[y1][:, x0] + c[y0][:, x0]
    return s / ((y1 - y0)[:, None] * (x1 - x0)[None, :])


def flatten(a, r):
    """RGB divided by the local mean brightness, scaled so a pixel as bright as its surround has value 128."""
    v = a.max(2)
    m = box_mean(v, int(r))
    return np.clip(a * (128.0 / np.maximum(m, 4.0))[..., None], 0, 255)


def _line(pts):
    """Total least squares line through points: (centre, unit direction), and each point's distance from it."""
    c = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - c)
    d = vt[0]
    n = np.array([-d[1], d[0]])
    return c, d, np.abs((pts - c) @ n)


def _meet(c1, d1, c2, d2):
    A = np.array([d1, -d2]).T
    if abs(np.linalg.det(A)) < 1e-6:
        return None
    t = np.linalg.solve(A, c2 - c1)
    return c1 + t[0] * d1


def fit_sides(a, q, P):
    """Refit each side of the four-sided shape q (work pixels) to the strongest colour edge near it.
    Returns the new corners and, per side, the edge points kept and dropped and whether it was refitted."""
    H, W = a.shape[:2]
    sm = box_mean(a[..., 0], 1), box_mean(a[..., 1], 1), box_mean(a[..., 2], 1)
    img = np.stack(sm, -1)
    qa = np.array(q, float)
    mean_side = np.mean([np.linalg.norm(qa[i] - qa[(i + 1) % 4]) for i in range(4)])
    D = max(3, int(P["ISO_EDGE_SEARCH_FRAC"] * mean_side))
    N = int(P["ISO_EDGE_SAMPLES"])
    cen = qa.mean(0)
    lines, sides = [], []
    for i in range(4):
        p0, p1 = qa[i], qa[(i + 1) % 4]
        d = (p1 - p0) / max(1e-9, np.linalg.norm(p1 - p0))
        n = np.array([-d[1], d[0]])
        if np.dot(cen - p0, n) > 0:
            n = -n                                              # normal points outward
        s = np.linspace(0.1, 0.9, N)
        base = p0[None] + s[:, None] * (p1 - p0)[None]          # N x 2
        t = np.arange(-D, D + 1)
        pts = base[:, None, :] + t[None, :, None] * n[None, None, :]
        xi = np.clip(np.rint(pts[..., 0]).astype(int), 0, W - 1); yi = np.clip(np.rint(pts[..., 1]).astype(int), 0, H - 1)
        prof = img[yi, xi]                                       # N x T x 3
        g = np.linalg.norm(np.diff(prof, axis=1), axis=2)        # N x (T-1)
        inside = (pts[..., 0] >= 0) & (pts[..., 0] < W) & (pts[..., 1] >= 0) & (pts[..., 1] < H)
        g = np.where(inside[:, 1:] & inside[:, :-1], g, 0)
        j = g.argmax(1)
        strength = g[np.arange(N), j]
        found = base + (t[j] + 0.5)[:, None] * n[None]
        ok = strength >= 0.5 * np.median(strength[strength > 0]) if (strength > 0).any() else np.zeros(N, bool)
        keep = ok.copy()
        for _ in range(4):
            if keep.sum() < 3:
                break
            c, dd, r = _line(found[keep])
            tol = max(float(P["ISO_EDGE_TOL_PX"]), 0.5)
            new = ok & (np.abs((found - c) @ np.array([-dd[1], dd[0]])) <= tol)
            if (new == keep).all():
                break
            keep = new
        if keep.sum() >= max(3, P["ISO_EDGE_KEEP_MIN"] * N):
            c, dd, _ = _line(found[keep])
            lines.append((c, dd)); fitted = True
        else:
            lines.append((p0, d)); fitted = False
        sides.append({"fitted": fitted, "kept": found[keep].tolist(), "dropped": found[~keep].tolist(), "kept_frac": round(float(keep.mean()), 2)})
    out = []
    for i in range(4):
        m = _meet(*lines[(i - 1) % 4], *lines[i])
        out.append(qa[i] if m is None or np.linalg.norm(m - qa[i]) > 3 * D else m)
    return [tuple(map(float, p)) for p in out], sides


def crop(im, q, pad):
    c = np.mean(q, 0)
    q = [tuple(c + (np.array(p) - c) * (1 + 2 * pad)) for p in q]
    side = [math.dist(q[i], q[(i + 1) % 4]) for i in range(4)]
    w, h = int((side[0] + side[2]) / 2), int((side[1] + side[3]) / 2)
    # PIL QUAD: upper-left, lower-left, lower-right, upper-right of the source
    tl, tr, br, bl = q
    g = im.transform((max(1, w), max(1, h)), Image.QUAD, (*tl, *bl, *br, *tr), resample=Image.BICUBIC)
    if g.width > g.height:
        g = g.rotate(90, expand=True)
    return g


def main(argv=None):
    ap = _cli.parser(__doc__)
    a = ap.parse_args(argv)
    P, preset = gk.resolve(a.params, a.set, TOOL)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    gk.guard_out(a.out, [a.photo], TOOL)
    st = _cli.stem(a.photo)
    im = ImageOps.exif_transpose(Image.open(a.photo)).convert("RGB")
    W0, H0 = im.size
    k = P["ISO_WORK"] / max(W0, H0)
    _, arr, rng, reg, q, res = isolate_from(im, P)
    q0, sides = res.pop("_hull_quad", None), res.pop("_sides", None)
    hp = os.path.join(a.out, "histogram_%s.png" % st)
    H, S, V = hsv(arr)
    draw_hist(histogram(H, S, P)[0], P, hp)
    ov = im.resize((arr.shape[1], arr.shape[0]), Image.BILINEAR)     # drawn on the photo as taken, not flattened
    tint = np.asarray(ov, np.float32)
    tint[rng] = tint[rng] * 0.45 + np.array([0, 255, 255]) * 0.55
    ov = Image.fromarray(tint.astype(np.uint8))
    d = ImageDraw.Draw(ov)
    if reg is not None:
        e = reg & ~(_filt(reg.astype(np.uint8), 1, np.min).astype(bool))
        for y, x in zip(*np.nonzero(e)):
            d.point((x, y), fill=(255, 0, 255))
    if q0 is not None:
        d.line(q0 + [q0[0]], fill=(150, 150, 0), width=1)
    for sd in sides or []:
        for x, y in sd["kept"]:
            d.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=(0, 255, 0))
        for x, y in sd["dropped"]:
            d.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=(255, 40, 40))
    if q is not None:
        pts = [(x * k, y * k) for x, y in q]
        d.line(pts + [pts[0]], fill=(255, 255, 0), width=3)
        for i, p in enumerate(pts):
            d.text((p[0] + 4, p[1] + 2), str(i + 1), fill=(255, 255, 0))
    op = os.path.join(a.out, "overlay_%s.png" % st)
    ov.save(op)
    files = {"histogram": hp, "overlay": op}
    if q is not None:
        gp = os.path.join(a.out, "gel_%s.png" % st)
        crop(im, q, P["ISO_CROP_PAD_FRAC"]).save(gp)
        files["gel"] = gp
    res["photo"] = os.path.abspath(a.photo)
    jp = os.path.join(a.out, "isolate_%s.json" % st)
    with open(jp, "w") as f:
        json.dump(res, f, indent=1)
    with open(os.path.join(a.out, "settings.json"), "w") as f:
        json.dump(gk.settings("isolate.py", "isolate", P, preset, [a.photo], a.params), f, indent=1)
    result = dict(file=jp, settings=os.path.join(a.out, "settings.json"), **files, **{kk: res[kk] for kk in res if kk != "photo"})
    print(json.dumps(result, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in result.items()))
    return 0


def isolate_from(im, P):
    """isolate() on an already loaded photo."""
    W0, H0 = im.size
    k = P["ISO_WORK"] / max(W0, H0)
    a = np.asarray(im.resize((max(1, round(W0 * k)), max(1, round(H0 * k))), Image.BILINEAR), np.float32)
    if P["ISO_FLAT_PX"] > 0:
        a = flatten(a, P["ISO_FLAT_PX"])
    H, S, V = hsv(a)
    hist, peaks, coloured = histogram(H, S, P)
    rng = hue_in(H, P["ISO_HUE_MIN"], P["ISO_HUE_MAX"]) & (S >= P["ISO_SAT_MIN"]) & (V >= P["ISO_VAL_MIN"]) & (V <= P["ISO_VAL_MAX"])
    m = _filt(_filt(rng.astype(np.uint8), int(P["ISO_CLOSE_PX"]), np.max), int(P["ISO_CLOSE_PX"]), np.min)
    m = _filt(_filt(m, int(P["ISO_OPEN_PX"]), np.min), int(P["ISO_OPEN_PX"]), np.max).astype(bool)
    lab, n = components(m)
    sizes = np.bincount(lab.ravel(), minlength=n + 1); sizes[0] = 0
    out = {"in_range_frac": round(float(rng.mean()), 4), "regions": int((sizes >= P["ISO_MIN_FRAC"] * m.size).sum()),
           "hue_peaks": peaks[:6], "coloured_frac": round(coloured, 3), "size": [W0, H0]}
    pick = str(P["ISO_PICK"]).strip()
    if pick == "largest":
        i = int(np.argmax(sizes)) if n else 0
    else:
        try:
            fx, fy = (float(v) for v in pick.split(","))
        except ValueError:
            raise gk.Refused("%s: ISO_PICK is 'largest' or 'x,y' fractions, got %r" % (TOOL, pick))
        yy = min(m.shape[0] - 1, int(fy * m.shape[0])); xx = min(m.shape[1] - 1, int(fx * m.shape[1]))
        i = int(lab[yy, xx])
        if i == 0:
            ys, xs = np.nonzero(lab)
            if len(ys):
                j = int(np.argmin((ys - yy) ** 2 + (xs - xx) ** 2)); i = int(lab[ys[j], xs[j]])
    if i == 0 or sizes[i] < P["ISO_MIN_FRAC"] * m.size:
        out.update(found=False, why="no in-range region of at least ISO_MIN_FRAC of the photo" + ("" if pick == "largest" else " at ISO_PICK"))
        return im, a, rng, None, None, out
    reg = fill_holes(lab == i)
    edge = reg & ~(_filt(reg.astype(np.uint8), 1, np.min).astype(bool))
    ey, ex = np.nonzero(edge)
    q = biggest_quad(hull(np.stack([ex, ey], 1).tolist()))
    if q is None:
        out.update(found=False, why="region too small to have four sides")
        return im, a, rng, reg, None, out
    c = np.mean(q, 0)
    q = sorted(q, key=lambda p: math.atan2(p[1] - c[1], p[0] - c[0]))
    s0 = int(np.argmin([p[0] + p[1] for p in q]))
    q = q[s0:] + q[:s0]
    out["_hull_quad"] = [tuple(map(float, p)) for p in q]
    mode = str(P["ISO_SIDES"]).strip()
    if mode not in ("edges", "hull"):
        raise gk.Refused("%s: ISO_SIDES is 'edges' or 'hull', got %r" % (TOOL, mode))
    if mode == "edges":
        q, sides = fit_sides(a, q, P)
        out["_sides"] = sides
        out["sides_fitted"] = [sd["fitted"] for sd in sides]
        out["sides_kept_frac"] = [sd["kept_frac"] for sd in sides]
    out.update(found=True, gel_frac=round(float(reg.mean()), 4), quad_fill=round(float(reg.sum()) / max(1.0, area(q)), 3),
               corners=[[round(p[0] / k / W0, 4), round(p[1] / k / H0, 4)] for p in q])
    return im, a, rng, reg, [(p[0] / k, p[1] / k) for p in q], out


if __name__ == "__main__":
    sys.exit(main())
