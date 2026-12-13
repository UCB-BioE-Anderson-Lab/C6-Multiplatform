#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Everything worth labelling on a gel photo, read by eye with its coordinates, drawn back over the photo and
turned into an idealized gel (c11 gel.labels).

    bin/gel/labels.py PHOTO --labels FILE --out DIR [--json]
    bin/gel/labels.py --vocab

Chris 2026-12-12: "just look at the image using the grid and note coordinates of everything you see worth
labeling ... Have an enumerated vocabulary of things to label on the gels with their coordinates. Then
algorithms can construct an idealized representation of gel's elements." The reader (Claude, or a person)
looks at the photo through bin/gel/grid.py and writes a labels file; this tool checks it against the
vocabulary, draws it over the photo, and builds the idealized gel from it. Sizing bands is not done here.

LABELS FILE (coordinates are pixels of PHOTO, as grid.py's rulers give them):

    {"dna": "down", "items": [{"label": "well", "xy": [x, y], "n": 1}, ...], "notes": "..."}

"dna" is the way the DNA runs in PHOTO (up, down, left or right). Each item has a "label" from the
vocabulary below and the fields that label takes; "note" is allowed on any item. --vocab prints it.

THE IDEALIZED GEL. The whole wells of row 1 are fitted to a straight, evenly spaced row (well n at
origin + n x step along the row). Every point is then placed by two numbers: u, across the gel in wells
(well n at u = n), and v, down the gel in pixels from the well row toward the DNA side. A band's v is
measured along its lane's path when the lane was traced, so a bent or slanted lane is straightened; else
straight down from the row. The gel's outline, tears and corners are moved the same way. Perspective is
not undone: a gel photographed at a slant keeps its slant in v.

Writes labelled_<photo>.png (the labels over the photo, with a key), ideal_<photo>.json (the idealized
gel: wells, lanes, bands, outline in u and v) and ideal_<photo>.png (it drawn).
"""
import argparse
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gelkit as gk  # noqa: E402

TOOL = "gel.labels"

# The vocabulary: label -> (what it is, its geometry fields, its other fields with allowed values or None for free).
VOCAB = {
    "gel_edge": ("the gel's visible outline, points in order round it (corners included)",
                 {"points": "polygon"}, {}),
    "gel_corner": ("a corner of the gel", {"xy": "point"},
                   {"state": ["intact", "broken", "off_photo", "hidden"]}),
    "tear": ("an edge where the gel broke, points along the break", {"points": "polyline"}, {}),
    "well": ("a well: the middle of the slot's opening at the gel's surface (a torn-off well: in its notch)",
             {"xy": "point"}, {"n": "int", "row": "int", "partial": "bool"}),
    "lane": ("a lane's path: from its well down the middle of the lane to the last DNA seen in it",
             {"points": "polyline"},
             {"n": "int", "row": "int", "kind": ["marker", "single_product", "multi_band", "smear", "empty", "unclear"],
              "ladder": ["neb-1kb", "neb-1kb-plus", "neb-100bp", "lambda-bsteii", "generuler-1kb", "unreadable"],
              "expected_bp": "int"}),
    "band": ("a band: its two ends across the lane, along its brightest line",
             {"ends": "segment"},
             {"n": "int", "row": "int", "kind": ["tight", "smeary", "smear", "primer_dimer", "in_well", "faint"],
              "span": "segment", "bp": "int", "anchor": "bool"}),
    "dye_front": ("the loading dye's front, points along it", {"points": "polyline"}, {}),
    "paper_label": ("a written label on or by the gel: its box and what it says", {"box": "box"}, {"text": "str"}),
    "artifact": ("something that is not DNA: its box", {"box": "box"},
                 {"kind": ["glare", "debris", "bubble", "reflection", "crack", "other"]}),
}
REQUIRED = {"well": ["n"], "lane": ["n", "kind"], "band": ["n", "kind"], "gel_corner": ["state"],
            "paper_label": ["text"], "artifact": ["kind"]}
DNA = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}

COL = {"gel_edge": (0, 220, 255), "tear": (255, 60, 60), "well": (255, 235, 0), "partial": (255, 150, 0),
       "dye_front": (190, 120, 255), "paper_label": (255, 255, 255), "artifact": (150, 150, 150),
       "tight": (255, 255, 255), "smeary": (120, 200, 255), "smear": (60, 120, 255), "primer_dimer": (255, 70, 220),
       "in_well": (255, 235, 0), "faint": (170, 170, 170),
       "marker": (80, 255, 120), "single_product": (255, 200, 120), "multi_band": (255, 140, 60),
       "empty": (110, 110, 110), "unclear": (200, 200, 200),
       "intact": (80, 255, 120), "broken": (255, 60, 60), "off_photo": (150, 150, 150), "hidden": (150, 150, 150)}


def vocab_text():
    out = []
    for k, (what, geo, fields) in VOCAB.items():
        g = ", ".join("%s (%s)" % (f, t) for f, t in geo.items())
        fs = ", ".join("%s%s: %s" % (f, "*" if f in REQUIRED.get(k, []) else "",
                                       " | ".join(v) if isinstance(v, list) else v) for f, v in fields.items())
        out.append("%-12s %s\n%-12s   %s%s" % (k, what, "", g, ("; " + fs) if fs else ""))
    out.append("\nGeometry: point [x, y]; segment [[x, y], [x, y]]; polyline/polygon [[x, y], ...]; box [x0, y0, x1, y1]."
               "\n* required. row defaults to 1; a band's or lane's n is its well's. A smear band gives span: where it starts"
               "\nand stops along the lane. 'note' is allowed on any item.")
    return "\n".join(out)


def _pts(v, k):
    a = np.asarray(v, float)
    if k == "point" and a.shape == (2,):
        return a
    if k == "segment" and a.shape == (2, 2):
        return a
    if k in ("polyline", "polygon") and a.ndim == 2 and a.shape[1] == 2 and len(a) >= (3 if k == "polygon" else 2):
        return a
    if k == "box" and a.shape == (4,) and a[2] > a[0] and a[3] > a[1]:
        return a
    raise ValueError("not a %s" % k)


def check(L):
    """The labels file against the vocabulary: every problem, by item, or an empty list."""
    bad = []
    if L.get("dna") not in DNA:
        bad.append("dna is one of up/down/left/right, got %r" % L.get("dna"))
    items = L.get("items")
    if not isinstance(items, list) or not items:
        return bad + ["items is a list of labelled things, got %r" % type(items).__name__]
    for i, it in enumerate(items):
        k = it.get("label")
        if k not in VOCAB:
            bad.append("item %d: label %r is not in the vocabulary (%s)" % (i, k, ", ".join(VOCAB)))
            continue
        _, geo, fields = VOCAB[k]
        for f, t in geo.items():
            try:
                _pts(it.get(f), t)
            except (ValueError, TypeError):
                bad.append("item %d (%s): %s must be a %s, got %r" % (i, k, f, t, it.get(f)))
        for f in REQUIRED.get(k, []):
            if f not in it:
                bad.append("item %d (%s): %s is required" % (i, k, f))
        for f, v in it.items():
            if f in ("label", "note") or f in geo:
                continue
            if f not in fields:
                bad.append("item %d (%s): %r is not a field of %s" % (i, k, f, k))
            elif isinstance(fields[f], list) and v not in fields[f]:
                bad.append("item %d (%s): %s is one of %s, got %r" % (i, k, f, "/".join(fields[f]), v))
            elif fields[f] == "int" and not isinstance(v, int):
                bad.append("item %d (%s): %s is a whole number, got %r" % (i, k, f, v))
            elif fields[f] == "segment":
                try:
                    _pts(v, "segment")
                except (ValueError, TypeError):
                    bad.append("item %d (%s): %s must be a segment, got %r" % (i, k, f, v))
    wells = [it for it in items if it.get("label") == "well" and it.get("row", 1) == 1]
    if len([w for w in wells if not w.get("partial")]) < 2:
        bad.append("at least 2 whole wells in row 1 are needed to place the rest")
    ns = [w.get("n") for w in wells]
    if len(set(ns)) != len(ns):
        bad.append("row 1 has two wells with the same n")
    known = set(ns)
    for i, it in enumerate(items):
        if it.get("label") in ("lane", "band") and it.get("row", 1) == 1 and it.get("n") not in known:
            bad.append("item %d (%s): n %r names no well of row 1" % (i, it["label"], it.get("n")))
    return bad


def frame(L):
    """The well row fitted: origin, row direction e, DNA direction d (both unit), step in pixels."""
    W = [it for it in L["items"] if it["label"] == "well" and it.get("row", 1) == 1 and not it.get("partial")]
    n = np.array([w["n"] for w in W], float)
    P = np.array([w["xy"] for w in W], float)
    A = np.c_[np.ones_like(n), n]
    coef = np.linalg.lstsq(A, P, rcond=None)[0]           # P = origin + n * stepvec
    origin, sv = coef[0], coef[1]
    step = float(np.hypot(*sv))
    e = sv / step
    d = np.array([-e[1], e[0]])
    if d @ np.array(DNA[L["dna"]], float) < 0:
        d = -d
    return origin, e, d, step


def uv(p, F):
    origin, e, d, step = F
    q = np.asarray(p, float) - origin
    return float(q @ e / step), float(q @ d)


def along(path, p):
    """Distance along a traced lane from its first point to where p falls on it (pixels), and p's
    offset across it."""
    best = None
    s0 = 0.0
    for a, b in zip(path[:-1], path[1:]):
        ab = b - a
        L2 = float(ab @ ab) or 1e-9
        t = min(1.0, max(0.0, float((p - a) @ ab) / L2))
        q = a + t * ab
        dist = float(np.hypot(*(p - q)))
        if best is None or dist < best[1]:
            best = (s0 + t * math.sqrt(L2), dist)
        s0 += math.sqrt(L2)
    # beyond the last point: carry on straight
    a, b = path[-2], path[-1]
    ab = (b - a) / (np.hypot(*(b - a)) or 1e-9)
    t = float((p - b) @ ab)
    if t > 0 and np.hypot(*(p - (b + t * ab))) <= best[1]:
        best = (s0 + t, float(np.hypot(*(p - (b + t * ab)))))
    return best


def _direction(path, p):
    """The lane's direction (unit) at the segment of its path nearest p."""
    best = None
    for a, b in zip(path[:-1], path[1:]):
        ab = b - a
        L2 = float(ab @ ab) or 1e-9
        t = min(1.0, max(0.0, float((p - a) @ ab) / L2))
        dist = float(np.hypot(*(p - (a + t * ab))))
        if best is None or dist < best[0]:
            best = (dist, ab / math.sqrt(L2))
    return best[1]


def linear(v):
    """A photo's 0 to 255 values (sRGB encoded, as cameras write them) back to light, on the same 0 to 255
    scale: brightness then adds up as the light does, so twice the DNA reads near twice the volume."""
    c = np.asarray(v, float) / 255.0
    return 255.0 * np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def intensity(rgb, ends, t, step, span=None, reach=None, ch=1):
    """A band's fluorescence, measured in the photo in one colour channel ch (0 red, 1 green, 2 blue; 0 to
    255). The middle 80% of the band's length is profiled along the lane direction t, over 0.4 of a step
    each way but never past halfway to the next band in the lane (reach), or over a smear's span. The
    background is measured beside the band, in the gel between it and the next lanes, row by row, so a
    gradient down the gel or a glow between ladder bands is not counted as the band's. peak: the profile's
    height above background; fwhm_px: the band's thickness at half that height; volume: brightness above
    background summed over the band (its length times the profile within one fwhm each side of the peak;
    a smear: over its span), the number proportional to the DNA in it while nothing is saturated;
    saturated: the fraction of pixels in the band's core at 250 or more in ch, where volume is only a
    lower bound; peak_offset_px: how far along the lane the peak sits from the labelled line. Values are
    turned back to light first (linear), so they add as the DNA's fluorescence does."""
    e0, e1 = np.asarray(ends, float)
    m = (e0 + e1) / 2
    Lb = float(np.hypot(*(e1 - e0))) or 1.0
    a = (e1 - e0) / Lb
    if span is not None:
        rs = sorted(float((np.asarray(q, float) - m) @ t) for q in span)
        r = np.arange(math.floor(min(rs[0], -0.1 * step) - 0.15 * step), math.ceil(max(rs[1], 0.1 * step) + 0.15 * step) + 1)
    else:
        R = max(4.0, min(0.4 * step, reach if reach else 1e9))
        r = np.arange(-math.ceil(R), math.ceil(R) + 1)
    H, W = rgb.shape[:2]
    def grab(sv):
        X = m[0] + sv[None, :] * a[0] + r[:, None] * t[0]
        Y = m[1] + sv[None, :] * a[1] + r[:, None] * t[1]
        xi = np.clip(np.rint(X).astype(int), 0, W - 1)
        yi = np.clip(np.rint(Y).astype(int), 0, H - 1)
        return rgb[yi, xi, ch].astype(float)              # rows along the lane, columns across the band
    raw = grab(np.linspace(-0.4 * Lb, 0.4 * Lb, max(5, int(0.8 * Lb))))
    side = np.linspace(0.55 * Lb, 0.7 * Lb, max(3, int(0.15 * Lb)))
    px = linear(raw)
    bg = np.median(np.c_[linear(grab(-side)), linear(grab(side))], axis=1)
    q = px.mean(1) - bg
    if span is not None:
        inside = (r >= rs[0]) & (r <= rs[1])
        i0 = int(np.argmax(np.where(inside, q, -1e9)))
        lo, hi = int(np.argmax(inside)), len(r) - 1 - int(np.argmax(inside[::-1]))
    else:
        near = np.abs(r) <= max(3.0, min(0.2 * step, 0.6 * (reach or 1e9)))
        i0 = int(np.argmax(np.where(near, q, -1e9)))
        lo = hi = i0
        while lo > 0 and q[lo - 1] > q[i0] / 2:
            lo -= 1
        while hi < len(q) - 1 and q[hi + 1] > q[i0] / 2:
            hi += 1
    fwhm = hi - lo + 1
    if span is None:
        lo, hi = max(0, lo - fwhm // 2), min(len(q) - 1, hi + fwhm // 2)
    return {"channel": "RGB"[ch], "peak": round(float(q[i0]), 1), "background": round(float(np.median(bg)), 1),
            "fwhm_px": int(fwhm), "volume": round(float(np.clip(q[lo:hi + 1], 0, None).sum() * 0.8 * Lb), 0),
            "saturated": round(float((raw[lo:hi + 1] >= 250).mean()), 3),
            "peak_offset_px": round(float(r[i0]), 1)}


def ladder_bands(Ld):
    """The ladder's bands as they run on a gel, largest first: (name, bp, ng at Ld['ng_at_ug'])."""
    out, ng = [], Ld.get("ng", {})
    one = ["+".join(str(x) for x in g) for g in Ld.get("runs_as_one", [])]   # bands too close to part on a gel
    seen = set()
    for bp in Ld["bp"]:
        key = next((k for k in list(ng) + one if str(bp) in k.split("+")), str(bp))
        if key in seen:
            continue
        seen.add(key)
        parts = [int(x) for x in key.split("+")]
        out.append((key, sum(parts) / len(parts), ng.get(key)))
    return out


def assign(bands, sizes, bright=None):
    """The marker lane's bands (sorted down the gel) matched to consecutive ladder sizes, dropping up to 3 of
    the labelled bands: the match where log10(bp) is the smoothest curve of v (quadratic from 5 bands,
    falling all the way), with the vendor's heavier reference band (bright) on a band at least 1.3 times
    its neighbours' volume where volumes are known. Returns (score, [(band, size)], polyfit coefficients)."""
    from itertools import combinations
    n = len(bands)
    best = None
    for m in range(min(n, len(sizes)), max(3, n - 3) - 1, -1):
        for w0 in range(len(sizes) - m + 1):
            win = sizes[w0:w0 + m]
            for keep in combinations(range(n), m):
                v = np.array([bands[i]["v"] for i in keep], float)
                y = np.log10([sz[1] for sz in win])
                deg = 2 if m >= 5 else 1
                c = np.polyfit(v, y, deg)
                vv = np.linspace(v.min(), v.max(), 20)
                if np.any(np.diff(np.polyval(c, vv)) >= 0):
                    continue
                rms = float(np.sqrt(np.mean((np.polyval(c, v) - y) ** 2)))
                score = rms + 0.03 * (n - m) + 0.005 * (len(sizes) - m)
                if bright is not None:
                    vols = [bands[i].get("intensity", {}).get("volume") for i in keep]
                    j = next((k for k, sz in enumerate(win) if str(bright) in sz[0].split("+")), None)
                    if j is not None and all(x is not None for x in vols):
                        nb = [vols[k] for k in (j - 1, j + 1) if 0 <= k < m]
                        if nb and vols[j] < 1.3 * float(np.median(nb)):
                            score += 0.05
                if best is None or score < best[0]:
                    best = (score, [(bands[i], win[k]) for k, i in enumerate(keep)], c, rms)
    return best


POOLED_SIGMA_LOG10 = 0.032   # 7.7%: each ladder band read from the others, 71 bands inside 13 clean ladders (2026-12-13)
CUBE_SHIFT_MAX = 0.05     # of the well spacing: the most the cube may move a band from where it was read


def size_sigma(rows, deg):
    """How far a size read off this ladder may be from the truth (log10, one sd): each band inside the ladder
    read from the others (leave one out), shrunk toward the pooled figure from many gels, more so the fewer
    bands this ladder has. Measured on clean gels: no bias, sd 7.7%; beyond the end bands, 27%."""
    v = np.array([r_["v"] for r_ in rows], float); y = np.log10([r_["bp"] for r_ in rows])
    e = []
    for i in range(len(v)):
        if v[i] in (v.min(), v.max()):
            continue
        k = np.ones(len(v), bool); k[i] = False
        cc = np.polyfit(v[k], y[k], min(deg, 2 if k.sum() >= 5 else 1))
        e.append(float(np.polyval(cc, v[i]) - y[i]))
    n0 = 6
    return float(np.sqrt((sum(x * x for x in e) + n0 * POOLED_SIGMA_LOG10 ** 2) / (len(e) + n0)))


def quantify(I, Ld, ug):
    """Sizes and amounts from the marker: each marker lane's bands matched to the ladder (assign), log10(bp)
    fitted against v; the ladder's known ng per band (scaled to ug loaded) against their measured volume,
    through zero, from the bands not saturated; then every product band read off the nearest marker lane:
    bp, and ng where the band is not saturated (a lower bound where it is)."""
    Ld0 = Ld
    markers = {}
    for ln in I["lanes"]:
        if ln["kind"] != "marker":
            continue
        # a marker lane may name its ladder (lab gels use more than one: Chris 2026-12-12, "historically, we
        # have some times used bsteii ... They look quite different"); otherwise the --ladder given
        if ln.get("ladder") == "unreadable":
            continue                                          # ladder DNA, but no band can be named: no sizes from it
        Ld = json.load(open(gk.LADDERS_FILE))["ladders"][ln["ladder"]] if ln.get("ladder") else Ld0
        sizes = ladder_bands(Ld)
        scale = ug / Ld["ng_at_ug"] if Ld.get("ng") else None
        bs = sorted([b for b in I["bands"] if b["n"] == ln["n"] and b["kind"] in ("tight", "smeary", "faint")], key=lambda b: b["v"])
        if len(bs) < 3:
            continue
        eye = [b for b in bs if b.get("bp_read")]
        anc = [b for b in bs if b.get("anchor")]
        if anc and len(eye) < 3 and (Ld.get("bright") or Ld.get("bright_pair")):
            # Chris's way (2026-12-12): find the ladder's bright band first (a thick one often reads as a pair,
            # its middle quenched dark: label both halves anchor), name it the vendor's heavy band, then count
            # the bands out from it, up the sizes above and down the sizes below
            order = sorted(sizes, key=lambda z: -z[1])
            va = float(np.mean([b.get("v_cube", b["v"]) for b in anc]))
            if Ld.get("bright_pair"):
                # a ladder whose bright mark is two bands (lambda BstEII: 2323 and 1929): two anchor labels are
                # those two; one anchor label is the pair unresolved, named as one band between them
                hi_, lo_ = sorted(Ld["bright_pair"], reverse=True)
                ja = next(k for k, z in enumerate(order) if str(hi_) in z[0].split("+"))
                jb = next(k for k, z in enumerate(order) if str(lo_) in z[0].split("+"))
                if len(anc) >= 2:
                    a2 = sorted(anc, key=lambda b: b["v"])
                    pa = [(a2[0], order[ja]), (a2[-1], order[jb])]
                else:
                    gm = float(np.sqrt(hi_ * lo_))
                    pa = [(anc[0], ("%d+%d" % (hi_, lo_), gm, None))]
                j_up, j_dn = ja, jb
            else:
                j = next(k for k, z in enumerate(order) if str(Ld["bright"]) in z[0].split("+"))
                pa = [(anc[0], order[j])]
                j_up = j_dn = j
            rest = sorted((b for b in bs if not b.get("anchor") and b["kind"] != "in_well"), key=lambda b: b["v"])
            above = [b for b in rest if b["v"] < va][::-1]
            below = [b for b in rest if b["v"] > va]
            if len(pa) == 1:
                for b in anc:
                    b["v_anchor"] = va
            pairs = list(pa)
            pairs += [(b, order[j_up - 1 - k]) for k, b in enumerate(above) if j_up - 1 - k >= 0]
            pairs += [(b, order[j_dn + 1 + k]) for k, b in enumerate(below) if j_dn + 1 + k < len(order)]
            v = np.array([b.get("v_anchor", b.get("v_cube", b["v"])) for b, _ in pairs]); y = np.log10([z[1] for _, z in pairs])
            c = np.polyfit(v, y, 2 if len(pairs) >= 5 else 1)
            got = (0.0, pairs, c, float(np.sqrt(np.mean((np.polyval(c, v) - y) ** 2))))
            mode = "anchored on its bright band"
        elif len(eye) >= 3:
            # the ladder read by eye (llm first): each marker band named with its size; the fit is through them
            byname = {}
            for name, bp, ng in sizes:
                for part in name.split("+"):
                    byname[int(part)] = (name, bp, ng)
            pairs = [(b, byname.get(b["bp_read"], (str(b["bp_read"]), b["bp_read"], None))) for b in eye]
            v = np.array([b.get("v_cube", b["v"]) for b, _ in pairs]); y = np.log10([sz[1] for _, sz in pairs])
            c = np.polyfit(v, y, 2 if len(pairs) >= 5 else 1)
            got = (0.0, pairs, c, float(np.sqrt(np.mean((np.polyval(c, v) - y) ** 2))))
            mode = "named by eye"
        else:
            mode = "matched"
            got = assign([dict(b, v=b.get("v_cube", b["v"])) for b in bs], sizes, Ld.get("bright"))
            if got:                                               # back to the bands themselves
                got = (got[0], [(next(o for o in bs if o["v"] == b["v"] or o.get("v_cube") == b["v"]), sz) for b, sz in got[1]], got[2], got[3])
        if not got:
            continue
        score, pairs, c, rms = got
        rows = []
        for b, (name, bp, ng) in pairs:
            b["bp"] = round(bp)
            b["ladder"] = name
            row = {"v": b.get("v_anchor", b.get("v_cube", b["v"])), "band": name, "bp": round(bp)}
            if scale and ng is not None and "intensity" in b:
                row.update(ng=round(ng * scale, 1), volume=b["intensity"]["volume"], saturated=b["intensity"]["saturated"],
                           aura_px=b.get("aura", {}).get("aura_px"))
                b["ng"] = row["ng"]
            rows.append(row)
        cal = [r_ for r_ in rows if "ng" in r_ and r_["saturated"] <= 0.02 and r_["volume"] > 0]
        m = {"lane": ln["n"], "ladder": ln.get("ladder"), "bands": rows, "fit": [float(x) for x in c], "rms_log10": round(rms, 4),
             "size_error_pct": round(100 * (10 ** rms - 1), 1), "v_range": [min(r_["v"] for r_ in rows), max(r_["v"] for r_ in rows)],
             "unassigned": len(bs) - len(pairs) - (len(anc) - len([1 for b, _ in pairs if b.get("anchor")]) if mode.startswith("anchored") else 0), "read": mode}
        m["sigma_log10"] = round(size_sigma(rows, len(c) - 1), 4)
        if len(cal) >= 2:
            ngs = np.array([r_["ng"] for r_ in cal]); vol = np.array([r_["volume"] for r_ in cal])
            k = float((vol * ngs).sum() / (ngs ** 2).sum())
            m["volume_per_ng"] = round(k, 1)
            m["calibration_cv"] = round(float(np.std(vol / ngs) / np.mean(vol / ngs)), 3)
            m["calibration_bands"] = len(cal)
            if ngs.max() / ngs.min() >= 2 and len(cal) >= 3:
                m["power"] = round(float(np.polyfit(np.log(ngs), np.log(vol), 1)[0]), 2)
        # the aura against the ladder's ng: aura = a + lam * ln(ng) (light falling off exponentially from the
        # cube reaches the threshold further out by lam for each e-fold more DNA); saturation does not matter
        ac = [r_ for r_ in rows if r_.get("ng") and r_.get("aura_px") is not None]
        if len(ac) >= 3 and max(r_["ng"] for r_ in ac) / min(r_["ng"] for r_ in ac) >= 2:
            x = np.log([r_["ng"] for r_ in ac]); y = np.array([r_["aura_px"] for r_ in ac])
            lam, a0 = np.polyfit(x, y, 1)
            if lam > 0:
                pred = np.exp((y - a0) / lam)
                m["aura_fit"] = {"lam_px": round(float(lam), 2), "a_px": round(float(a0), 2), "bands": len(ac),
                                 "ng_scatter": round(float(np.std(np.log(pred / np.exp(x)))), 3),
                                 "ng_range": [min(r_["ng"] for r_ in ac), max(r_["ng"] for r_ in ac)]}
        markers[ln["n"]] = m
    I["markers"] = [markers[n] for n in sorted(markers)]
    if not markers:
        return
    wells = {w["n"]: w["u"] for w in I["wells"]}
    for b in I["bands"]:
        if b["n"] in markers or b["kind"] == "in_well":
            continue
        mk = markers[min(markers, key=lambda n: abs(wells.get(n, n) - wells.get(b["n"], b["n"])))]
        c = np.array(mk["fit"])
        b["bp"] = int(round(10 ** float(np.polyval(c, b.get("v_cube", b["v"])))))
        b["size_from_lane"] = mk["lane"]
        lo, hi = mk["v_range"]
        vb = b.get("v_cube", b["v"])
        b["extrapolated"] = not (lo - 0.05 * (hi - lo) <= vb <= hi + 0.05 * (hi - lo))
        # the size's error: the ladder's own (size_sigma) and where along the lane the band's middle is, a
        # quarter of its thickness either way, turned into size by the fit's slope there
        slope = abs(float(np.polyval(np.polyder(c), vb)))
        w = b.get("intensity", {}).get("fwhm_px") or 0
        sg = float(np.hypot(mk["sigma_log10"], slope * 0.25 * w))
        b["sigma_log10"] = round(sg, 4)
        b["bp_range95"] = [int(round(b["bp"] / 10 ** (2 * sg))), int(round(b["bp"] * 10 ** (2 * sg)))]
        b["ladder_bp_range"] = [int(round(10 ** float(np.polyval(c, hi)))), int(round(10 ** float(np.polyval(c, lo))))]
        if b.get("span"):
            b["bp_span"] = [int(round(10 ** float(np.polyval(c, v)))) for v in b["span"]]
        if mk.get("volume_per_ng") and "intensity" in b:
            b["ng"] = round(b["intensity"]["volume"] / mk["volume_per_ng"], 1)
            b["ng_lower_bound"] = b["intensity"]["saturated"] > 0.05
        af = mk.get("aura_fit")
        if af and af["ng_scatter"] <= 0.3 and b.get("aura", {}).get("aura_px") is not None:   # only from a fit that holds
            b["ng_aura"] = round(float(math.exp((b["aura"]["aura_px"] - af["a_px"]) / af["lam_px"])), 1)
            b["ng_aura_extrapolated"] = not (0.5 * af["ng_range"][0] <= b["ng_aura"] <= 2 * af["ng_range"][1])


def _kb(bp):
    return "%.2f kb" % (bp / 1000) if bp < 10000 else "%.1f kb" % (bp / 1000)


def aura(rgb, ends, t, step, ch, T=None, others=()):
    """The band as Chris sees it (2026-12-12): "a slug of dna, that is the size of the well, and then there
    is an aura around it due to scattering ... the size of that aura is the best measure of the intensity.
    Often, the center of a thick pcr band will be black ... but you will still get the aura around that
    little cube. So, find the cube, measure the aura."

    Brightness as light. The cube along the lane: through the middle 40% of the band's width, light above
    the gel beside it, smoothed over 3 pixels; from the brightest point within a quarter step of the
    labelled line, out each way while the light stays above 0.3 of that peak, bridging dips up to a tenth
    of a step (a dark, quenched middle), never past halfway to the next band of the lane (others: their
    offsets along the lane, pixels); its centre is where the band is. The aura is measured across the lane,
    where no other band of the lane is in the way: at the cube's centre, light across the lane over 0.7 of
    a step each way, above the gel's own level there (the 10th percentile: the clear gel between lanes),
    from the lane's middle out each way to where it falls below T, the gel's threshold (4 times its noise).
    aura_px: half that width (the cube is the well's width, the same in every lane, so the aura's own reach
    is this less a constant). A side that reaches the window's end is not measured. Along the lane the same
    is reported (aura_up_px, aura_down_px) where no other band is met first. With T None, only the noise."""
    e0, e1 = np.asarray(ends, float)
    m = (e0 + e1) / 2
    Lb = float(np.hypot(*(e1 - e0))) or 1.0
    a = (e1 - e0) / Lb
    H, W = rgb.shape[:2]
    def grab(c0, rr, sv):
        X = c0[0] + sv[None, :] * a[0] + rr[:, None] * t[0]
        Y = c0[1] + sv[None, :] * a[1] + rr[:, None] * t[1]
        return linear(rgb[np.clip(np.rint(Y).astype(int), 0, H - 1), np.clip(np.rint(X).astype(int), 0, W - 1), ch].astype(float))
    R = math.ceil(0.8 * step)
    r = np.arange(-R, R + 1)
    side = np.linspace(0.55 * Lb, 0.7 * Lb, max(3, int(0.15 * Lb)))
    sp = np.c_[grab(m, r, -side), grab(m, r, side)]
    bg = np.median(sp, axis=1)
    noise = float(1.4826 * np.median(np.abs(sp - bg[:, None])))
    if T is None:
        return {"noise": noise}
    q = grab(m, r, np.linspace(-0.2 * Lb, 0.2 * Lb, max(3, int(0.4 * Lb)))).mean(1) - bg
    q = np.convolve(q, np.ones(3) / 3, mode="same")
    lim_lo = max([o / 2 for o in others if o < 0], default=-R)
    lim_hi = min([o / 2 for o in others if o > 0], default=R)
    ok = (r >= lim_lo) & (r <= lim_hi)
    near = ok & (np.abs(r) <= max(4.0, 0.25 * step))
    if not near.any():
        near = ok
    i0 = int(np.argmax(np.where(near, q, -1e9)))
    P = float(q[i0])
    gap = max(2, int(0.1 * step))
    def walk(i, d_, thr):
        last, k = i, i
        while 0 <= k + d_ < len(q) and ok[k + d_]:
            k += d_
            if q[k] >= thr:
                last = k
            elif abs(k - last) > gap:
                break
        return last
    lo, hi = walk(i0, -1, 0.3 * P), walk(i0, 1, 0.3 * P)
    c = (r[lo] + r[hi]) / 2
    ci = int(np.argmin(np.abs(r - c)))
    def edge(d_):
        k = hi if d_ > 0 else lo
        while 0 <= k + d_ < len(q):
            k += d_
            if not ok[k]:
                return None                                      # reached the next band first
            if q[k] < T:
                return float(abs(r[k] - c))
        return None
    # across the lane at the cube's centre
    cc = m + c * t
    rows = np.arange(-max(2, int(0.03 * step)), max(2, int(0.03 * step)) + 1)
    sv = np.arange(-math.ceil(0.7 * step), math.ceil(0.7 * step) + 1)
    acr = grab(cc, rows.astype(float), sv.astype(float)).mean(0)
    acr = np.convolve(acr - np.percentile(acr, 10), np.ones(3) / 3, mode="same")
    j0 = len(sv) // 2
    def across(d_):
        k = j0
        while 0 <= k + d_ < len(acr):
            k += d_
            if acr[k] < T:
                return float(abs(sv[k]))
        return None
    left, right = across(-1), across(1)
    got = [x for x in (left, right) if x is not None]
    return {"centre_offset_px": round(float(c), 1), "cube_px": int(r[hi] - r[lo] + 1), "peak": round(P, 1),
            "aura_px": round(float(np.mean(got)), 1) if got else None, "aura_left_px": left, "aura_right_px": right,
            "aura_up_px": edge(-1), "aura_down_px": edge(1), "threshold": round(T, 2),
            "dark_centre": bool(q[ci] < 0.6 * P and lo < ci < hi)}


def expected_test(n, E, bs, main_):
    """Is a band of the expected size (E bp, from the construction file) in lane n, within the error of the
    sizes read? Each band's size has an error (sigma_log10); a band is consistent with E if E lies within two
    of them (95%). An expected size beyond the ladder cannot be tested from this gel: say so."""
    lo, hi = main_["ladder_bp_range"]
    if not lo * 0.95 <= E <= hi * 1.05:
        side = "above" if E > hi else "below"
        return ("Lane %d: the expected %s is %s the ladder's range (%s to %s), so this gel cannot test its size." % (
            n, _kb(E), side, _kb(lo), _kb(hi)), {"verdict": "untestable", "expected_bp": E})
    z = {id(b): (math.log10(b["bp"]) - math.log10(E)) / b["sigma_log10"] for b in bs if not b["extrapolated"]}
    if not z:
        return ("Lane %d: no band in it can be sized against the expected %s." % (n, _kb(E)), {"verdict": "no_band", "expected_bp": E})
    best = min((b for b in bs if id(b) in z), key=lambda b: abs(z[id(b)]))
    zb = z[id(best)]
    if abs(zb) <= 2:
        who = "its main band" if best is main_ else "a band"
        return ("Lane %d: %s at %s (%s to %s) is consistent with the expected %s." % (
            n, who, _kb(best["bp"]), _kb(best["bp_range95"][0]), _kb(best["bp_range95"][1]), _kb(E)),
            {"verdict": "consistent", "expected_bp": E, "bp": best["bp"], "z": round(zb, 2), "main": best is main_})
    zm = z.get(id(main_))
    big = main_["bp"] > E
    return ("Lane %d: no band is consistent with the expected %s; the main band, %s (%s to %s), is %s." % (
        n, _kb(E), _kb(main_["bp"]), _kb(main_["bp_range95"][0]), _kb(main_["bp_range95"][1]), "larger" if big else "smaller"),
        {"verdict": "too_large" if big else "too_small", "expected_bp": E, "bp": main_["bp"], "z": round(zm if zm is not None else zb, 2)})


def findings(L, I, F):
    """What the labels say about how the gel was run, in words a student can act on, each with its numbers."""
    out = []
    def say(what, text, **v):
        out.append({"what": what, "text": text, **v})
    origin, e, d, step = F
    items = L["items"]
    lanes = [it for it in items if it["label"] == "lane" and it.get("row", 1) == 1]
    lanes_by_n = {l["n"]: l for l in I.get("lanes", [])}
    dna = [it for it in lanes if it["kind"] != "empty"]
    slants, bends = [], []
    for it in dna:
        p = np.asarray(it["points"], float)
        v = p[-1] - p[0]
        if len(p) >= 2 and float(np.hypot(*v)) >= step:
            slants.append(math.degrees(math.atan2(float(v @ e), float(v @ d))))
            if len(p) > 2:
                c = v / float(np.hypot(*v))
                dev = max(abs(float((q - p[0]) @ np.array([-c[1], c[0]]))) for q in p[1:-1])
                if dev > 0.2 * step:
                    bends.append(it["n"])
    if len(slants) >= 1:
        sl = float(np.median(slants))
        if abs(sl) >= 3:
            say("run_at_angle", "The gel ran at an angle: the lanes drift %.0f degrees from square to the wells, toward well %s, "
                "so each lane's DNA is not straight below its well. Set the gel square to the electrodes in the tank."
                % (abs(sl), "1" if sl < 0 else "%d" % max(w["n"] for w in I["wells"])), slant_deg=round(sl, 1))
    if bends:
        say("lanes_bend", "Lane%s %s bend%s as %s run%s." % ("s" if len(bends) > 1 else "", _list(bends), "" if len(bends) > 1 else "s",
            "they" if len(bends) > 1 else "it", "" if len(bends) > 1 else "s"), lanes=bends)
    tilts = []
    for it in items:
        if it["label"] == "band" and it["kind"] in ("tight", "smeary", "faint"):
            a = np.subtract(it["ends"][1], it["ends"][0])
            ang = math.degrees(math.atan2(float(a @ d), float(a @ e)))
            ang = (ang + 90) % 180 - 90
            tilts.append(ang)
    if len(tilts) >= 3 and abs(float(np.median(tilts))) >= 5:
        say("bands_tilted", "The bands are tilted %.0f degrees to the well row: the gel ran unevenly across its width." % abs(float(np.median(tilts))),
            tilt_deg=round(float(np.median(tilts)), 1))
    tears = [np.asarray(it["points"], float) for it in items if it["label"] == "tear"]
    if tears:
        wl = [np.asarray(it["xy"], float) for it in items if it["label"] == "well"]
        near = any(along(t, w)[1] < 0.5 * step for t in tears for w in wl)
        say("torn", "The gel is torn%s." % (" across its well row: the wells broke off with it" if near else ""))
    broken = [it for it in items if it["label"] == "gel_corner" and it["state"] == "broken"]
    if broken:
        say("broken_corners", "%d corner%s of the gel %s broken off." % (len(broken), "s" if len(broken) > 1 else "", "are" if len(broken) > 1 else "is"))
    part = [w["n"] for w in I["wells"] if w["partial"]]
    if part:
        say("partial_wells", "Well%s %s %s cut by the gel's edge." % ("s" if len(part) > 1 else "", _list(part), "are" if len(part) > 1 else "is"), wells=part)
    kinds = {}
    for it in lanes:
        kinds.setdefault(it["kind"], []).append(it["n"])
    if "marker" in kinds:
        say("marker", "Marker in lane%s %s." % ("s" if len(kinds["marker"]) > 1 else "", _list(kinds["marker"])), lanes=kinds["marker"])
    elif lanes:
        say("no_marker", "No marker lane: band sizes cannot be read from this gel.")
    for k, txt in (("single_product", "one main product"), ("multi_band", "more than one band"), ("smear", "a smear and no clear band"),
                   ("empty", "no DNA"), ("unclear", "something that cannot be called")):
        if k in kinds:
            say("lanes_" + k, "Lane%s %s: %s." % ("s" if len(kinds[k]) > 1 else "", _list(kinds[k]), txt), lanes=kinds[k])
    bk = {}
    for b in I["bands"]:
        bk.setdefault(b["kind"], set()).add(b["n"])
    if "in_well" in bk:
        n = sorted(bk["in_well"])
        say("dna_in_wells", "DNA is still in well%s %s: some of the sample did not enter the gel." % ("s" if len(n) > 1 else "", _list(n)), lanes=n)
    if "primer_dimer" in bk:
        n = sorted(bk["primer_dimer"])
        say("primer_dimer", "Primer dimer in lane%s %s." % ("s" if len(n) > 1 else "", _list(n)), lanes=n)
    for mk in I.get("markers", []):
        top = max(mk["bands"], key=lambda r_: r_["bp"]); bot = min(mk["bands"], key=lambda r_: r_["bp"])
        txt = "Marker lane %d read as the ladder's %s to %s bands (%d %s%s); sizes read off it to about %.0f%%." % (
            mk["lane"], _kb(top["bp"]), _kb(bot["bp"]), len(mk["bands"]), mk.get("read", "matched"),
            ", %d labelled band%s not matched" % (mk["unassigned"], "s" if mk["unassigned"] > 1 else "") if mk["unassigned"] else "",
            max(1.0, mk["size_error_pct"]))
        if "volume_per_ng" in mk:
            txt += " Amounts from %d unsaturated ladder bands, scatter %.0f%%%s." % (
                mk["calibration_bands"], 100 * mk["calibration_cv"],
                "; brightness rises as DNA to the power %.2f, so amounts are rough" % mk["power"]
                if "power" in mk and not 0.75 <= mk["power"] <= 1.33 else "")
        else:
            txt += " Too few ladder bands are unsaturated to turn brightness into ng."
        say("marker_read", txt, lane=mk["lane"])
    mlanes = {mk["lane"] for mk in I.get("markers", [])}
    for n in sorted({b["n"] for b in I["bands"]} - mlanes):
        bs = [b for b in I["bands"] if b["n"] == n and "bp" in b and b["kind"] in ("tight", "smeary", "faint")]
        if not bs:
            continue
        main_ = max(bs, key=lambda b: b.get("intensity", {}).get("volume", 0))
        amt = ""
        if "ng" in main_:
            amt = (", under 1 ng" if main_["ng"] < 1 and not main_["ng_lower_bound"] else
                   ", %s%.0f ng" % ("at least " if main_["ng_lower_bound"] else "about ", main_["ng"]))
        rng = "" if main_["extrapolated"] else " (%s to %s)" % (_kb(main_["bp_range95"][0]), _kb(main_["bp_range95"][1]))
        say("product", "Lane %d: main band about %s%s%s%s." % (n, _kb(main_["bp"]), rng, amt,
            " (beyond the ladder, so the size is a guess)" if main_["extrapolated"] else ""), lane=n, bp=main_["bp"], ng=main_.get("ng"),
            bp_range95=main_.get("bp_range95"))
        E = lanes_by_n.get(n, {}).get("expected_bp") or (I.get("expected_bp") if lanes_by_n.get(n, {}).get("kind") != "empty" else None)
        if E:
            t, kv = expected_test(n, E, bs, main_)
            say("expected", t, lane=n, **kv)
    sat = sorted({b["n"] for b in I["bands"] if b.get("intensity", {}).get("saturated", 0) > 0.05})
    if sat:
        say("saturated", "The photo is saturated on bands in lane%s %s: their brightness cannot be measured, only bounded. "
            "A shorter exposure would let them be." % ("s" if len(sat) > 1 else "", _list(sat)), lanes=sat)
    if lanes and not I["bands"]:
        say("no_dna", "No DNA is seen anywhere on the gel.")
    return out


def _list(ns):
    ns = [str(n) for n in ns]
    return ns[0] if len(ns) == 1 else ", ".join(ns[:-1]) + " and " + ns[-1]


def ideal(L, im=None, ladder=None, ug=None, expected_bp=None):
    """The idealized gel, in u (wells across) and v (pixels down from the row along the DNA); with the photo,
    each band's fluorescence is measured too; and the findings."""
    F = frame(L)
    rgb = np.asarray(im.convert("RGB")) if im is not None else None
    items = L["items"]
    wells = {}
    for it in items:
        if it["label"] == "well" and it.get("row", 1) == 1:
            u, v = uv(it["xy"], F)
            wells[it["n"]] = {"n": it["n"], "u": round(u, 3), "v": round(v, 1), "partial": bool(it.get("partial")),
                              "off_row_steps": round(math.hypot(u - it["n"], v / F[3]), 3)}
    lanes = {}
    for it in items:
        if it["label"] == "lane" and it.get("row", 1) == 1:
            pts = np.asarray(it["points"], float)
            lanes[it["n"]] = {"n": it["n"], "kind": it["kind"], "path": pts,
                              "length": round(float(np.sum(np.hypot(*np.diff(pts, axis=0).T))), 1)}
            if it.get("ladder"):
                lanes[it["n"]]["ladder"] = it["ladder"]   # which marker, judged by eye from its pattern
            if it.get("expected_bp"):
                lanes[it["n"]]["expected_bp"] = it["expected_bp"]   # the size simulated from its construction file
    bands = []
    for it in items:
        if it["label"] != "band" or it.get("row", 1) != 1:
            continue
        ends = np.asarray(it["ends"], float)
        mid = ends.mean(0)
        b = {"n": it["n"], "kind": it["kind"]}
        if "bp" in it:
            b["bp_read"] = it["bp"]
        if it.get("anchor"):
            b["anchor"] = True
        lane = lanes.get(it["n"])
        well = wells[it["n"]]
        def v_of(p):
            if lane is not None:
                s, _ = along(lane["path"], p)
                v0 = uv(lane["path"][0], F)[1]
                return v0 + s
            return uv(p, F)[1]
        b["v"] = round(v_of(mid), 1)
        us = sorted(uv(p, F)[0] - uv(mid, F)[0] for p in ends)
        b["u0"], b["u1"] = round(well["u"] + us[0], 3), round(well["u"] + us[1], 3)
        if "span" in it:
            b["span"] = sorted(round(v_of(np.asarray(p, float)), 1) for p in it["span"])
        b["traced"] = lane is not None
        b["_m"] = (ends, _direction(lane["path"], mid) if lane is not None and len(lane["path"]) >= 2 else F[2], it.get("span"))
        bands.append(b)
    if rgb is not None:
        # how far each band may reach along its lane: halfway to the next band in the same lane
        for b in bands:
            others = [abs(o["v"] - b["v"]) for o in bands if o is not b and o["n"] == b["n"] and o["kind"] != "smear"]
            b["_reach"] = min(others) / 2 if others else None
        # the channel the DNA shows best in: the most total height above background over the bands
        best = max(range(3), key=lambda c: sum(max(0.0, intensity(rgb, *b["_m"][:2], F[3], b["_m"][2], b["_reach"], c)["peak"])
                                               for b in bands if b["kind"] != "in_well"))
        for b in bands:
            b["intensity"] = intensity(rgb, *b["_m"][:2], F[3], b["_m"][2], b["_reach"], best)
        # the cube and its aura: one threshold for the whole gel, 4 times its typical noise beside the bands
        tight = [b for b in bands if b["kind"] in ("tight", "smeary", "faint", "primer_dimer")]
        if tight:
            T = 4 * float(np.median([aura(rgb, *b["_m"][:2], F[3], best)["noise"] for b in tight]))
            for b in tight:
                others = [o["v"] - b["v"] for o in bands if o is not b and o["n"] == b["n"] and o["kind"] != "in_well"]
                b["aura"] = aura(rgb, *b["_m"][:2], F[3], best, T, others)
                # the cube refines where a band was read by a few pixels, never moves it: on an overloaded block
                # (DNA trailing up from a bright leading edge) its middle sits far above the edge the eye read,
                # and the size is the edge's (pP6-481 lane 3, 2026-12-12: 34 px, 3.5 kb read as 6.0 kb)
                off = b["aura"]["centre_offset_px"]
                if abs(off) <= CUBE_SHIFT_MAX * F[3]:
                    b["v_cube"] = round(b["v"] + off, 1)
                else:
                    b["cube_not_used_px"] = round(off, 1)
    for b in bands:
        b.pop("_m", None)
        b.pop("_reach", None)
    out = {"dna": L["dna"], "step_px": round(F[3], 2),
           "row_angle_deg": round(math.degrees(math.atan2(F[1][1], F[1][0])), 2),
           "wells": [wells[k] for k in sorted(wells)],
           "lanes": [{k: v for k, v in lanes[n].items() if k != "path"} for n in sorted(lanes)],
           "bands": sorted(bands, key=lambda b: (b["n"], b["v"])),
           "outline": [], "corners": [], "tears": [], "dye_fronts": [], "paper_labels": [], "artifacts": []}
    for it in items:
        k = it["label"]
        if k == "gel_edge":
            out["outline"].append([[round(a, 3) for a in uv(p, F)] for p in it["points"]])
        elif k == "gel_corner":
            out["corners"].append({"uv": [round(a, 3) for a in uv(it["xy"], F)], "state": it["state"]})
        elif k == "tear":
            out["tears"].append([[round(a, 3) for a in uv(p, F)] for p in it["points"]])
        elif k == "dye_front":
            out["dye_fronts"].append([[round(a, 3) for a in uv(p, F)] for p in it["points"]])
        elif k in ("paper_label", "artifact"):
            x0, y0, x1, y1 = it["box"]
            c = [uv(p, F) for p in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
            box = [round(min(a for a, _ in c), 3), round(min(b for _, b in c), 1),
                   round(max(a for a, _ in c), 3), round(max(b for _, b in c), 1)]
            if k == "paper_label":
                out["paper_labels"].append({"box": box, "text": it["text"]})
            else:
                out["artifacts"].append({"box": box, "kind": it["kind"]})
    if expected_bp:
        out["expected_bp"] = expected_bp
    if ladder is not None and rgb is not None:
        quantify(out, ladder, ug)
    out["findings"] = findings(L, out, F)
    return out


def _font(n):
    try:
        return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", n)
    except OSError:
        return ImageFont.load_default()


def _dash(d, pts, col, w, on=10, off=7):
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.asarray(a, float), np.asarray(b, float)
        L = float(np.hypot(*(b - a))) or 1e-9
        t = 0.0
        while t < L:
            t1 = min(L, t + on)
            d.line([tuple(a + (b - a) * t / L), tuple(a + (b - a) * t1 / L)], fill=col, width=w)
            t = t1 + off


def _key(entries, width):
    f = _font(20)
    k = Image.new("RGB", (width, 34 + 28 * len(entries)), (25, 25, 25))
    d = ImageDraw.Draw(k)
    d.text((10, 6), "key", fill="white", font=f)
    for i, (name, col) in enumerate(entries):
        y = 36 + 28 * i
        d.rectangle([10, y + 4, 40, y + 18], fill=col)
        d.text((50, y), name, fill="white", font=f)
    return k


def draw_labels(im, L, side=1600):
    s = side / max(im.size)
    base = im.convert("RGB").resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    d = ImageDraw.Draw(base)
    f = _font(max(14, round(side / 80)))
    S = lambda p: tuple(float(c) * s for c in p)                                  # noqa: E731
    used = []
    def use(name, col):
        if (name, col) not in used:
            used.append((name, col))
    for it in L["items"]:
        k = it["label"]
        if k == "gel_edge":
            d.line([S(p) for p in it["points"]] + [S(it["points"][0])], fill=COL[k], width=2); use("gel edge", COL[k])
        elif k == "tear":
            _dash(d, [S(p) for p in it["points"]], COL[k], 3); use("tear", COL[k])
        elif k == "dye_front":
            _dash(d, [S(p) for p in it["points"]], COL[k], 2); use("dye front", COL[k])
        elif k in ("paper_label", "artifact"):
            x0, y0, x1, y1 = it["box"]
            col = COL[k]
            d.rectangle([x0 * s, y0 * s, x1 * s, y1 * s], outline=col, width=2)
            t = it["text"] if k == "paper_label" else it["kind"]
            d.text((x0 * s + 3, y1 * s + 2), t, fill=col, font=f, stroke_width=2, stroke_fill=(0, 0, 0))
            use("paper label" if k == "paper_label" else "artifact", col)
    for it in L["items"]:
        if it["label"] == "lane":
            col = COL[it["kind"]]
            d.line([S(p) for p in it["points"]], fill=col, width=1)
            x, y = S(it["points"][-1])
            d.text((x + 4, y), it["kind"].replace("_", " "), fill=col, font=f, stroke_width=2, stroke_fill=(0, 0, 0))
            use("lane: " + it["kind"].replace("_", " "), col)
    for it in L["items"]:
        if it["label"] == "band":
            col = COL[it["kind"]]
            if "span" in it:
                (a, b) = it["span"]
                e0, e1 = np.asarray(it["ends"], float)
                half = (e1 - e0) / 2
                pa, pb = np.asarray(a, float), np.asarray(b, float)
                d.polygon([S(pa - half), S(pa + half), S(pb + half), S(pb - half)], outline=col, width=1)
            d.line([S(p) for p in it["ends"]], fill=col, width=3)
            use("band: " + it["kind"].replace("_", " "), col)
        elif it["label"] == "gel_corner":
            x, y = S(it["xy"])
            col = COL[it["state"]]
            if it["state"] == "broken":
                d.line([(x - 9, y - 9), (x + 9, y + 9)], fill=col, width=3); d.line([(x - 9, y + 9), (x + 9, y - 9)], fill=col, width=3)
            else:
                d.ellipse([x - 8, y - 8, x + 8, y + 8], outline=col, width=3)
            use("corner: " + it["state"].replace("_", " "), col)
    for it in L["items"]:
        if it["label"] == "well":
            col = COL["partial"] if it.get("partial") else COL["well"]
            x, y = S(it["xy"])
            d.ellipse([x - 6, y - 6, x + 6, y + 6], outline=col, width=2)
            d.text((x - 6, y - 30), str(it["n"]), fill=col, font=f, stroke_width=2, stroke_fill=(0, 0, 0))
            use("well, partial" if it.get("partial") else "well", col)
    k = _key(used, 300)
    out = Image.new("RGB", (base.width + k.width, max(base.height, k.height)), (25, 25, 25))
    out.paste(base, (0, 0))
    out.paste(k, (base.width, 0))
    return out


def draw_ideal(I, px_per_u=110, side=1100):
    """The idealized gel: wells across (u), distance down (v), at one scale, shrunk to fit `side` high."""
    vs = [v for poly in I["outline"] for _, v in poly] + [b["v"] for b in I["bands"]] + \
         [v for b in I["bands"] for v in b.get("span", [])] + [w["v"] for w in I["wells"]]
    us = [u for poly in I["outline"] for u, _ in poly] + [w["u"] for w in I["wells"]]
    if I["outline"]:
        vmin, vmax = min(vs), max(vs)
        umin, umax = min(us), max(us)
    else:
        vmin, vmax = -0.6 * I["step_px"], max(vs) + I["step_px"]
        umin, umax = min(us) - 0.8, max(us) + 0.8
    px_per_u = min(px_per_u, side * I["step_px"] / max(1.0, vmax - vmin))
    k = px_per_u / I["step_px"]                            # v drawn to the same scale as u: shapes keep their proportions
    M, top = 60, 110
    Wd = round((umax - umin) * px_per_u) + 2 * M
    lines = []
    for f_ in I.get("findings", []):
        words, line = f_["text"].split(), ""
        for w in words:
            if len(line) + len(w) > max(40, int(((umax - umin) * px_per_u + 2 * M) / 8.5)):
                lines.append(line)
                line = "   "
            line += w + " "
        lines.append(line)
    Hd = round((vmax - vmin) * k) + top + 70 + 22 * len(lines) + (10 if lines else 0)
    im = Image.new("RGB", (Wd, Hd), (30, 30, 34))
    d = ImageDraw.Draw(im, "RGBA")
    X = lambda u: M + (u - umin) * px_per_u                 # noqa: E731
    Y = lambda v: top + (v - vmin) * k                     # noqa: E731
    f, fs = _font(20), _font(15)
    for poly in I["outline"]:
        d.polygon([(X(u), Y(v)) for u, v in poly], fill=(70, 62, 52, 255), outline=COL["gel_edge"])
    if not I["outline"]:
        d.rectangle([X(umin), Y(vmin), X(umax), Y(vmax)], fill=(70, 62, 52, 255))
    # artifacts stay in the json but are not drawn: the ideal gel is the gel's own elements
    lanes = {l["n"]: l for l in I["lanes"]}
    for w in I["wells"]:
        l = lanes.get(w["n"])
        if l and l["kind"] == "marker":
            d.rectangle([X(w["n"] - 0.42), Y(0), X(w["n"] + 0.42), Y(vmax)], fill=(80, 255, 120, 22))
    for t in I["tears"]:
        _dash(d, [(X(u), Y(v)) for u, v in t], COL["tear"], 3)
    for t in I["dye_fronts"]:
        _dash(d, [(X(u), Y(v)) for u, v in t], COL["dye_front"], 2)
    for c in I["corners"]:
        u, v = c["uv"]
        col = COL[c["state"]]
        if c["state"] == "broken":
            d.line([(X(u) - 8, Y(v) - 8), (X(u) + 8, Y(v) + 8)], fill=col, width=3)
            d.line([(X(u) - 8, Y(v) + 8), (X(u) + 8, Y(v) - 8)], fill=col, width=3)
        else:
            d.ellipse([X(u) - 7, Y(v) - 7, X(u) + 7, Y(v) + 7], outline=col, width=3)
    hw = 0.36
    for w in I["wells"]:
        n = w["n"]
        x = X(n)
        col = COL["partial"] if w["partial"] else (20, 20, 20)
        d.rectangle([x - hw * px_per_u, Y(0) - 7, x + hw * px_per_u, Y(0) + 7], fill=col, outline=(200, 200, 200))
        d.text((x - 6, top - 60), str(n), fill="white", font=f)
        l = lanes.get(n)
        if l:
            d.text((x - hw * px_per_u, top - 34), l["kind"].replace("_", " "), fill=COL[l["kind"]], font=fs)
    vols = [b["intensity"]["volume"] for b in I["bands"] if "intensity" in b and b["kind"] != "in_well"]
    vmax_ = max(vols) if vols else 0
    for b in I["bands"]:
        col = COL[b["kind"]]
        if vmax_ > 0 and "intensity" in b and b["kind"] in ("tight", "smeary", "faint"):
            g = 0.25 + 0.75 * math.sqrt(max(0.0, b["intensity"]["volume"]) / vmax_)    # brightness: measured fluorescence
            col = tuple(int(c * g) for c in col)
        x0, x1 = X(b["n"] - hw), X(b["n"] + hw)
        y = Y(b["v"])
        if b["kind"] == "in_well":
            d.rectangle([x0, Y(0) - 7, x1, Y(0) + 7], fill=col + (200,))
        elif b["kind"] == "smear" and "span" in b:
            a, z = Y(b["span"][0]), Y(b["span"][1])
            for i in range(max(1, int(z - a))):
                d.line([(x0, a + i), (x1, a + i)], fill=col + (int(170 * (1 - i / max(1, z - a)) + 40),))
            d.line([(x0, y), (x1, y)], fill=col, width=2)
        elif b["kind"] == "smeary":
            for i in range(26):
                d.line([(x0, y + i), (x1, y + i)], fill=col + (int(160 * (1 - i / 26)),))
            d.rectangle([x0, y - 3, x1, y + 3], fill=col)
        elif b["kind"] == "primer_dimer":
            d.rectangle([x0, y - 7, x1, y + 7], fill=col + (140,))
        else:
            d.rectangle([x0, y - 3, x1, y + 3], fill=col + ((120,) if b["kind"] == "faint" else (255,)))
        if "bp" in b and b["kind"] != "in_well":
            if "ladder" in b:
                d.text((x0 - 46, y - 8), "%.1f" % (b["bp"] / 1000), fill=COL["marker"], font=fs)
            elif b["kind"] != "smear":
                t_ = _kb(b["bp"]) + ("" if "ng" not in b else ", %s%.0f ng" % (">" if b["ng_lower_bound"] else "", b["ng"]))
                d.text((x1 + 3, y - 8), t_, fill=(255, 255, 255), font=fs, stroke_width=2, stroke_fill=(30, 30, 34))
    for p in I["paper_labels"]:
        u0, v0, u1, v1 = p["box"]
        d.text((max(4, X(u0)), 6), p["text"][:60], fill="white", font=fs)
    y0_ = round((vmax - vmin) * k) + top + 60
    for i, line in enumerate(lines):
        d.text((12, y0_ + 22 * i), line, fill=(235, 235, 235), font=fs)
    d.text((M, Hd - 22), "v: pixels down the gel from the well row (step %.1f px); lanes straightened" % I["step_px"],
           fill=(170, 170, 170), font=fs)
    return im


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("photo", nargs="?")
    ap.add_argument("--labels")
    ap.add_argument("--out")
    ap.add_argument("--vocab", action="store_true", help="print the vocabulary and stop")
    ap.add_argument("--ladder", default="neb-1kb", help="the marker, by name in presets/ladders.json (default neb-1kb)")
    ap.add_argument("--ladder-ug", type=float, default=0.25,
                    help="ug of ladder per lane (default 0.25: the pP6 gels load 3 ul of a 6x dilution, 0.5 ul of the 500 ug/ml stock)")
    ap.add_argument("--expected-bp", type=int, help="the product's expected size, to compare each lane's main band with")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if a.vocab:
        print(vocab_text())
        return
    if not (a.photo and a.labels and a.out):
        raise SystemExit("%s: PHOTO, --labels and --out are needed (or --vocab)" % TOOL)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    gk.guard_out(a.out, [a.photo], TOOL)
    try:
        L = json.load(open(a.labels))
    except (OSError, ValueError) as e:
        raise gk.Refused("%s: cannot read %s (%s)" % (TOOL, a.labels, e))
    bad = check(L)
    if bad:
        raise gk.Refused("%s: %s:\n  %s" % (TOOL, a.labels, "\n  ".join(bad)))
    st = os.path.splitext(os.path.basename(a.photo))[0]
    im = ImageOps.exif_transpose(Image.open(a.photo))         # as grid.py shows it, whose pixels the labels are in
    LD = json.load(open(gk.LADDERS_FILE))["ladders"]
    if a.ladder not in LD:
        raise gk.Refused("%s: unknown ladder %r (known: %s)" % (TOOL, a.ladder, ", ".join(LD)))
    I = ideal(L, im, LD[a.ladder], a.ladder_ug, a.expected_bp)
    I["ladder"] = {"name": a.ladder, "ug_loaded": a.ladder_ug}
    I["photo"] = os.path.abspath(a.photo)
    I["labels"] = os.path.abspath(a.labels)
    files = {"labelled": os.path.join(a.out, "labelled_%s.png" % st),
             "ideal_json": os.path.join(a.out, "ideal_%s.json" % st),
             "ideal": os.path.join(a.out, "ideal_%s.png" % st)}
    draw_labels(im, L).save(files["labelled"])
    with open(files["ideal_json"], "w") as fh:
        json.dump(I, fh, indent=1)
    draw_ideal(I).save(files["ideal"])
    counts = {}
    for it in L["items"]:
        counts[it["label"]] = counts.get(it["label"], 0) + 1
    res = {"files": files, "counts": counts, "step_px": I["step_px"], "row_angle_deg": I["row_angle_deg"],
           "off_row": [w["n"] for w in I["wells"] if not w["partial"] and w["off_row_steps"] > 0.25],
           "findings": [f["text"] for f in I["findings"]]}
    if a.json:
        print(json.dumps(res, indent=1))
    else:
        for k, v in res.items():
            print("%s: %s" % (k, v))


if __name__ == "__main__":
    main()
