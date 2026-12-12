"""Gel-image toolkit: the dials, the provenance, and one function per stage.

Every tool in bin/gel/ is a thin command over a stage here, so each tool and the whole chain
compute with the same code (the shape of bin/plate/platekit.py). The stages, in order:

    find        crop the photo to the gel slab and deskew it (the angle that sharpens the lane and
                band profiles most); bands are made bright (INVERT)
    lanes       lane centres from the column profile: pitch by autocorrelation, peaks at least a
                fraction of a pitch apart, gaps of whole pitches filled (an empty lane is still a
                lane); LANE_X overrides with a list
    background  each lane's profile along migration, and its baseline: a 1-D morphological opening
                (the rolling ball with a flat element), a straight line between end percentiles, or none
    bands       peaks of the corrected profile: prominence in robust noise units, width, minimum
                separation, wells skipped; parabolic refinement; clipped-pixel fraction per band
    ladder      the marker lane (named or the best-fitting) and its bands assigned to a named ladder
                definition (presets/ladders.json), log10(bp) fitted against migration
    size        every other band sized against the fit, with the fit's residual where it sits
    call        is the expected product present in each lane: its size and relative intensity
    overlay     lanes, bands and sizes drawn on a copy of the deskewed slab

Every number a stage decides with is a named dial in PARAMS (docs/GEL-IMAGE-ANALYSIS.md, "What to
borrow"). numpy and PIL only: scipy and scikit-image are not settled for this machine. Each tool
writes settings.json: the dials as resolved, the preset, the toolkit's git commit, each photo's sha256.
"""
import hashlib
import json
import math
import os
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = os.path.dirname(os.path.realpath(__file__))
LADDERS_FILE = os.path.join(HERE, "presets", "ladders.json")

PARAMS = {
    "WORK": 1000,                 # long side, in pixels, that analysis runs at
    "ROTATE": "0",                # quarter turns counter-clockwise applied on load, so the wells are at the top: 0, 90, 180, 270
    "SIGNAL": "gray",             # channel bands are read on: 'gray' mean of RGB, 'green' (SYBR on blue light), 'max'
    "INVERT": "auto",             # bands dark on light? 'auto' (slab median above 128), 'yes', 'no'
    "GEL_CROP": "auto",           # 'auto' (slab = the largest region unlike the border), 'none', or 'x0,y0,x1,y1' fractions
    "CROP_DIFF": 25.0,            # grey levels a pixel must differ from the border median to count as slab
    "CROP_MIN_FRAC": 0.10,        # a slab smaller than this fraction of the photo is not trusted: whole photo used
    "CROP_INSET_FRAC": 0.04,      # trim inward from the slab's box, as a fraction of its size (edges, rotation wedges)
    "DESKEW_DEG": "auto",         # 'auto' (search), or a fixed angle in degrees (0 = none)
    "DESKEW_MAX_DEG": 5.0,        # auto searches +/- this ...
    "DESKEW_STEP_DEG": 0.25,      # ... in steps of this
    "WELL_SKIP_FRAC": 0.08,       # top fraction of the slab not read for lanes or bands (the wells)
    "LANE_X": "",                 # override: lane centres as fractions of slab width, comma-separated
    "LANES": 0,                   # keep this many lanes, the most prominent (0 = as found)
    "LANE_PITCH_MIN_FRAC": 0.03,  # lane pitch searched between these fractions of slab width
    "LANE_PITCH_MAX_FRAC": 0.35,
    "LANE_PROM_Z": 4.0,           # a lane peak's prominence, in robust noise units of the column profile ...
    "LANE_PROM_FRAC": 0.10,       # ... and at least this fraction of the most prominent lane
    "LANE_MIN_SEP_X_PITCH": 0.6,  # lane centres at least this many pitches apart
    "LANE_FILL_GAPS": 1,          # a gap of k whole pitches between lanes holds k-1 (empty) lanes
    "LANE_WIDTH_X_PITCH": 0.5,    # width averaged across for a lane's profile, in pitches
    "BACKGROUND": "opening",      # lane baseline: 'opening' (1-D rolling ball, flat), 'linear', 'none'
    "BG_WINDOW_FRAC": 0.10,       # opening window, as a fraction of slab height (wider than any band)
    "BG_LINEAR_PCT": 20.0,        # linear baseline: this percentile of each end tenth
    "BAND_SMOOTH_FRAC": 0.004,    # gaussian sigma on the lane profile, fraction of slab height
    "BAND_PROM_Z": 6.0,           # a band's prominence, in robust noise units of the lane profile
    "BAND_MIN_WIDTH_FRAC": 0.003,  # a band's width at half prominence, at least this fraction of slab height
    "BAND_MIN_SEP_FRAC": 0.010,   # bands at least this fraction of slab height apart (weaker one dropped)
    "SAT_LEVEL": 250,             # raw grey level counted as clipped
    "SAT_WARN_FRAC": 0.005,       # a band with more clipped pixels than this is flagged saturated
    "LADDER": "neb-1kb",          # ladder definition, by name, in presets/ladders.json
    "LADDER_LANE": "auto",        # 'auto' (the lane that fits the ladder best) or a lane number from 1
    "LADDER_MIN_BANDS": 5,        # fewest assigned bands a ladder fit is accepted on
    "LADDER_MISS_PENALTY": 0.01,  # score added per ladder size left unassigned (log10 units)
    "FIT": "quadratic",           # log10(bp) against migration: 'linear', 'quadratic', 'piecewise'
    "EXTRAPOLATE": 0,             # size bands outside the ladder's span (1) or report them unsized (0)
    "EXPECTED_BP": 0,             # call: the product's expected size (0 = refuse to call)
    "CALL_TOL_FRAC": 0.15,        # call: a band within this fraction of EXPECTED_BP is the product
    # isolate (bin/gel/isolate.py): the gel as the region inside a colour range, cut out as one four-sided shape
    "ISO_WORK": 600,              # long side, in pixels, isolate runs at
    "ISO_HUE_MIN": 15.0,          # hue range, degrees (0 red, 30 orange, 60 yellow, 120 green, 240 blue); MIN > MAX wraps through 0
    "ISO_HUE_MAX": 45.0,
    "ISO_SAT_MIN": 0.40,          # saturation, 0 to 1: grey, white and black are out of range below this
    "ISO_VAL_MIN": 80,            # brightness, 0 to 255
    "ISO_VAL_MAX": 255,
    "ISO_CLOSE_PX": 4,            # in-range pixels closed by this radius first (bands, wells, writing make holes and gaps)
    "ISO_OPEN_PX": 3,             # then opened by this radius (cuts thin bridges to tape or glare of the same colour)
    "ISO_MIN_FRAC": 0.01,         # a region smaller than this fraction of the photo is not the gel
    "ISO_PICK": "largest",        # which in-range region is the gel: 'largest', or 'x,y' (fractions of the photo) inside it
    "ISO_CROP_PAD_FRAC": 0.0,     # crop this fraction of the gel's size beyond its four sides (negative trims inward)
    "ISO_FLAT_PX": 0,             # lighting flattened first: each pixel divided by the mean brightness within this radius
                                  # (at ISO_WORK size); 0 is off. When on, ISO_VAL_* are brightness relative to the
                                  # neighbourhood, 128 being equal to it, so a shadow or hotspot over part of the gel drops out
    "ISO_SIDES": "edges",         # 'edges': each side refitted to the strongest colour edge near it; 'hull': the region's outline
    "ISO_EDGE_SEARCH_FRAC": 0.08, # how far each side looks for its edge, either way, as a fraction of the gel's mean side
    "ISO_EDGE_SAMPLES": 40,       # points sampled along each side
    "ISO_EDGE_TOL_PX": 3.0,       # a sampled edge point further than this (work pixels) from the fitted line is dropped
    "ISO_EDGE_KEEP_MIN": 0.35,    # a side keeps its outline position unless at least this fraction of its points agree on a line
}
CHOICES = {"ROTATE": ("0", "90", "180", "270"), "SIGNAL": ("gray", "green", "max"), "INVERT": ("auto", "yes", "no"),
           "BACKGROUND": ("opening", "linear", "none"), "FIT": ("linear", "quadratic", "piecewise")}
