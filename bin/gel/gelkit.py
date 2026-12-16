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
    marker      which lane is the DNA marker, with a confidence, or none: a ladder is many bands spread
                evenly down one lane; a sample lane is one or two bands and a primer dimer at the bottom
    ladder      the marker lane (gel.marker's, named, or the best-fitting) and its bands assigned to a named ladder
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
    "ROTATE": "0",                # quarter turns counter-clockwise applied on load, so the wells are at the top: 0, 90, 180, 270, or 'auto'
    "ROTATE_TURNED": "270",       # auto: the turn applied when the gel is found turned (270 = wells were on the left)
    "ROTATE_PERIOD_MIN": 0.15,    # auto: the row profile's periodicity (autocorrelation peak) must reach this ...
    "ROTATE_MARGIN": 0.10,        # ... and beat the column profile's by this, for the gel to count as turned
    "SIGNAL": "gray",             # channel bands are read on: 'gray' mean of RGB, 'green' (SYBR on blue light), 'max'
    "INVERT": "auto",             # bands dark on light? 'auto' (slab median above 128), 'yes', 'no'
    "GEL_CROP": "auto",           # 'auto' (slab = the largest region unlike the border), 'slab' (auto, then white label/key/frame
                                  # rows and columns cut away), 'none', or 'x0,y0,x1,y1' fractions
    "CROP_WHITE": 235,            # slab: a raw grey level this bright is paper or a frame, not gel
    "CROP_WHITE_FRAC": 0.25,      # slab: a column or row with more white pixels than this is not gel
    "CROP_DIFF": 25.0,            # grey levels a pixel must differ from the border median to count as slab
    "CROP_MIN_FRAC": 0.10,        # a slab smaller than this fraction of the photo is not trusted: whole photo used
    "CROP_INSET_FRAC": 0.04,      # trim inward from the slab's box, as a fraction of its size (edges, rotation wedges)
    "DESKEW_DEG": "auto",         # 'auto' (search), or a fixed angle in degrees (0 = none)
    "DESKEW_MAX_DEG": 5.0,        # auto searches +/- this ...
    "DESKEW_STEP_DEG": 0.25,      # ... in steps of this, around the best coarse angle
    "DESKEW_COARSE_DEG": 1.0,     # first pass step when DESKEW_MAX_DEG is wider than 5
    "QUALITY_MIN_SHARP": 0.08,    # focus: steepest band edge over band height (median of 8 strips) below this = 'blurry'
    "QUALITY_MIN_CONTRAST": 0.5,  # contrast: slab p99 minus median, over robust noise, below this = 'bad'
    "QUALITY_GATE": "yes",        # 'yes': a photo not 'good' is not sized (call gives presence, no bp); 'no': size anyway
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
    "MARKER": "auto",             # marker lane: 'auto' (detect), 'none' (this gel has no marker), or a lane number from 1
    "MARKER_PROM_Z": 4.0,         # a marker band's prominence, in robust noise units of its lane ...
    "MARKER_PROM_FRAC": 0.15,     # ... and at least this fraction of the lane's strongest band (drops a smear's ripples)
    "MARKER_DIMER_FRAC": 0.2,     # the lowest band, if in this bottom fraction of the lane, is not counted (primer dimer)
    "MARKER_MIN_BANDS": 4,        # a lane with fewer counted bands is not a marker
    "MARKER_MIN_SCORE": 2.0,      # best lane's score (bands x span / (1 + gap CV)) below this: 'none'
    "MARKER_MIN_MARGIN": 0.0,     # confidence (1 - second score / best) below this: 'none'
    "LADDER": "neb-1kb",          # ladder definition, by name, in presets/ladders.json
    "LADDER_LANE": "marker",      # 'marker' (gel.marker's lane), 'auto' (the lane that fits the ladder best) or a lane number
    "LADDER_MIN_BANDS": 5,        # fewest assigned bands a ladder fit is accepted on
    "LADDER_MISS_PENALTY": 0.01,  # score added per ladder size left unassigned (log10 units)
    "FIT": "quadratic",           # log10(bp) against migration: 'linear', 'quadratic', 'piecewise'
    "EXTRAPOLATE": 0,             # size bands outside the ladder's span (1) or report them unsized (0)
    "EXPECTED_BP": 0,             # call: the product's expected size (0 = refuse to call)
    "CALL_TOL_FRAC": 0.15,        # call: a band within this fraction of EXPECTED_BP is the product
    "DIMER_FRAC": 0.15,           # call: a band in this bottom fraction of the slab is primer dimer ...
    "DIMER_MIN_SNR": 8.0,         # ... when its SNR is at least this
    "FAINT_SNR": 15.0,            # call: a product below this SNR is 'faint' ...
    "FAINT_X_MEDIAN": 0.35,       # ... or with volume at most this times the median product of the gel's present lanes
    "OVERLOAD_X_MEDIAN": 3.0,     # call: a product saturated, or this many times the median product volume, is 'overloaded'
    "SMEAR_WIDTH_FRAC": 0.03,     # call: a product wider at half height than this fraction of slab height is smeary ...
    "SMEAR_LEVEL_FRAC": 0.15,     # ... or the lane's mean raw signal from product (or wells) to dimer zone over the slab
    "SMEAR_BG_PCT": 10.0,         #     background (this percentile) is at least SMEAR_LEVEL_FRAC of the lane's strongest band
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
CHOICES = {"ROTATE": ("0", "90", "180", "270", "auto"), "ROTATE_TURNED": ("90", "180", "270"), "QUALITY_GATE": ("yes", "no"), "SIGNAL": ("gray", "green", "max"), "INVERT": ("auto", "yes", "no"),
           "BACKGROUND": ("opening", "linear", "none"), "FIT": ("linear", "quadratic", "piecewise")}
_F = ["WORK", "ROTATE", "ROTATE_TURNED", "ROTATE_PERIOD_MIN", "ROTATE_MARGIN", "SIGNAL", "INVERT", "GEL_CROP", "CROP_DIFF",
      "CROP_MIN_FRAC", "CROP_INSET_FRAC", "CROP_WHITE", "CROP_WHITE_FRAC", "DESKEW_DEG", "DESKEW_MAX_DEG", "DESKEW_STEP_DEG",
      "DESKEW_COARSE_DEG", "QUALITY_MIN_SHARP", "QUALITY_MIN_CONTRAST", "QUALITY_GATE"]
_L = _F + ["WELL_SKIP_FRAC", "LANE_X", "LANES", "LANE_PITCH_MIN_FRAC", "LANE_PITCH_MAX_FRAC", "LANE_PROM_Z",
           "LANE_PROM_FRAC", "LANE_MIN_SEP_X_PITCH", "LANE_FILL_GAPS", "LANE_WIDTH_X_PITCH"]
_G = _L + ["BACKGROUND", "BG_WINDOW_FRAC", "BG_LINEAR_PCT"]
_B = _G + ["BAND_SMOOTH_FRAC", "BAND_PROM_Z", "BAND_MIN_WIDTH_FRAC", "BAND_MIN_SEP_FRAC", "SAT_LEVEL", "SAT_WARN_FRAC"]
_M = _B + ["MARKER", "MARKER_PROM_Z", "MARKER_PROM_FRAC", "MARKER_DIMER_FRAC", "MARKER_MIN_BANDS", "MARKER_MIN_SCORE",
           "MARKER_MIN_MARGIN"]
_D = _M + ["LADDER", "LADDER_LANE", "LADDER_MIN_BANDS", "LADDER_MISS_PENALTY", "FIT"]
_C = _D + ["EXTRAPOLATE", "EXPECTED_BP", "CALL_TOL_FRAC", "DIMER_FRAC", "DIMER_MIN_SNR", "FAINT_SNR", "FAINT_X_MEDIAN",
            "OVERLOAD_X_MEDIAN", "SMEAR_WIDTH_FRAC", "SMEAR_LEVEL_FRAC", "SMEAR_BG_PCT"]
STAGE_DIALS = {"find": _F, "lanes": _L, "background": _G, "bands": _B, "marker": _M, "ladder": _D, "size": _D + ["EXTRAPOLATE"],
               "call": _C, "overlay": _C}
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
STAGES = ["find", "lanes", "background", "bands", "marker", "ladder", "size", "call"]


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
    if P["ROTATE"] not in ("0", "auto"):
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


def slab_box(g, P, white=None):
    """(x0, y0, x1, y1) of the gel slab in grey image g, or the whole image."""
    H, W = g.shape
    if P["GEL_CROP"] == "none":
        return (0, 0, W, H)
    if P["GEL_CROP"] not in ("auto", "slab"):
        try:
            f = [float(t) for t in P["GEL_CROP"].split(",")]
            assert len(f) == 4
        except (ValueError, AssertionError):
            raise Refused("GEL_CROP wants 'auto', 'slab', 'none' or x0,y0,x1,y1 fractions, got %r" % P["GEL_CROP"])
        return (int(f[0] * W), int(f[1] * H), int(f[2] * W), int(f[3] * H))
    m = np.abs(g - np.median(_border(g))) > P["CROP_DIFF"]
    rows, cols = np.where(m.mean(axis=1) > 0.5)[0], np.where(m.mean(axis=0) > 0.5)[0]
    if len(rows) == 0 or len(cols) == 0:
        return (0, 0, W, H)
    box = (int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1)
    if (box[2] - box[0]) * (box[3] - box[1]) < P["CROP_MIN_FRAC"] * W * H:
        box = (0, 0, W, H)
    if P["GEL_CROP"] == "slab" and white is not None:
        box = _unwhite(white, box, P)
    return box


def _longest(ok):
    """(start, end) of the longest run of True in ok, or None."""
    best, run0 = None, None
    for i, v in enumerate(list(ok) + [False]):
        if v and run0 is None:
            run0 = i
        elif not v and run0 is not None:
            if best is None or i - run0 > best[1] - best[0]:
                best = (run0, i)
            run0 = None
    return best


def _unwhite(white, box, P):
    """Narrow box to the longest run of columns, then rows, that are not mostly white (label, key, frame)."""
    x0, y0, x1, y1 = box
    w = white[y0:y1, x0:x1]
    c = _longest(w.mean(axis=0) <= P["CROP_WHITE_FRAC"])
    if c is None or c[1] - c[0] < 0.2 * (x1 - x0):
        return box
    w = w[:, c[0]:c[1]]
    r = _longest(w.mean(axis=1) <= P["CROP_WHITE_FRAC"])
    if r is None or r[1] - r[0] < 0.2 * (y1 - y0):
        r = (0, y1 - y0)
    return (x0 + c[0], y0 + r[0], x0 + c[1], y0 + r[1])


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
    m = P["DESKEW_MAX_DEG"]

    def search(lo, hi, step, best):
        for a in np.arange(lo, hi + 1e-9, step):
            r = np.asarray(im.rotate(float(a), resample=Image.BILINEAR).crop(c))
            s = _sharp(r)
            if s > best[0] + 1e-9 or (abs(s - best[0]) <= 1e-9 and abs(a) < abs(best[1])):
                best = (s, float(a))
        return best
    if m > 5.0 and P["DESKEW_COARSE_DEG"] > P["DESKEW_STEP_DEG"]:
        k = P["DESKEW_COARSE_DEG"]
        b = search(-m, m, k, (-1.0, 0.0))
        best = search(max(-m, b[1] - k), min(m, b[1] + k), P["DESKEW_STEP_DEG"], b)
    else:
        best = search(-m, m, P["DESKEW_STEP_DEG"], (-1.0, 0.0))
    return round(best[1], 3)


def _periodicity(p):
    """Height of the first autocorrelation peak after the first zero, lags 2.5-25% of the length."""
    p = p - gauss1(p, len(p) / 15.0)
    p = p - p.mean()
    n = len(p)
    ac = np.correlate(p, p, "full")[n - 1:]
    if ac[0] <= 0:
        return 0.0
    ac = ac / ac[0]
    lo, hi = max(1, int(n * 0.025)), int(n * 0.25)
    neg = np.where(ac[lo:] < 0)[0]
    z = lo + int(neg[0]) if len(neg) else hi
    return float(ac[z:hi].max()) if hi > z else 0.0


def orient(g, P):
    """ROTATE=auto: (turn, column periodicity, row periodicity). Lanes are evenly spaced; band rows are not."""
    a = g if np.median(g) < 128 else 255.0 - g
    col = _periodicity(a.mean(axis=0))
    row = _periodicity(a.mean(axis=1))
    turned = row >= P["ROTATE_PERIOD_MIN"] and row - col >= P["ROTATE_MARGIN"]
    return (P["ROTATE_TURNED"] if turned else "0"), round(col, 3), round(row, 3)


def quality(sig, P):
    """Focus and contrast of the band signal; call 'good', 'blurry' or 'bad'."""
    H, W = sig.shape
    sh = []
    for i in range(8):
        c = gauss1(sig[:, int(W * i / 8):int(W * (i + 1) / 8)].mean(axis=1), 1.0)
        h = float(np.percentile(c, 99) - np.median(c))
        if h > 1.0:
            sh.append(float(np.abs(np.diff(c)).max()) / h)
    sharp = float(np.median(sh)) if sh else 0.0
    med = float(np.median(sig))
    mad = 1.4826 * float(np.median(np.abs(sig - med)))
    con = (float(np.percentile(sig, 99)) - med) / max(mad, 1.0)
    call_ = "bad" if con < P["QUALITY_MIN_CONTRAST"] else ("blurry" if sharp < P["QUALITY_MIN_SHARP"] else "good")
    return {"call": call_, "sharpness": round(sharp, 4), "contrast": round(con, 2),
            "min_sharp": P["QUALITY_MIN_SHARP"], "min_contrast": P["QUALITY_MIN_CONTRAST"]}


def find(im, P):
    """The slab: crop box (in the deskewed working image), angle, the slab's RGB, raw grey and band signal."""
    rgb = np.asarray(im, dtype=np.float32)
    g0 = channel(rgb, P)
    rot, per = P["ROTATE"], None
    if rot == "auto":
        b = inset(slab_box(g0, P, rgb.mean(axis=2) >= P["CROP_WHITE"]), P["CROP_INSET_FRAC"])
        rot, pc, pr = orient(g0[b[1]:b[3], b[0]:b[2]], P)
        per = {"columns": pc, "rows": pr}
        if rot != "0":
            im = im.rotate(int(rot), expand=True)
            rgb = np.asarray(im, dtype=np.float32)
            g0 = channel(rgb, P)
    first = inset(slab_box(g0, P, rgb.mean(axis=2) >= P["CROP_WHITE"]), P["CROP_INSET_FRAC"])
    ang = deskew_angle(g0[first[1]:first[3], first[0]:first[2]], P)
    fill = tuple(int(v) for v in np.median(np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]), axis=0))
    rim = im.rotate(ang, resample=Image.BICUBIC, fillcolor=fill) if ang else im
    rgb = np.asarray(rim, dtype=np.float32)
    box = inset(slab_box(channel(rgb, P), P, rgb.mean(axis=2) >= P["CROP_WHITE"]), P["CROP_INSET_FRAC"])
    x0, y0, x1, y1 = box
    srgb = rgb[y0:y1, x0:x1]
    raw = channel(srgb, P)
    inv = P["INVERT"] == "yes" or (P["INVERT"] == "auto" and float(np.median(raw)) > 128)
    sig = (255.0 - raw) if inv else raw
    return {"work_size": list(im.size), "rotate": rot, "periodicity": per, "deskew_deg": ang,
            "crop_box": [int(v) for v in box], "inverted": inv, "quality": quality(sig, P),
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


def marker(f, prof, L, P):
    """Which lane is the marker, its side, a confidence (1 - second score / best), or none.

    Per lane: bands of the corrected profile at MARKER_PROM_Z noise and MARKER_PROM_FRAC of the lane's
    strongest; the lowest dropped when it sits in the bottom MARKER_DIMER_FRAC (a primer dimer). Score
    = bands x span (fraction of the lane below the wells) / (1 + CV of the gaps): many, spread, even."""
    H = f["signal"].shape[0]
    y0 = int(P["WELL_SKIP_FRAC"] * H)
    W = f["signal"].shape[1]
    per = []
    for pr in prof:
        c = pr["corrected"]
        nz = noise(c[y0:])
        pk = [p for p in peaks(gauss1(c, P["BAND_SMOOTH_FRAC"] * H), P["MARKER_PROM_Z"] * nz,
                               P["BAND_MIN_WIDTH_FRAC"] * H, P["BAND_MIN_SEP_FRAC"] * H) if p["i"] >= y0]
        top = max([p["prom"] for p in pk] or [0])
        ys = [p["y"] for p in pk if p["prom"] >= P["MARKER_PROM_FRAC"] * top]
        dimer = bool(ys) and (ys[-1] - y0) / max(1, H - y0) > 1 - P["MARKER_DIMER_FRAC"]
        if dimer:
            ys = ys[:-1]
        n, sc, span, cv = len(ys), 0.0, 0.0, None
        if n >= 2:
            span = (ys[-1] - ys[0]) / max(1, H - y0)
            g = np.diff(ys)
            cv = float(np.std(g) / np.mean(g))
            sc = n * span / (1 + cv) if n >= P["MARKER_MIN_BANDS"] else 0.0
        per.append({"lane": pr["lane"], "bands": n, "dimer_dropped": dimer, "span": round(span, 3),
                    "gap_cv": None if cv is None else round(cv, 3), "score": round(sc, 3)})
    xs = {ln["lane"]: ln["x"] for ln in L["lanes"]}
    side = lambda n: "left" if xs[n] < W / 2 else "right"  # noqa: E731
    out = {"lanes": per, "dial": P["MARKER"]}
    if P["MARKER"] == "none":
        return dict(out, marker_lane=None, side="none", confidence=None, why="MARKER=none")
    if P["MARKER"] != "auto":
        try:
            n = int(P["MARKER"])
        except ValueError:
            raise Refused("MARKER wants 'auto', 'none' or a lane number, got %r" % P["MARKER"])
        if n not in xs:
            raise Refused("MARKER %d: no such lane (lanes 1-%d)" % (n, len(xs)))
        return dict(out, marker_lane=n, side=side(n), confidence=None, why="MARKER=%d" % n)
    ranked = sorted(per, key=lambda d: -d["score"])
    if not ranked or ranked[0]["score"] <= 0:
        return dict(out, marker_lane=None, side="none", confidence=0.0,
                    why="no lane has %d evenly spread bands" % P["MARKER_MIN_BANDS"])
    best = ranked[0]
    second = ranked[1]["score"] if len(ranked) > 1 else 0.0
    conf = round(1 - second / best["score"], 3)
    if best["score"] < P["MARKER_MIN_SCORE"] or conf < P["MARKER_MIN_MARGIN"]:
        return dict(out, marker_lane=None, side="none", confidence=conf,
                    why="best lane %d scores %.2f (MARKER_MIN_SCORE %.2f), confidence %.2f (MARKER_MIN_MARGIN %.2f)"
                    % (best["lane"], best["score"], P["MARKER_MIN_SCORE"], conf, P["MARKER_MIN_MARGIN"]))
    return dict(out, marker_lane=best["lane"], side=side(best["lane"]), confidence=conf,
                why="lane %d: %d bands over %.0f%% of the lane, gap CV %.2f" % (
                    best["lane"], best["bands"], 100 * best["span"], best["gap_cv"]))


def ladder(B, P, M=None):
    """The marker lane and its bands assigned to the named ladder; the fit of log10(bp) on migration."""
    sizes = sorted(ladder_def(P)["bp"], reverse=True)
    if P["LADDER_LANE"] == "marker":
        if M is None or M.get("marker_lane") is None:
            return {"ladder": P["LADDER"], "ladder_lane": None, "marker": M,
                    "error": "gel.marker found no marker lane" + (": " + M["why"] if M else "")}
        cand = [b for b in B if b["lane"] == M["marker_lane"]]
    elif P["LADDER_LANE"] == "auto":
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
        return {"ladder": P["LADDER"], "ladder_lane": None, "marker": M,
                "error": "no lane has %d bands that fit ladder %s" % (P["LADDER_MIN_BANDS"], P["LADDER"])}
    score, lane, yy, bp, r = best
    fn, _ = _fit(yy, np.log10(bp), P["FIT"])
    resid = [float(10 ** (np.log10(b) + e) / b - 1) for b, e in zip(bp, r)]
    return {"ladder": P["LADDER"], "ladder_lane": lane, "marker": M, "fit": P["FIT"], "score": round(score, 4),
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


def call(S, LD, P, f=None, prof=None):
    """Per lane: the product (present, bp, product_class), primer_dimer, smeary, overloaded, extra_bands.
    `f` and `prof` (find and profiles) let smear be read on the raw lane profile; without them it is width only."""
    if P["EXPECTED_BP"] <= 0:
        raise Refused("gel.call: set EXPECTED_BP (the product's expected size in bp)")
    exp, tol = P["EXPECTED_BP"], P["CALL_TOL_FRAC"]
    H = f["signal"].shape[0] if f is not None else None
    y0 = int(P["WELL_SKIP_FRAC"] * H) if H else 0
    ydim = (1 - P["DIMER_FRAC"]) * H if H else None
    bg = float(np.percentile(f["signal"][y0:], P["SMEAR_BG_PCT"])) if f is not None else None
    raw = {p["lane"]: p["profile"] for p in prof or []}
    out = []
    for l in S:
        tot = sum(x["volume"] for x in l["bands"]) or 0.0
        dim = [x for x in l["bands"] if ydim is not None and x["y"] >= ydim and x["snr"] >= P["DIMER_MIN_SNR"]]
        hit = [x for x in l["bands"] if x.get("bp") and abs(x["bp"] - exp) <= tol * exp and x not in dim]
        h = max(hit, key=lambda x: x["volume"]) if hit else None
        smear = bool(h and H and h["width"] > P["SMEAR_WIDTH_FRAC"] * H)
        if l["lane"] in raw and l["bands"]:
            a = int(h["y"] + h["width"]) if h else y0
            seg = raw[l["lane"]][a:int(ydim)]
            top = max(x["prominence"] for x in l["bands"])
            smear = smear or bool(seg.size and float(seg.mean()) - bg >= P["SMEAR_LEVEL_FRAC"] * top)
        c = {"lane": l["lane"], "present": bool(h), "primer_dimer": "yes" if dim else "no", "smeary": smear,
             "extra_bands": [{"bp": x.get("bp"), "y": x["y"], "snr": x["snr"],
                              "relative_volume": round(x["volume"] / h["volume"], 2) if h and h["volume"] else None}
                             for x in l["bands"] if x is not h and x not in dim],
             "bands": len(l["bands"])}
        if not h:
            near = min((x for x in l["bands"] if x.get("bp")), key=lambda x: abs(x["bp"] - exp), default=None)
            c.update(nearest_bp=near["bp"] if near else None, product_class=None, overloaded=False)
            out.append(c)
            continue
        c.update(bp=h["bp"], y=h["y"], error_frac=round((h["bp"] - exp) / exp, 4), residual_frac=h["residual_frac"],
                 relative_intensity=round(h["volume"] / tot, 3) if tot else None, volume=h["volume"], snr=h["snr"],
                 width=h["width"], saturated=h["saturated"])
        out.append(c)
    vols = [c["volume"] for c in out if c["present"]]
    med = float(np.median(vols)) if vols else 0.0
    for c in out:
        if not c["present"]:
            continue
        many = len(vols) >= 2 and med > 0
        over = c["saturated"] or (many and c["volume"] >= P["OVERLOAD_X_MEDIAN"] * med)
        faint = c["snr"] < P["FAINT_SNR"] or (many and c["volume"] <= P["FAINT_X_MEDIAN"] * med)
        c["overloaded"] = bool(over)
        c["product_class"] = "overloaded" if over else "faint" if faint else "tight"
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
    r["marker"] = marker(r["find"], r["profiles"], r["lanes"], P)
    if upto == "marker":
        return r
    r["ladder"] = ladder(r["bands"], P, r["marker"])
    if upto == "ladder":
        return r
    r["size"] = size(r["bands"], r["ladder"], P)
    if upto == "size":
        return r
    if upto == "call" or P["EXPECTED_BP"] > 0:
        r["call"] = call(r["size"], r["ladder"], P, r["find"], r["profiles"])
        q = r["find"]["quality"]["call"]
        if q != "good" and P["QUALITY_GATE"] == "yes":
            for c in r["call"]:
                for k in ("bp", "error_frac", "residual_frac", "nearest_bp"):
                    if k in c:
                        c[k] = None
                for x in c["extra_bands"]:
                    x["bp"] = None
                c["not_sized"] = "image %s" % q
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
    MK = r.get("marker") or {}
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
        if ln["lane"] == MK.get("marker_lane"):
            d.text((x + 6, 2), "M", fill=(0, 220, 255), font=font)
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
        tags = [t for t, on in (((c.get("product_class") or "")[:1].upper(), c.get("present")), ("S", c.get("smeary")),
                                ("PD", c.get("primer_dimer") == "yes"), ("+%d" % len(c.get("extra_bands") or []), c.get("extra_bands")))
                if on]
        if tags:   # T tight, F faint, O overloaded; S smeary; PD primer dimer; +n extra bands
            d.text((x - hw, pad + H - 28), " ".join(tags), fill=(255, 160, 255), font=font)
    q = f["quality"]
    hdr = "turn %s deskew %.2f deg | image %s (sharp %.3f, contrast %.1f)%s | marker %s%s | ladder %s lane %s fit %s rms %s | expected %s bp" % (
        f["rotate"], f["deskew_deg"], q["call"], q["sharpness"], q["contrast"],
        " NOT SIZED" if q["call"] != "good" and P["QUALITY_GATE"] == "yes" and r.get("call") else "", MK.get("marker_lane") or "none",
        " conf %.2f" % MK["confidence"] if MK.get("confidence") is not None else "", P["LADDER"], LD.get("ladder_lane"), P["FIT"],
        "%.1f%%" % (100 * LD["rms_residual_frac"]) if "rms_residual_frac" in LD else "-", P["EXPECTED_BP"] or "-")
    d.text((max(30, a.shape[1] // 2 - 3 * len(hdr)), 12), hdr, fill=(200, 200, 200), font=font)
    return base


def public(r):
    """A stage result without arrays or functions, for JSON."""
    f = r["find"]
    o = {"find": {k: f[k] for k in ("work_size", "rotate", "periodicity", "deskew_deg", "crop_box", "inverted", "quality")},
         "image_quality": f["quality"]["call"]}
    if "lanes" in r:
        o["lanes"] = r["lanes"]
    for k in ("bands", "marker", "size", "call"):
        if k in r:
            o[k] = r[k]
    if "call" in r:   # the gel has primer dimer when any sample lane does
        ml = (r.get("marker") or {}).get("marker_lane")
        o["primer_dimer"] = "yes" if any(c["primer_dimer"] == "yes" for c in r["call"] if c["lane"] != ml) else "no"
    if "ladder" in r:
        o["ladder"] = {k: v for k, v in r["ladder"].items() if not k.startswith("_")}
    return o
