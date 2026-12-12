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
from PIL import Image, ImageDraw, ImageFont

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
             {"n": "int", "row": "int", "kind": ["marker", "single_product", "multi_band", "smear", "empty", "unclear"]}),
    "band": ("a band: its two ends across the lane, along its brightest line",
             {"ends": "segment"},
             {"n": "int", "row": "int", "kind": ["tight", "smeary", "smear", "primer_dimer", "in_well", "faint"],
              "span": "segment"}),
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


def ideal(L):
    """The idealized gel, in u (wells across) and v (pixels down from the row along the DNA)."""
    F = frame(L)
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
    bands = []
    for it in items:
        if it["label"] != "band" or it.get("row", 1) != 1:
            continue
        ends = np.asarray(it["ends"], float)
        mid = ends.mean(0)
        b = {"n": it["n"], "kind": it["kind"]}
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
        bands.append(b)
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
    M, top = 60, 80
    Wd = round((umax - umin) * px_per_u) + 2 * M
    Hd = round((vmax - vmin) * k) + top + 70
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
    for b in I["bands"]:
        col = COL[b["kind"]]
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
    for p in I["paper_labels"]:
        u0, v0, u1, v1 = p["box"]
        d.text((max(4, X(u0)), Hd - 44), p["text"][:60], fill="white", font=fs)
    d.text((M, Hd - 22), "v: pixels down the gel from the well row (step %.1f px); lanes straightened" % I["step_px"],
           fill=(170, 170, 170), font=fs)
    return im


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("photo", nargs="?")
    ap.add_argument("--labels")
    ap.add_argument("--out")
    ap.add_argument("--vocab", action="store_true", help="print the vocabulary and stop")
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
    im = Image.open(a.photo)
    I = ideal(L)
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
           "off_row": [w["n"] for w in I["wells"] if not w["partial"] and w["off_row_steps"] > 0.25]}
    if a.json:
        print(json.dumps(res, indent=1))
    else:
        for k, v in res.items():
            print("%s: %s" % (k, v))


if __name__ == "__main__":
    main()