_F = ["WORK", "ROTATE", "SIGNAL", "INVERT", "GEL_CROP", "CROP_DIFF", "CROP_MIN_FRAC", "CROP_INSET_FRAC", "DESKEW_DEG",
      "DESKEW_MAX_DEG", "DESKEW_STEP_DEG"]
_L = _F + ["WELL_SKIP_FRAC", "LANE_X", "LANES", "LANE_PITCH_MIN_FRAC", "LANE_PITCH_MAX_FRAC", "LANE_PROM_Z",
           "LANE_PROM_FRAC", "LANE_MIN_SEP_X_PITCH", "LANE_FILL_GAPS", "LANE_WIDTH_X_PITCH"]
_G = _L + ["BACKGROUND", "BG_WINDOW_FRAC", "BG_LINEAR_PCT"]
_B = _G + ["BAND_SMOOTH_FRAC", "BAND_PROM_Z", "BAND_MIN_WIDTH_FRAC", "BAND_MIN_SEP_FRAC", "SAT_LEVEL", "SAT_WARN_FRAC"]
_D = _B + ["LADDER", "LADDER_LANE", "LADDER_MIN_BANDS", "LADDER_MISS_PENALTY", "FIT"]
STAGE_DIALS = {"find": _F, "lanes": _L, "background": _G, "bands": _B, "ladder": _D, "size": _D + ["EXTRAPOLATE"],
               "call": _D + ["EXTRAPOLATE", "EXPECTED_BP", "CALL_TOL_FRAC"],
               "overlay": _D + ["EXTRAPOLATE", "EXPECTED_BP", "CALL_TOL_FRAC"]}
PARAMS.update({
    "EDG_WORK": 800,              # long side, in pixels, gel.edges runs at
    "EDG_SMOOTH_PX": 2,           # colour smoothed over this radius before edges are measured (grain, scratches)
    "EDG_MIN_CHANGE": 3.0,        # a colour change smaller than this (0 to 255 units) is never an edge, whatever the percentiles
    "EDG_STRENGTH_PCT": 88,       # an edge pixel is among the strongest colour changes: above this percentile
    "EDG_MIN_LEN_FRAC": 0.12,     # a straight edge is drawn only if at least this fraction of the photo's long side
    "EDG_GAP_PX": 6,              # gaps up to this long (work pixels) along a line are bridged (a well, a band, a speck)
    "EDG_ANGLE_TOL_DEG": 20,      # an edge pixel supports a line only if its colour change runs across the line, within this
    "EDG_STRAIGHT_TOL_PX": 2.0,   # a straight edge's pixels lie within this of its line (90th percentile); bent ones are curves
    "EDG_MAX_LINES": 30,          # at most this many edges are numbered and drawn, longest first
    "EDG_PICK": "",               # the gel's four sides, by the numbers drawn ('3,7,12,15'); empty: draw the edges only
    "EDG_WEAK_PCT": 75,           # curves: traced through pixels above this percentile, if connected to one above EDG_STRENGTH_PCT
    "EDG_CURVE_MIN_LEN_FRAC": 0.06,  # a traced curve is drawn only if at least this fraction of the photo's long side
    "EDG_TURN_MAX_DEG": 35,       # a traced curve is split where it turns more sharply than this within EDG_TURN_SPAN_PX
    "EDG_TURN_SPAN_PX": 10,
    "EDG_MAX_CURVES": 25,         # at most this many curves are drawn (labelled c1, c2, ...), longest first
    "EDG_OUTLINE": "",            # the gel's outline, edges in order round it ('4,c2,3,5,R'); consecutive straight edges meet
                                  # at their crossing, anything else is joined end to end with a straight piece
    "EDG_CORNER_MIN_DEG": 30,     # two straight edges meeting at less than this angle are joined end to end, not at a crossing
    "EDG_JOIN_REACH_FRAC": 0.2,   # a crossing further than this fraction of the photo's long side from both ends is not used
})
PARAMS.update({                   # gel.wells: rows of repeated shapes, the wells picked by eye (wells.py)
    "WEL_WORK": 800,              # the photo's long side, in pixels, while shapes are measured
    "WEL_SIZES": "6,9,13,19,27,40,58",  # shape widths tried, in pixels at WEL_WORK
    "WEL_ASPECTS": "1,2.5,4",     # and width to height ratios (each also turned on end): wells are slots
    "WEL_MIN_Z": 2.5,             # a shape is at least this many typical differences darker (or brighter) than round it
    "WEL_MAX_SHAPES": 150,        # at most this many shapes of each size and kind, strongest first
    "WEL_SHAPE_MIN": 0.5,         # shapes in one row look at least this alike (1: the same pattern)
    "WEL_SPACING": "1.2,6",       # a row's step, as least and most, in shape sizes (the square root of width x height)
    "WEL_STEP_TOL": 0.25,         # a shape joins a row within this fraction of the step of where the next is due
    "WEL_MAX_GAP": 1,             # this many empty places in a row may be crossed (a missing or unloaded well)
    "WEL_MIN_WELLS": 4,           # a row has at least this many shapes
    "WEL_MAX_ROWS": 5,            # at most this many rows are drawn, strongest first, for picking by eye (WEL_PICK); on gel crops of 17 clicked gels the best of the first 5 paired 83 of 99 wells, of the first 20 also 83, the first alone 51
    "WEL_COUNT": 0,               # the wells, counted by eye; 2 or more: rows are N alike patches at an even step
    "WEL_SPAN": "0.5,0.98",       # with WEL_COUNT: the N wells span, first to last, this fraction of the gel's length, least and most
    "WEL_ANGLE_TOL_DEG": 3.5,     # with WEL_COUNT: rows tried within this of the crop's two axes, every half degree (the crop is squared by the gel's edges, and wells run along an edge; at 6 rows tilted across the wells won)
    "WEL_PICK": "",               # the wells: a row by the name drawn ('R3'), or rows joined ('R3+R7'); empty: draw rows only
    "WEL_DOWN": "auto",           # which side of the wells the DNA runs to: auto (the side with more gel) or flip (the other)
    "WEL_READ": "",               # a reading of the wells by eye (JSON: wells as pixel centres in this photo, dna, confidence, notes); set, it replaces the search: the row is fitted to it
    "WEL_READ_FIT": "even",       # with WEL_READ: even (a straight row, evenly spaced, fitted to the centres read; on 17 clicked gels 91 of 99 within a quarter spacing, as read 85), line (straight only) or asread
    "WEL_READ_TOL": 0.25,         # with WEL_READ: a centre read further than this fraction of a step from the fitted row is reported off the row (a bad read, or not a well)
})
CHOICES["WEL_DOWN"] = ["auto", "flip"]
CHOICES["WEL_READ_FIT"] = ["even", "line", "asread"]
STAGE_DIALS["wells"] = [k for k in PARAMS if k.startswith("WEL_")]
STAGE_DIALS["edges"] = [k for k in PARAMS if k.startswith("EDG_")]
STAGE_DIALS["isolate"] = [k for k in PARAMS if k.startswith("ISO_")]
STAGES = ["find", "lanes", "background", "bands", "ladder", "size", "call"]


class Refused(SystemExit):
    pass


# ---- dials and provenance (as bin/plate/platekit.py) -----------------------------------------

def resolve(params_file=None, sets=(), tool="gel"):
    """PARAMS overridden by a --params file, then by each --set; (params, preset). Unknown names are
    refused by name; values take the type of their default; a named choice must be one of its choices."""
    P, preset, over = dict(PARAMS), None, []
    if params_file:
        with open(params_file) as f:
            d = json.load(f)
        if not isinstance(d, dict):
            raise Refused("%s: --params %s is not a JSON object" % (tool, params_file))
        if "params" in d:
            preset = d.get("preset")
            d = d["params"]
        over += list(d.items())
    for kv in sets:
        if "=" not in kv:
            raise Refused("%s: --set wants NAME=VALUE, got %r" % (tool, kv))
        over.append(tuple(kv.split("=", 1)))
    for k, v in over:
        if k not in PARAMS:
            raise Refused("%s: unknown parameter '%s' (known: %s)" % (tool, k, ", ".join(PARAMS)))
        if k in CHOICES:
            if v not in CHOICES[k]:
                raise Refused("%s: parameter '%s' is one of %s, got %r" % (tool, k, "/".join(CHOICES[k]), v))
            P[k] = v
            continue
        if isinstance(PARAMS[k], str):
            P[k] = str(v)
            continue
        try:
            f = float(v)
        except (TypeError, ValueError):
            raise Refused("%s: parameter '%s' wants a number, got %r" % (tool, k, v))
        if isinstance(PARAMS[k], int):
            if not f.is_integer():
                raise Refused("%s: parameter '%s' wants a whole number, got %r" % (tool, k, v))
            f = int(f)
        P[k] = f
    ladder_def(P, tool)  # an unknown ladder is refused before anything runs
    return P, preset


def ladder_def(P, tool="gel"):
    with open(LADDERS_FILE) as f:
        L = json.load(f)["ladders"]
    if P["LADDER"] not in L:
        raise Refused("%s: unknown ladder '%s' (known: %s)" % (tool, P["LADDER"], ", ".join(L)))
    return L[P["LADDER"]]


def _git(*args):
    try:
        return subprocess.run(["git", "-C", HERE, *args], capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def settings(tool, stage, P, preset, photos, params_file=None):
    """settings.json: the resolved dials, which of them this stage reads, the preset, the ladder
    definition, the last commit touching bin/gel/ and whether it had uncommitted changes, photo sha256."""
    dirty = _git("status", "--porcelain", "--", ".")
    return {"tool": "bin/gel/" + tool, "stage": stage, "commit": _git("log", "-1", "--format=%H", "--", ".") or None,
            "uncommitted_changes": None if dirty is None else dirty != "",
            "preset": preset, "params_file": os.path.abspath(params_file) if params_file else None,
            "params": P, "stage_dials": STAGE_DIALS.get(stage, list(P)),
            "ladder": {P["LADDER"]: ladder_def(P)},
            "photos": {os.path.basename(p): {"sha256": sha256(p), "path": os.path.abspath(p)} for p in photos}}


def guard_out(out, photos, tool):
    """Outputs are new files under --out, never beside the photos."""
    os.makedirs(out, exist_ok=True)
    for p in photos:
        if os.path.dirname(os.path.realpath(p)) == os.path.realpath(out):
            raise Refused("%s: --out must not be the folder holding the photos" % tool)


# ---- 1-D helpers -----------------------------------------------------------------------------

def gauss1(v, sigma):
    if sigma <= 0.3:
        return v.astype(float)
    r = int(math.ceil(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    return np.convolve(np.pad(v.astype(float), r, mode="edge"), k / k.sum(), mode="valid")


def _slide(v, w, fn):
    w = max(1, int(w)) | 1
    p = np.pad(v, w // 2, mode="edge")
    return fn(np.lib.stride_tricks.sliding_window_view(p, w), axis=1)


def opening(v, w):
    return _slide(_slide(v, w, np.min), w, np.max)


def noise(v):
    """Robust noise of a profile: MAD of its first differences, as a standard deviation of one sample."""
    d = np.diff(v)
    return float(1.4826 * np.median(np.abs(d - np.median(d))) / math.sqrt(2)) or 1e-6


def peaks(v, min_prom, min_width=0.0, min_sep=1.0):
    """Local maxima with prominence >= min_prom, width at half prominence >= min_width, at least
    min_sep apart (the more prominent kept); each {i, y (parabolic), prom, width}, by position."""
    n, out = len(v), []
    for i in range(1, n - 1):
        if not (v[i] > v[i - 1] and v[i] >= v[i + 1]):
            continue
        l = i
        lmin = v[i]
        while l > 0 and v[l - 1] <= v[i]:
            l -= 1
            lmin = min(lmin, v[l])
        r = i
        rmin = v[i]
        while r < n - 1 and v[r + 1] <= v[i]:
            r += 1
            rmin = min(rmin, v[r])
        prom = v[i] - max(lmin, rmin)
        if prom < min_prom:
            continue
        half = v[i] - prom / 2
        a = i
        while a > 0 and v[a - 1] > half:
            a -= 1
        b = i
        while b < n - 1 and v[b + 1] > half:
            b += 1
        width = b - a + 1
        if width < min_width:
            continue
        den = v[i - 1] - 2 * v[i] + v[i + 1]
        off = 0.5 * (v[i - 1] - v[i + 1]) / den if den != 0 else 0.0
        out.append({"i": i, "y": i + float(np.clip(off, -0.5, 0.5)), "prom": float(prom), "width": int(width),
                    "lo": a, "hi": b})
    kept = []
    for p in sorted(out, key=lambda p: -p["prom"]):
        if all(abs(p["y"] - k["y"]) >= min_sep for k in kept):
            kept.append(p)
    return sorted(kept, key=lambda p: p["y"])


# ---- stages ----------------------------------------------------------------------------------

def load(path, P):
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    if P["ROTATE"] != "0":
        im = im.rotate(int(P["ROTATE"]), expand=True)
    s = min(1.0, P["WORK"] / max(im.size))
    if s < 1.0:
        im = im.resize((round(im.size[0] * s), round(im.size[1] * s)), Image.LANCZOS)
    return im


def channel(rgb, P):
    if P["SIGNAL"] == "green":
        return rgb[..., 1]
    if P["SIGNAL"] == "max":
        return rgb.max(axis=2)
    return rgb.mean(axis=2)


def _border(a):
    return np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])


def slab_box(g, P):
    """(x0, y0, x1, y1) of the gel slab in grey image g, or the whole image."""
    H, W = g.shape
    if P["GEL_CROP"] == "none":
        return (0, 0, W, H)
    if P["GEL_CROP"] != "auto":
        try:
            f = [float(t) for t in P["GEL_CROP"].split(",")]
            assert len(f) == 4
        except (ValueError, AssertionError):
            raise Refused("GEL_CROP wants 'auto', 'none' or x0,y0,x1,y1 fractions, got %r" % P["GEL_CROP"])
        return (int(f[0] * W), int(f[1] * H), int(f[2] * W), int(f[3] * H))
    m = np.abs(g - np.median(_border(g))) > P["CROP_DIFF"]
    rows, cols = np.where(m.mean(axis=1) > 0.5)[0], np.where(m.mean(axis=0) > 0.5)[0]
    if len(rows) == 0 or len(cols) == 0:
        return (0, 0, W, H)
    box = (int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1)
    if (box[2] - box[0]) * (box[3] - box[1]) < P["CROP_MIN_FRAC"] * W * H:
        return (0, 0, W, H)
    return box


def inset(box, f):
    x0, y0, x1, y1 = box
    dx, dy = int((x1 - x0) * f), int((y1 - y0) * f)
    return (x0 + dx, y0 + dy, x1 - dx, y1 - dy)


def _sharp(a):
    return float(np.sum(np.diff(a.mean(axis=0)) ** 2) + np.sum(np.diff(a.mean(axis=1)) ** 2))


def deskew_angle(g, P):
    if P["DESKEW_DEG"] != "auto":
        try:
            return float(P["DESKEW_DEG"])
        except ValueError:
            raise Refused("DESKEW_DEG wants 'auto' or degrees, got %r" % P["DESKEW_DEG"])
    if P["DESKEW_MAX_DEG"] <= 0:
        return 0.0
    im = Image.fromarray(g.astype(np.float32), mode="F")
    H, W = g.shape
    c = (int(W * 0.15), int(H * 0.15), int(W * 0.85), int(H * 0.85))
    best = (-1.0, 0.0)
    for a in np.arange(-P["DESKEW_MAX_DEG"], P["DESKEW_MAX_DEG"] + 1e-9, P["DESKEW_STEP_DEG"]):
        r = np.asarray(im.rotate(float(a), resample=Image.BILINEAR).crop(c))
        s = _sharp(r)
        if s > best[0] + 1e-9 or (abs(s - best[0]) <= 1e-9 and abs(a) < abs(best[1])):
            best = (s, float(a))
    return round(best[1], 3)


def find(im, P):
    """The slab: crop box (in the deskewed working image), angle, the slab's RGB, raw grey and band signal."""
    rgb = np.asarray(im, dtype=np.float32)
    g0 = channel(rgb, P)
    first = inset(slab_box(g0, P), P["CROP_INSET_FRAC"])
    ang = deskew_angle(g0[first[1]:first[3], first[0]:first[2]], P)
    fill = tuple(int(v) for v in np.median(np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]), axis=0))
    rim = im.rotate(ang, resample=Image.BICUBIC, fillcolor=fill) if ang else im
    rgb = np.asarray(rim, dtype=np.float32)
    box = inset(slab_box(channel(rgb, P), P), P["CROP_INSET_FRAC"])
    x0, y0, x1, y1 = box
    srgb = rgb[y0:y1, x0:x1]
    raw = channel(srgb, P)
    inv = P["INVERT"] == "yes" or (P["INVERT"] == "auto" and float(np.median(raw)) > 128)
    sig = (255.0 - raw) if inv else raw
    return {"work_size": list(im.size), "deskew_deg": ang, "crop_box": [int(v) for v in box], "inverted": inv,
            "rotated": rim, "slab_rgb": srgb, "raw": raw, "signal": sig}


def lanes(f, P):
    """Lane centres (x in slab px), pitch and half-width."""
    S = f["signal"]
    H, W = S.shape
    y0 = int(P["WELL_SKIP_FRAC"] * H)
    if P["LANE_X"].strip():
        try:
            xs = [float(t) * W for t in P["LANE_X"].split(",")]
        except ValueError:
            raise Refused("LANE_X wants fractions of slab width, comma-separated, got %r" % P["LANE_X"])
        pitch = float(np.median(np.diff(xs))) if len(xs) > 1 else W / 4.0
        src = "LANE_X"
    else:
        prof = S[y0:].mean(axis=0)
        prof = prof - opening(prof, 0.5 * P["LANE_PITCH_MAX_FRAC"] * W)
        prof = gauss1(prof, max(1.0, 0.005 * W))
        c = prof - prof.mean()
        ac = np.correlate(c, c, mode="full")[len(c) - 1:]
        lo, hi = max(2, int(P["LANE_PITCH_MIN_FRAC"] * W)), min(len(ac) - 2, int(P["LANE_PITCH_MAX_FRAC"] * W))
        pk = peaks(ac[:hi + 1], 0.0)
        pk = [p for p in pk if lo <= p["y"] <= hi]
        pitch = max(pk, key=lambda p: ac[p["i"]])["y"] if pk else W / 8.0
        found = peaks(prof, P["LANE_PROM_Z"] * noise(prof), min_sep=P["LANE_MIN_SEP_X_PITCH"] * pitch)
        top = max([p["prom"] for p in found] or [0])
        found = [p for p in found if p["prom"] >= P["LANE_PROM_FRAC"] * top]
        if P["LANES"] > 0:
            found = sorted(sorted(found, key=lambda p: -p["prom"])[:P["LANES"]], key=lambda p: p["y"])
        xs = [p["y"] for p in found]
        if P["LANE_FILL_GAPS"] and len(xs) > 1:
            filled = [xs[0]]
            for x in xs[1:]:
                k = int(round((x - filled[-1]) / pitch))
                filled += [filled[-1] + (x - filled[-1]) * j / k for j in range(1, k)] if k >= 2 else []
                filled.append(x)
            xs = filled
        src = "profile"
    half = max(1, int(P["LANE_WIDTH_X_PITCH"] * pitch / 2))
    return {"pitch": round(float(pitch), 2), "half_width": half, "source": src,
            "lanes": [{"lane": i + 1, "x": round(float(x), 1), "x_frac": round(float(x) / W, 4)} for i, x in enumerate(xs)]}


def profiles(f, L, P):
    """Each lane's profile along migration, its baseline and the corrected profile."""
    S = f["signal"]
    H, W = S.shape
    y0 = int(P["WELL_SKIP_FRAC"] * H)
    out = []
    for ln in L["lanes"]:
        a, b = max(0, int(ln["x"] - L["half_width"])), min(W, int(ln["x"] + L["half_width"]) + 1)
        prof = S[:, a:b].mean(axis=1) if b > a else np.zeros(H)
        if P["BACKGROUND"] == "opening":
            base = opening(gauss1(prof, 1.0), P["BG_WINDOW_FRAC"] * H)
        elif P["BACKGROUND"] == "linear":
            t = max(2, (H - y0) // 10)
            l, r = np.percentile(prof[y0:y0 + t], P["BG_LINEAR_PCT"]), np.percentile(prof[-t:], P["BG_LINEAR_PCT"])
            base = np.interp(np.arange(H), [y0 + t / 2, H - t / 2], [l, r])
        else:
            base = np.zeros(H)
        corr = prof - base
        corr[:y0] = 0.0
        out.append({"lane": ln["lane"], "x0": a, "x1": b, "profile": prof, "baseline": base, "corrected": corr})
    return out


def bands(f, prof, P):
    H = f["signal"].shape[0]
    y0 = int(P["WELL_SKIP_FRAC"] * H)
    res = []
    for pr in prof:
        c = pr["corrected"]
        sm = gauss1(c, P["BAND_SMOOTH_FRAC"] * H)
        nz = noise(c[y0:])
        bl = []
        for p in peaks(sm, P["BAND_PROM_Z"] * nz, P["BAND_MIN_WIDTH_FRAC"] * H, P["BAND_MIN_SEP_FRAC"] * H):
            if p["i"] < y0:
                continue
            box = f["raw"][p["lo"]:p["hi"] + 1, pr["x0"]:pr["x1"]]
            sat = float(np.mean(box >= P["SAT_LEVEL"])) if box.size else 0.0
            bl.append({"y": round(p["y"], 2), "prominence": round(p["prom"], 2), "snr": round(p["prom"] / nz, 1),
                       "width": p["width"], "volume": round(float(np.clip(c[p["lo"]:p["hi"] + 1], 0, None).sum()), 1),
                       "clipped_frac": round(sat, 4), "saturated": sat > P["SAT_WARN_FRAC"]})
        res.append({"lane": pr["lane"], "noise": round(nz, 3), "bands": bl})
    return res


def _fit(ys, lb, kind):
    ys, lb = np.asarray(ys, float), np.asarray(lb, float)
    if kind == "piecewise":
        o = np.argsort(ys)
        fn = lambda y: np.interp(y, ys[o], lb[o])  # noqa: E731
        res = []
        for i in range(len(ys)):  # leave-one-out: an interpolant through every point has no residual
            m = np.arange(len(ys)) != i
            oo = np.argsort(ys[m])
            res.append(float(np.interp(ys[i], ys[m][oo], lb[m][oo]) - lb[i]))
        return fn, np.array(res)
    c = np.polyfit(ys, lb, 1 if kind == "linear" else 2)
    return (lambda y: np.polyval(c, y)), np.polyval(c, ys) - lb


def ladder(B, P):
    """The marker lane and its bands assigned to the named ladder; the fit of log10(bp) on migration."""
    sizes = sorted(ladder_def(P)["bp"], reverse=True)
    if P["LADDER_LANE"] == "auto":
        cand = [b for b in B if len(b["bands"]) >= P["LADDER_MIN_BANDS"]]
    else:
        try:
            n = int(P["LADDER_LANE"])
        except ValueError:
            raise Refused("LADDER_LANE wants 'auto' or a lane number, got %r" % P["LADDER_LANE"])
        cand = [b for b in B if b["lane"] == n]
        if not cand:
            raise Refused("LADDER_LANE %d: no such lane (lanes 1-%d)" % (n, len(B)))
    best = None
    for b in cand:
        ys = [x["y"] for x in b["bands"]]
        for i in range(len(sizes)):
            for j in range(len(ys)):
                k = min(len(sizes) - i, len(ys) - j)
                if k < P["LADDER_MIN_BANDS"]:
                    continue
                yy, bp = ys[j:j + k], sizes[i:i + k]
                _, r = _fit(yy, np.log10(bp), P["FIT"])
                score = float(np.sqrt(np.mean(r ** 2))) + P["LADDER_MISS_PENALTY"] * (len(sizes) - k)
                if best is None or score < best[0]:
                    best = (score, b["lane"], yy, bp, r)
    if best is None:
        return {"ladder": P["LADDER"], "ladder_lane": None,
                "error": "no lane has %d bands that fit ladder %s" % (P["LADDER_MIN_BANDS"], P["LADDER"])}
    score, lane, yy, bp, r = best
    fn, _ = _fit(yy, np.log10(bp), P["FIT"])
    resid = [float(10 ** (np.log10(b) + e) / b - 1) for b, e in zip(bp, r)]
    return {"ladder": P["LADDER"], "ladder_lane": lane, "fit": P["FIT"], "score": round(score, 4),
            "rms_residual_frac": round(float(np.sqrt(np.mean(np.square(resid)))), 4),
            "assigned": [{"y": y, "bp": b, "residual_frac": round(e, 4)} for y, b, e in zip(yy, bp, resid)],
            "_fn": fn}


def size(B, LD, P):
    if LD.get("ladder_lane") is None:
        return [{"lane": b["lane"], "bands": [dict(x, bp=None, note="no ladder fit") for x in b["bands"]]} for b in B]
    ys = [a["y"] for a in LD["assigned"]]
    rs = [abs(a["residual_frac"]) for a in LD["assigned"]]
    lo, hi = min(ys), max(ys)
    o = np.argsort(ys)
    out = []
    for b in B:
        if b["lane"] == LD["ladder_lane"]:
            continue
        bl = []
        for x in b["bands"]:
            inside = lo <= x["y"] <= hi
            bp = float(10 ** LD["_fn"](x["y"])) if inside or P["EXTRAPOLATE"] else None
            bl.append(dict(x, bp=None if bp is None else round(bp), inside_ladder=inside,
                           residual_frac=round(float(np.interp(x["y"], np.asarray(ys)[o], np.asarray(rs)[o])), 4)))
        out.append({"lane": b["lane"], "bands": bl})
    return out


def call(S, LD, P):
    if P["EXPECTED_BP"] <= 0:
        raise Refused("gel.call: set EXPECTED_BP (the product's expected size in bp)")
    exp, tol = P["EXPECTED_BP"], P["CALL_TOL_FRAC"]
    out = []
    for l in S:
        tot = sum(x["volume"] for x in l["bands"]) or 0.0
        hit = [x for x in l["bands"] if x.get("bp") and abs(x["bp"] - exp) <= tol * exp]
        if not hit:
            near = min((x for x in l["bands"] if x.get("bp")), key=lambda x: abs(x["bp"] - exp), default=None)
            out.append({"lane": l["lane"], "present": False, "bands": len(l["bands"]),
                        "nearest_bp": near["bp"] if near else None})
            continue
        h = max(hit, key=lambda x: x["volume"])
        out.append({"lane": l["lane"], "present": True, "bp": h["bp"], "y": h["y"],
                    "error_frac": round((h["bp"] - exp) / exp, 4), "residual_frac": h["residual_frac"],
                    "relative_intensity": round(h["volume"] / tot, 3) if tot else None,
                    "volume": h["volume"], "snr": h["snr"], "saturated": h["saturated"], "bands": len(l["bands"])})
    return out


def run(im, P, upto):
    """Every stage up to and including `upto`; a dict of their results (arrays included)."""
    r = {"find": find(im, P)}
    if upto == "find":
        return r
    r["lanes"] = lanes(r["find"], P)
    r["profiles"] = profiles(r["find"], r["lanes"], P)
    if upto in ("lanes", "background"):
        return r
    r["bands"] = bands(r["find"], r["profiles"], P)
    if upto == "bands":
        return r
    r["ladder"] = ladder(r["bands"], P)
    if upto == "ladder":
        return r
    r["size"] = size(r["bands"], r["ladder"], P)
    if upto == "size":
        return r
    if upto == "call" or P["EXPECTED_BP"] > 0:
        r["call"] = call(r["size"], r["ladder"], P)
    return r


# ---- overlay ---------------------------------------------------------------------------------

def draw(r, P):
    """A copy of the deskewed slab: lane strips and numbers, ladder bands with bp and residual, every
    other band with its size, the called product thicker, clipped pixels red, a header line."""
    f = r["find"]
    g = np.clip(f["signal"] / max(1.0, float(np.percentile(f["signal"], 99.5))) * 255, 0, 255).astype(np.uint8)
    im = Image.fromarray(g).convert("RGB")
    a = np.asarray(im).copy()
    a[f["raw"] >= P["SAT_LEVEL"]] = (255, 0, 0)
    pad = 24
    base = Image.new("RGB", (a.shape[1], a.shape[0] + pad), (0, 0, 0))
    base.paste(Image.fromarray(a), (0, pad))
    d = ImageDraw.Draw(base)
    font = ImageFont.load_default()
    LD = r.get("ladder", {})
    sized = {l["lane"]: l for l in r.get("size", [])}
    calls = {c["lane"]: c for c in r.get("call", [])}
    hw = r["lanes"]["half_width"]
    H = a.shape[0]
    d.line([(0, pad + P["WELL_SKIP_FRAC"] * H), (a.shape[1], pad + P["WELL_SKIP_FRAC"] * H)], fill=(90, 90, 90))
    for ln, bl in zip(r["lanes"]["lanes"], r.get("bands", [{"bands": []}] * len(r["lanes"]["lanes"]))):
        x = ln["x"]
        isl = ln["lane"] == LD.get("ladder_lane")
        d.rectangle([x - hw, pad, x + hw, pad + H - 1], outline=(0, 200, 255) if isl else (120, 120, 255))
        d.text((x - 4, 2), str(ln["lane"]), fill=(255, 255, 255), font=font)
        c = calls.get(ln["lane"], {})
        for b in (sized.get(ln["lane"], bl) if not isl else bl)["bands"]:
            y = pad + b["y"]
            if isl:
                a_ = next((q for q in LD.get("assigned", []) if q["y"] == b["y"]), None)
                d.line([(x - hw, y), (x + hw, y)], fill=(0, 220, 255), width=1)
                if a_:
                    d.text((x + hw + 2, y - 5), "%d %+.0f%%" % (a_["bp"], 100 * a_["residual_frac"]), fill=(0, 220, 255), font=font)
                continue
            prod = c.get("present") and c.get("y") == b["y"]
            d.line([(x - hw, y), (x + hw, y)], fill=(0, 255, 0) if prod else (255, 220, 0), width=3 if prod else 1)
            if b.get("bp"):
                d.text((x + hw + 2, y - 5), str(b["bp"]), fill=(0, 255, 0) if prod else (255, 220, 0), font=font)
        if c and not c.get("present"):
            d.text((x - 6, pad + H - 14), "--", fill=(255, 80, 80), font=font)
    hdr = "deskew %.2f deg | ladder %s lane %s fit %s rms %s | expected %s bp" % (
        f["deskew_deg"], P["LADDER"], LD.get("ladder_lane"), P["FIT"],
        "%.1f%%" % (100 * LD["rms_residual_frac"]) if "rms_residual_frac" in LD else "-", P["EXPECTED_BP"] or "-")
    d.text((max(30, a.shape[1] // 2 - 3 * len(hdr)), 12), hdr, fill=(200, 200, 200), font=font)
    return base


def public(r):
    """A stage result without arrays or functions, for JSON."""
    f = r["find"]
    o = {"find": {k: f[k] for k in ("work_size", "deskew_deg", "crop_box", "inverted")}}
    if "lanes" in r:
        o["lanes"] = r["lanes"]
    for k in ("bands", "size", "call"):
        if k in r:
            o[k] = r[k]
    if "ladder" in r:
        o["ladder"] = {k: v for k, v in r["ladder"].items() if not k.startswith("_")}
    return o
