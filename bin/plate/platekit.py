"""Plate-image toolkit: the dials, the provenance, and one function per stage.

Every tool in bin/plate/ is a thin command over a stage here, so the tools and the whole-plate
pipeline (colonies.py) compute with the same code. The stages, in the order the pipeline runs them:

    lighting    which photo is blue light (fluorescence) and which white
    find        the dish: centre and radius (bounding box, or a least-squares circle fit on the rim),
                and the mask; crop cuts a copy to it
    rotate      turn a copy of an image by whole degrees (reorientation)
    flatten     local background: box mean (default), gaussian, or median of a downsampled copy;
                returns the contrast in robust noise units (z)
    edges       Sobel or Canny edge map, and colony-edge sharpness
    detect      spots above z, with optional splitting of touching colonies (distance transform,
                peak spacing, watershed: the scikit-image recipe, docs/PLATE-IMAGE-ANALYSIS.md)
    register    rotation and shift taking the white-light colonies onto the blue-light spots
    classify    phenotype per colony from the blue-light z at its registered position; with VOTE on,
                a colony is counted from agreement between the two photos' detections (vote)
    quality     the quality line: no colonies, blur, satellites, contamination, coverage, registration
    overlay     colour-coded circles drawn on a COPY of a photo

Every number a stage decides with is a named dial in PARAMS. Defaults reproduce the algorithm as it
was when it moved here from Cortex (bin/plate_colonies.py at af31b326): the new choices (PLATE_FIT,
FLATTEN, SPLIT_MIN_DIST_RADII) default to the old behaviour. Each tool writes settings.json: the
dials as resolved, the preset, the toolkit's git commit, each input's sha256, and the settings of
the inputs it was given (the chain), so a number can always be asked how it was made.
"""
import hashlib
import json
import math
import os
import subprocess
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = os.path.dirname(os.path.realpath(__file__))

PARAMS = {
    "WORK": 1200,                 # long side, in pixels, that analysis runs at
    "HI": 8.0,                    # fluorescence z at or above which a colony is green
    "LO": 3.0,                    # fluorescence z below which a colony is white; between is intermediate
    "SHARP": 0.12,                # colony edge sharpness (1 / edge width in px) below which a photo is blurry
    "ROUND": 0.5,                 # roundness below which a blob is not counted as a colony
    "RIM": 0.92,                  # fraction of plate radius analysed; the rim is glare and condensation
    "BLOB_Z_BLUE": 5.0,           # blob threshold, robust noise units above local agar, blue-light photo
    "BLOB_Z_WHITE": 6.0,          # the same, white-light photo
    "BG_WINDOW_FRAC": 0.06,       # local-background half-window, as a fraction of plate radius
    "BG_WINDOW_MIN": 6,           # ... and its floor, in px
    "MIN_AREA_FRAC": 0.008,       # smallest colony radius, as a fraction of plate radius
    "MIN_AREA_MIN": 4,            # ... and the smallest area, in px
    "OVERSIZE_X_MEDIAN": 6.0,     # a blob larger than this many median areas is unresolved, not counted
    "FLUOR_WINDOW_X_RADIUS": 1.5,  # blue-photo window searched for a colony's spot, in colony radii
    "FLUOR_WINDOW_MIN": 3,        # ... and its floor, in px
    "SATELLITE_RADIUS_FRAC": 0.5,  # a satellite is smaller than this fraction of the median radius
    "SATELLITE_NEAR_RADII": 4.0,  # ... and lies within this many radii of a median-or-larger colony
    "COVERAGE_MAX": 0.25,         # colony area / analysed area above which colonies are not distinguishable
    "REG_ROT_DEG": 30,            # registration searches rotations of +/- this many degrees, 1-degree steps
    "REG_SHIFT_RADII": 0.12,      # ... shifts of +/- this, in plate radii
    "REG_STEP_RADII": 0.02,       # ... in steps of this
    "REG_MATCH_RADII": 0.06,      # ... and pairs points closer than this, in plate radii
    "REG_MIN_MATCH_FRAC": 0.5,    # fewer matches than this fraction of colonies: photos did not register
    "LIGHT_EDGE_DARK": 0.5,       # blue light when the surround is darker than this x the centre ...
    "LIGHT_GREEN_OVER_BLUE": 1.6,  # ... and the centre's green exceeds its blue by this factor
    "LIGHT_SURROUND_BLUE_OVER_GREEN": 1.3,  # ... or, instead of dark, the surround is purple: its blue over
                                  # its green by this (a lit room seen through the orange filter; S5 photos 02, 09)
    "LIGHT_GREEN_ALONE_OVER_BLUE": 3.0,  # blue light whatever the surround when the centre's green exceeds
                                  # its blue by this (white-light Tlib3 photos in the S5 set reach 1.6; S5 photo 14)
    # added in C6 (S1 survey, docs/PLATE-IMAGE-ANALYSIS.md "What to borrow"); defaults = old behaviour
    "PLATE_FIT": "bbox",          # dish from the largest component's bounding box, or 'circle': least-squares fit to its rim
    "FLATTEN": "box",             # background model: 'box' local mean, 'gaussian', or 'median' (of a 4x-downsampled copy)
    "SPLIT_MIN_DIST_RADII": 0.0,  # split touching colonies when > 0: watershed seeds at least this many
                                  # plate radii apart (0.02 ~ 1.7 mm on a 90 mm dish); 0 = no splitting
    "SPLIT_MIN_AREA_X_MEDIAN": 1.6,  # ... only blobs larger than this many median areas are tried
    "EDGE_METHOD": "sobel",       # edges tool: 'sobel' magnitude or 'canny'
    "EDGE_SIGMA": 2.0,            # ... canny's gaussian sigma, in px
    "CROP_MARGIN_FRAC": 0.03,     # crop tool: margin outside the dish, as a fraction of its radius
    # added for plate round 3 (p10): white colonies on a plate photographed under blue light only
    "PALE_RATIO": 0.0,            # blue-only photo: a spot whose centre red/green is at or above this is a
                                  # white colony (it reflects the light, pale cream; a green colony emits
                                  # green and adds no red). 0 = off: every spot is green or intermediate
    # added for plate round 4 (Chris msg 1a241bba3de979a7: "detecting colonies based on vote at
    # positions between two images"): both photos detect, and a colony is counted from their agreement
    "VOTE": 0,                    # 1 = count from a two-photo vote (vote); 0 = off: every white-light blob
                                  # counts, and a blue spot alone counts only at HI or above
    "VOTE_MATCH_RADII": 0.03,     # ... a white-light blob and a blue spot closer than this, in plate radii,
                                  # after registration, are one colony seen in both photos
    "VOTE_SOLO_Z_WHITE": 12.0,    # ... a white-light blob with no blue spot counts at white z >= this
    "VOTE_SOLO_Z_BLUE": 8.0,      # ... a blue spot with no white-light blob counts at blue z >= this; below
                                  # HI it counts as intermediate, or white when PALE_RATIO calls it pale
    # added 2026-12-12 for reading by eye (plate.read): the spot finder that boxes read in full calibrate,
    # in units of the median radius of the colonies read in the boxes
    "READ_DOG_SMALL_RADII": 0.4,  # the small blur of the difference of blurs, in colony radii
    "READ_DOG_LARGE_RADII": 1.6,  # ... and the large one
    "READ_PEAK_RADII": 0.9,       # a spot is the highest point within this many radii
    "READ_MATCH_RADII": 1.5,      # a spot and a read colony closer than this are one colony
    "READ_CLEAR_RADII": 1.4,      # no spot is counted within this many of its radii of a colony read outside the boxes
    "READ_RIM": 0.92,             # fraction of the dish radius the finder counts in; the rim glints
    "READ_SCALE_STEP": 1.6,       # the finder looks at colony sizes from the boxes' small end to their large
                                  # end, each this many times the last (plate 21: colonies of many sizes)
    "READ_Z_FLOOR": 2.0,          # spots weaker than this, in each size's noise units, are never candidates
    "READ_PATTERNS": 0,           # 1: a spot counts only when its size, green and brightness against the agar
                                  # fall in the range of one phenotype's read examples; 0: every spot counts.
                                  # Off by default: on five pP6 plates (2026-12-12) it helped only where the
                                  # examples spanned the plate's sizes (126), and hurt where boxes did not (21)
    "READ_PATTERN_MARGIN": 0.25,  # ... each range widened by this fraction of itself on both sides
    "READ_EXAMPLE_Z_FRAC": 0.8,   # no boxes: spots down to this fraction of the faintest example's strength count
    "READ_NOT_COLONY": 1,         # 1: the reading's exclude entries are also examples of what is not a colony, and a
                                  # spot nearer one of them (size, green, brightness) than to any colony is dropped
    "READ_NOT_COLONY_RATIO": 1.0, # ... dropped when its distance to the nearest colony example exceeds this many
                                  # times its distance to the nearest non-colony example
    "READ_INK": 1,                # 1: a spot with ink beside it is dropped. Ink is a pixel darker than READ_INK_FRAC of
                                  # the median within READ_INK_RADII radii of the spot (3rd percentile). On pP6-337
                                  # (2026-12-12) 116 of 286 finder spots lay along the student's 17 arrows and writing
    "READ_INK_FRAC": 0.45,
    "READ_INK_RADII": 3.0,
}
CHOICES = {"PLATE_FIT": ("bbox", "circle"), "FLATTEN": ("box", "gaussian", "median"),
           "EDGE_METHOD": ("sobel", "canny")}

# which dials each stage reads: a tool's settings.json records the full resolved set, and this says
# which of them could have moved its output
STAGE_DIALS = {
    "find": ["WORK", "PLATE_FIT", "CROP_MARGIN_FRAC", "RIM"],
    "rotate": ["WORK"],
    "flatten": ["WORK", "PLATE_FIT", "RIM", "FLATTEN", "BG_WINDOW_FRAC", "BG_WINDOW_MIN"],
    "edges": ["WORK", "PLATE_FIT", "RIM", "EDGE_METHOD", "EDGE_SIGMA", "FLATTEN", "BG_WINDOW_FRAC",
              "BG_WINDOW_MIN", "BLOB_Z_BLUE", "BLOB_Z_WHITE", "MIN_AREA_FRAC", "MIN_AREA_MIN"],
    "detect": ["WORK", "PLATE_FIT", "RIM", "FLATTEN", "BG_WINDOW_FRAC", "BG_WINDOW_MIN", "BLOB_Z_BLUE",
               "BLOB_Z_WHITE", "MIN_AREA_FRAC", "MIN_AREA_MIN", "SPLIT_MIN_DIST_RADII", "SPLIT_MIN_AREA_X_MEDIAN"],
    "register": ["ROUND", "OVERSIZE_X_MEDIAN", "REG_ROT_DEG", "REG_SHIFT_RADII", "REG_STEP_RADII", "REG_MATCH_RADII"],
    "classify": ["HI", "LO", "ROUND", "OVERSIZE_X_MEDIAN", "FLUOR_WINDOW_X_RADIUS", "FLUOR_WINDOW_MIN",
                 "REG_MATCH_RADII", "PALE_RATIO", "VOTE", "VOTE_MATCH_RADII", "VOTE_SOLO_Z_WHITE",
                 "VOTE_SOLO_Z_BLUE"],
    "quality": ["SHARP", "RIM", "SATELLITE_RADIUS_FRAC", "SATELLITE_NEAR_RADII", "COVERAGE_MAX",
                "REG_MIN_MATCH_FRAC"],
    "overlay": [],
    "read": ["WORK", "PLATE_FIT", "READ_DOG_SMALL_RADII", "READ_DOG_LARGE_RADII", "READ_PEAK_RADII",
             "READ_MATCH_RADII", "READ_CLEAR_RADII", "READ_RIM", "READ_SCALE_STEP", "READ_Z_FLOOR",
             "READ_PATTERNS", "READ_PATTERN_MARGIN", "READ_EXAMPLE_Z_FRAC",
             "READ_NOT_COLONY", "READ_NOT_COLONY_RATIO", "READ_INK", "READ_INK_FRAC", "READ_INK_RADII"],
}
COLOURS = {"green": (0, 230, 0), "white": (255, 0, 255), "intermediate": (255, 150, 0),
           "other": (255, 255, 255), "unresolved": (255, 0, 0), "unclassified": (170, 170, 170)}
# The overlay key, one line per kind of ring. The picture's legend (draw) and the HTML key (key_html)
# are both drawn from this list, and the text never names a colour: the ring shows it.
KEY = [
    {"phenotype": "green", "rgb": COLOURS["green"], "text": "green colony: glows under blue light"},
    {"phenotype": "green", "blue_only": True, "rgb": COLOURS["green"], "dashed": True,
     "text": "green colony seen only under blue light: no colony found there in the white-light photo; counted green"},
    {"phenotype": "intermediate", "rgb": COLOURS["intermediate"], "text": "intermediate: glows weakly"},
    {"phenotype": "white", "rgb": COLOURS["white"], "text": "white colony: does not glow"},
    {"phenotype": "unresolved", "rgb": COLOURS["unresolved"],
     "text": "not counted: irregular or oversized blob (glare, ink, condensation or contamination)"},
    {"phenotype": "unclassified", "rgb": COLOURS["unclassified"], "text": "colony not classified: no blue-light photo to read it against"},
    {"phenotype": "split", "rgb": COLOURS["green"], "thin": True, "text": "thinner ring: one piece of a blob split into touching colonies"},
]


def key_html():
    """The overlay key as an HTML bulleted list: one <li> per KEY line, led by a ring in its colour."""
    li = []
    for k in KEY:
        style = "%s %dpx rgb(%d,%d,%d)" % ("dashed" if k.get("dashed") else "solid", 1 if k.get("thin") else 3, *k["rgb"])
        li.append('<li><span style="display:inline-block;width:14px;height:14px;border-radius:50%%;border:%s;'
                  'vertical-align:middle;margin-right:6px"></span>%s</li>' % (style, k["text"]))
    return '<ul class="plate-key" style="list-style:none;padding-left:0">\n' + "\n".join(li) + "\n</ul>\n"


class Refused(SystemExit):
    pass


def resolve(params_file=None, sets=(), tool="plate"):
    """PARAMS overridden by a --params file, then by each --set; (params, preset). Unknown names are
    refused by name; values take the type of their default, and a named choice must be one of its
    choices. The file may be a settings.json, a preset {preset, params}, or a flat {name: value}."""
    P, preset = dict(PARAMS), None
    over = []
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
        try:
            f = float(v)
        except (TypeError, ValueError):
            raise Refused("%s: parameter '%s' wants a number, got %r" % (tool, k, v))
        if isinstance(PARAMS[k], int):
            if not f.is_integer():
                raise Refused("%s: parameter '%s' wants a whole number, got %r" % (tool, k, v))
            f = int(f)
        P[k] = f
    return P, preset


def _git(*args):
    try:
        return subprocess.run(["git", "-C", HERE, *args], capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def settings(tool, stage, P, preset, photos, params_file=None, inputs=None):
    """What settings.json holds: enough to say how a tool's output was made, and to redo it.
    `commit` is the last commit touching bin/plate/ (the whole toolkit: a stage's code is shared);
    `inputs` carries the settings.json of every file the tool was handed, which is the chain."""
    commit = _git("log", "-1", "--format=%H", "--", ".") or None
    dirty = _git("status", "--porcelain", "--", ".")
    return {"tool": "bin/plate/" + tool, "stage": stage, "commit": commit,
            "uncommitted_changes": None if dirty is None else dirty != "",
            "preset": preset, "params_file": os.path.abspath(params_file) if params_file else None,
            "params": P, "stage_dials": STAGE_DIALS.get(stage, list(P)),
            "photos": {os.path.basename(p): {"sha256": sha256(p), "path": os.path.abspath(p)} for p in photos},
            "inputs": inputs or {}}


def write_settings(out, s):
    with open(os.path.join(out, "settings.json"), "w") as f:
        json.dump(s, f, indent=1)


def input_settings(path):
    """The settings.json beside an input file a tool was handed, or None (named, not skipped)."""
    p = os.path.join(os.path.dirname(os.path.abspath(path)), "settings.json")
    if os.path.isfile(p):
        with open(p) as f:
            return json.load(f)
    return None


def guard_out(out, photos, tool):
    """Outputs are new files under --out, never beside the photos."""
    os.makedirs(out, exist_ok=True)
    real_out = os.path.realpath(out)
    for p in photos:
        if os.path.dirname(os.path.realpath(p)) == real_out:
            raise Refused("%s: --out must not be the folder holding the photos" % tool)


# ---- images ----------------------------------------------------------------------------------

def load(path, P):
    """Upright, downsized float RGB copy, plus the PIL copy for overlays. The file is not written."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    s = P["WORK"] / max(im.size)
    im = im.resize((round(im.size[0] * s), round(im.size[1] * s)), Image.LANCZOS)
    return np.asarray(im, dtype=np.float32), im


def signals(rgb, light):
    """(signal the dish is found on, signal colonies are found on) for a photo's lighting."""
    if light == "blue":
        return rgb[..., 1], rgb[..., 1] - rgb[..., 0]  # agar glows green even in shadow; GFP is green over red
    s = rgb[..., 0] - rgb[..., 2]                       # agar is yellower than a bench; colonies yellower than agar
    return s, s


def lighting(rgb, P):
    """'blue' when the plate is green-dominant and the surround is dark or purple, or the plate is
    green-dominant enough on its own; else 'white'."""
    h, w, _ = rgb.shape
    edge = np.concatenate([rgb[: h // 10].reshape(-1, 3), rgb[-h // 10:].reshape(-1, 3)])
    centre = rgb[h // 3: 2 * h // 3, w // 3: 2 * w // 3].reshape(-1, 3)
    dark = edge.mean() < P["LIGHT_EDGE_DARK"] * centre.mean()
    g_over_b = centre[:, 1].mean() / max(centre[:, 2].mean(), 1e-6)
    purple = edge[:, 2].mean() > edge[:, 1].mean() * P["LIGHT_SURROUND_BLUE_OVER_GREEN"]
    greenish = g_over_b > P["LIGHT_GREEN_OVER_BLUE"]
    vivid = g_over_b > P["LIGHT_GREEN_ALONE_OVER_BLUE"]
    return "blue" if (greenish and (dark or purple)) or vivid else "white"


def assign_lighting(imgs, P, blue=None, white=None):
    light = {p: lighting(imgs[p][0], P) for p in imgs}
    if blue:
        light = {p: ("blue" if p == blue else "white") for p in imgs}
    if white:
        light = {p: ("white" if p == white else "blue") for p in imgs}
    return light


def box(a, k):
    """Mean over a (2k+1)^2 window, edges clamped, by integral image."""
    p = np.pad(a, k + 1, mode="edge")
    c = p.cumsum(0).cumsum(1)
    n = 2 * k + 1
    s = c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]
    return (s / (n * n))[: a.shape[0], : a.shape[1]]


def components(mask, min_area=1):
    """4-connected components of a boolean mask: list of (ys, xs) index arrays, in scan order."""
    seen = np.zeros_like(mask, dtype=bool)
    h, w = mask.shape
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        ys, xs = [], []
        while q:
            y, x = q.popleft()
            ys.append(y)
            xs.append(x)
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    q.append((yy, xx))
        if len(ys) >= min_area:
            out.append((np.array(ys), np.array(xs)))
    return out


def otsu(v):
    hist, edges = np.histogram(v, 256)
    p = hist / hist.sum()
    w = np.cumsum(p)
    mu = np.cumsum(p * edges[:-1])
    between = (mu[-1] * w - mu) ** 2 / np.maximum(w * (1 - w), 1e-12)
    return edges[int(np.argmax(between))]


# ---- find / crop / rotate ----------------------------------------------------------------------

def find_plate(signal, P):
    """The dish as (cx, cy, r) in working pixels, or None. 'bbox': centre and radius from the
    bounding box of the largest above-Otsu component, which holes in the mask (a hand's shadow, ink,
    glare) do not shrink the way they shrink its area. 'circle': algebraic least-squares circle
    through that component's outer boundary pixels (ColonyCounter's rim fit), which a hand or label
    touching one side moves less than it moves a bounding box."""
    small = signal[::4, ::4]
    comps = components(small > otsu(small))
    if not comps:
        return None
    ys, xs = max(comps, key=lambda c: len(c[0]))
    bb = ((xs.min() + xs.max()) / 2 * 4 + 2, (ys.min() + ys.max()) / 2 * 4 + 2,
          ((np.ptp(xs) + np.ptp(ys)) / 4 + 0.5) * 4)
    if P.get("PLATE_FIT", "bbox") != "circle":
        return bb
    m = np.zeros(small.shape, bool)
    m[ys, xs] = True
    inner = m.copy()
    inner[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
    by, bx = np.nonzero(m & ~inner)
    if len(bx) < 10:
        return bb
    x, y = bx * 4.0 + 2, by * 4.0 + 2
    A = np.column_stack([x, y, np.ones_like(x)])
    sol, *_ = np.linalg.lstsq(A, x * x + y * y, rcond=None)
    cx, cy = sol[0] / 2, sol[1] / 2
    r = math.sqrt(max(sol[2] + cx * cx + cy * cy, 0.0))
    return (float(cx), float(cy), float(r)) if r > 0 else bb


def disc(shape, p, frac):
    yy, xx = np.mgrid[: shape[0], : shape[1]]
    return (xx - p[0]) ** 2 + (yy - p[1]) ** 2 <= (frac * p[2]) ** 2


def crop(im, pl, P):
    """A copy of the PIL image cut to the dish plus CROP_MARGIN_FRAC, and the box (x0, y0, x1, y1)."""
    m = pl[2] * (1 + P["CROP_MARGIN_FRAC"])
    b = (max(0, int(pl[0] - m)), max(0, int(pl[1] - m)), min(im.size[0], int(pl[0] + m) + 1),
         min(im.size[1], int(pl[1] + m) + 1))
    return im.crop(b), b


def rotate(im, deg, centre=None):
    """A copy turned counter-clockwise by deg about centre (default the image centre), same size."""
    return im.rotate(deg, resample=Image.BICUBIC, center=centre, expand=False)


# ---- flatten / edges / detect ------------------------------------------------------------------

def bg_window(pl, P):
    return max(P["BG_WINDOW_MIN"], int(pl[2] * P["BG_WINDOW_FRAC"]))


def background(signal, k, P):
    model = P.get("FLATTEN", "box")
    if model == "box":
        return box(signal, k)
    from scipy import ndimage
    if model == "gaussian":
        return ndimage.gaussian_filter(signal, sigma=k / 1.5, mode="nearest")
    small = signal[::4, ::4]
    med = ndimage.median_filter(small, size=max(3, (2 * k + 1) // 4), mode="nearest")
    return ndimage.zoom(med, (signal.shape[0] / med.shape[0], signal.shape[1] / med.shape[1]), order=1)[
        : signal.shape[0], : signal.shape[1]]


def flatten(signal, inside, k, P):
    """Contrast over the background model, in units of the plate's robust noise: (z, noise)."""
    contrast = signal - background(signal, k, P)
    v = contrast[inside]
    noise = 1.4826 * np.median(np.abs(v - np.median(v))) or 1.0
    return contrast / noise, float(noise)


def edges(signal, inside, P):
    """Edge map in [0, 1] over the dish: Sobel gradient magnitude, or Canny."""
    if P.get("EDGE_METHOD", "sobel") == "canny":
        from skimage.feature import canny
        e = canny(signal, sigma=P["EDGE_SIGMA"], mask=inside).astype(np.float32)
    else:
        gy, gx = np.gradient(signal)
        e = np.hypot(gx, gy) * inside
        e = e / (e.max() or 1.0)
    return e


def sharpness(signal, found, k, P):
    """Colony-edge sharpness: steepest gradient at each colony over its contrast, i.e. 1 / edge width
    in pixels; the median over colonies. Content-free measures (Laplacian variance) rank an empty
    sharp plate as blurry. None when there are no colonies to measure on."""
    gy, gx = np.gradient(signal)
    g = np.hypot(gx, gy)
    bg = background(signal, k, P)
    vals = []
    for b in found:
        r = int(b["radius"] * 2) + 2
        y0, x0 = max(0, int(b["y"]) - r), max(0, int(b["x"]) - r)
        win = (slice(y0, int(b["y"]) + r + 1), slice(x0, int(b["x"]) + r + 1))
        amp = float((signal[win] - bg[win]).max())
        if amp > 0:
            vals.append(float(g[win].max()) / amp)
    return round(float(np.median(vals)), 3) if vals else None


def _blob(ys, xs, z, **extra):
    area = len(ys)
    extent = max(np.ptp(ys), np.ptp(xs)) + 1
    return dict({"x": float(xs.mean()), "y": float(ys.mean()), "area": int(area),
                 "radius": float(math.sqrt(area / math.pi)),
                 "roundness": round(area / (math.pi * (extent / 2) ** 2), 2),
                 "z": round(float(z[ys, xs].max()), 1)}, **extra)


def min_area(pl, P):
    return max(P["MIN_AREA_MIN"], int((pl[2] * P["MIN_AREA_FRAC"]) ** 2 * math.pi))


def detect(z, inside, pl, z_min, P):
    """Spots above z_min, then (when SPLIT_MIN_DIST_RADII > 0) touching colonies split: a blob
    larger than SPLIT_MIN_AREA_X_MEDIAN median areas is cut by watershed on its distance transform,
    seeded at distance peaks at least SPLIT_MIN_DIST_RADII plate radii apart. A piece smaller than
    the minimum colony area is dropped; a blob that yields one seed stays whole. Split pieces carry
    `split_from` (the parent's index) so the overlay can draw them."""
    ma = min_area(pl, P)
    comps = components((z > z_min) & inside, ma)
    found = [_blob(ys, xs, z) for ys, xs in comps]
    sep = P.get("SPLIT_MIN_DIST_RADII", 0.0) * pl[2]
    if sep <= 0 or not found:
        return found
    from scipy import ndimage
    from skimage.feature import peak_local_max
    from skimage.segmentation import watershed
    areas = sorted(b["area"] for b in found)
    med = areas[len(areas) // 2]
    out = []
    for i, ((ys, xs), b) in enumerate(zip(comps, found)):
        if b["area"] <= P["SPLIT_MIN_AREA_X_MEDIAN"] * med:
            out.append(b)
            continue
        y0, x0 = ys.min(), xs.min()
        m = np.zeros((np.ptp(ys) + 3, np.ptp(xs) + 3), bool)
        m[ys - y0 + 1, xs - x0 + 1] = True
        dist = ndimage.distance_transform_edt(m)
        peaks = peak_local_max(dist, min_distance=max(1, int(round(sep))), labels=m.astype(int), exclude_border=False)
        if len(peaks) < 2:
            out.append(b)
            continue
        markers = np.zeros(m.shape, int)
        for j, (py, px) in enumerate(peaks, 1):
            markers[py, px] = j
        lab = watershed(-dist, markers, mask=m)
        pieces = []
        for j in range(1, len(peaks) + 1):
            py, px = np.nonzero(lab == j)
            if len(py) >= ma:
                pieces.append(_blob(py + y0 - 1, px + x0 - 1, z, split_from=i))
        out.extend(pieces if len(pieces) > 1 else [b])
    return out


# ---- register / classify / quality / overlay ---------------------------------------------------

def register(src, src_p, dst, dst_p, P):
    """Rotation and shift (in plate radii) taking src points onto dst points; the most matches wins."""
    if not src or not dst:
        return 0.0, 0.0, 0.0, 0
    a = np.array([((b["x"] - src_p[0]) / src_p[2], (b["y"] - src_p[1]) / src_p[2]) for b in src])
    d = np.array([((b["x"] - dst_p[0]) / dst_p[2], (b["y"] - dst_p[1]) / dst_p[2]) for b in dst])
    best = (-1, 1e9, 0.0, 0.0, 0.0)
    S, step = P["REG_SHIFT_RADII"], P["REG_STEP_RADII"]
    for deg in range(-P["REG_ROT_DEG"], P["REG_ROT_DEG"] + 1):
        t = math.radians(deg)
        r = a @ np.array([[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]])
        for dx in np.arange(-S, S + step / 2, step):
            for dy in np.arange(-S, S + step / 2, step):
                dist = np.sqrt(((r[:, None, :] + (dx, dy) - d[None]) ** 2).sum(-1)).min(1)
                hit = dist < P["REG_MATCH_RADII"]
                score = (int(hit.sum()), float(dist[hit].sum()) if hit.any() else 1e9)
                if score[0] > best[0] or (score[0] == best[0] and score[1] < best[1]):
                    best = (score[0], score[1], deg, dx, dy)
    return best[2], float(best[3]), float(best[4]), best[0]


def registrable(white_blobs, P):
    """The white-light colonies registration is run on: round and not oversize."""
    areas = sorted(b["area"] for b in white_blobs) or [1]
    med = areas[len(areas) // 2]
    return [b for b in white_blobs if b["roundness"] >= P["ROUND"] and b["area"] <= P["OVERSIZE_X_MEDIAN"] * med]


def to_blue(c, wp, bp, deg, dx, dy):
    t = math.radians(deg)
    x, y = (c["x"] - wp[0]) / wp[2], (c["y"] - wp[1]) / wp[2]
    x, y = x * math.cos(t) - y * math.sin(t) + dx, x * math.sin(t) + y * math.cos(t) + dy
    return bp[0] + x * bp[2], bp[1] + y * bp[2]


def refine(src, wp, dst, bp, deg, dx, dy, P):
    """The grid registration refined below its step: a least-squares similarity (scale, rotation,
    shift, in pixels) fitted to the pairs the grid matched (each src colony to its nearest blue spot
    within REG_MATCH_RADII). The grid moves in whole degrees and REG_STEP_RADII steps and cannot
    scale, so a plate radius found slightly differently in the two photos leaves colonies a radius or
    two off their spots (p07, round 3: up to 22 px, 2.5 colony radii). None with fewer than 3 pairs,
    or when the fit does not lower the pairs' mean residual."""
    pairs = []
    for c in src:
        bx, by = to_blue(c, wp, bp, deg, dx, dy)
        b = min(dst, key=lambda b: math.hypot(b["x"] - bx, b["y"] - by)) if dst else None
        if b is not None and math.hypot(b["x"] - bx, b["y"] - by) < P["REG_MATCH_RADII"] * bp[2]:
            pairs.append((c["x"], c["y"], bx, by, b["x"], b["y"]))
    if len(pairs) < 3:
        return None
    a = np.array(pairs, dtype=float)
    x, y = a[:, 0], a[:, 1]
    A = np.zeros((2 * len(a), 4))
    A[0::2] = np.column_stack([x, -y, np.ones_like(x), np.zeros_like(x)])
    A[1::2] = np.column_stack([y, x, np.zeros_like(x), np.ones_like(x)])
    rhs = np.empty(2 * len(a))
    rhs[0::2], rhs[1::2] = a[:, 4], a[:, 5]
    (p, q, tx, ty), *_ = np.linalg.lstsq(A, rhs, rcond=None)
    before = float(np.hypot(a[:, 2] - a[:, 4], a[:, 3] - a[:, 5]).mean())
    after = float(np.hypot(p * x - q * y + tx - a[:, 4], q * x + p * y + ty - a[:, 5]).mean())
    if after >= before:
        return None
    return {"map": lambda c: (p * c["x"] - q * c["y"] + tx, q * c["x"] + p * c["y"] + ty),
            "pairs": len(a), "residual_px": [round(before, 1), round(after, 1)]}


def snap(blobs, x, y, rr):
    """The centre of the blue spot nearest (x, y) within rr, or (x, y) when none is that close."""
    near = [b for b in blobs if math.hypot(b["x"] - x, b["y"] - y) <= rr]
    if not near:
        return x, y
    b = min(near, key=lambda b: math.hypot(b["x"] - x, b["y"] - y))
    return b["x"], b["y"]


def classify(white, blue, P, wname=None, bname=None):
    """Phenotype per colony. white/blue: {"plate", "blobs", "z"} or None. Returns (colonies, reg, rnd,
    flags): a white-light colony is unresolved below ROUND or above OVERSIZE_X_MEDIAN medians, else
    green at blue-light z >= HI, white below LO, intermediate between; a blue spot >= HI with no
    white-light colony is a green colony seen only under blue light: phenotype green, blue_only True.
    The blue z is read in a window at the grid-registered position; blue_x/blue_y, where the overlay
    draws the colony on the blue photo, is that position refined (refine), and for a colony that
    glows, moved onto the centre of the blue spot in that window (snap)."""
    HI, LO = P["HI"], P["LO"]
    colonies, reg, rnd, flags = [], None, [], []
    fit = None
    if white and white["plate"]:
        wb = white["blobs"]
        areas = sorted(b["area"] for b in wb) or [1]
        med = areas[len(areas) // 2]
        if blue and blue["plate"]:
            rnd = registrable(wb, P)
            deg, dx, dy, n = register(rnd, white["plate"], blue["blobs"], blue["plate"], P)
            reg = {"rotation_deg": deg, "shift_radii": [round(dx, 2), round(dy, 2)], "matched": n}
            fit = refine(rnd, white["plate"], blue["blobs"], blue["plate"], deg, dx, dy, P)
            if fit:
                reg["refined"] = {"pairs": fit["pairs"], "residual_px": fit["residual_px"]}
        used = set()
        for c in wb:
            row = dict(c, photo=wname)
            if c["roundness"] < P["ROUND"] or c["area"] > P["OVERSIZE_X_MEDIAN"] * med:
                row["phenotype"] = "unresolved"   # glare, ink, condensation or contamination
            if reg is not None:
                bx, by = to_blue(c, white["plate"], blue["plate"], deg, dx, dy)
                z = blue["z"]
                rr = max(P["FLUOR_WINDOW_MIN"], int(c["radius"] * blue["plate"][2] / white["plate"][2]
                                                    * P["FLUOR_WINDOW_X_RADIUS"]))
                y0, y1 = max(0, int(by) - rr), min(z.shape[0], int(by) + rr + 1)
                x0, x1 = max(0, int(bx) - rr), min(z.shape[1], int(bx) + rr + 1)
                fz = float(z[y0:y1, x0:x1].max()) if y1 > y0 and x1 > x0 else 0.0
                row.setdefault("phenotype", "green" if fz >= HI else "white" if fz < LO else "intermediate")
                dx_, dy_ = fit["map"](c) if fit else (bx, by)
                if row["phenotype"] in ("green", "intermediate"):
                    dx_, dy_ = snap(blue["blobs"], dx_, dy_, rr)
                row.update(blue_x=round(dx_, 1), blue_y=round(dy_, 1), fluorescence_z=round(fz, 1))
                for i, b in enumerate(blue["blobs"] if row["phenotype"] != "unresolved" else []):
                    if math.hypot(b["x"] - bx, b["y"] - by) < P["REG_MATCH_RADII"] * blue["plate"][2]:
                        used.add(i)
            else:
                row.setdefault("phenotype", "unclassified")
            colonies.append(row)
        if reg is not None and P.get("VOTE", 0):
            colonies = vote(colonies, blue["blobs"], blue["plate"], P, bname, reg)
        elif reg is not None:
            for i, b in enumerate(blue["blobs"]):
                if i not in used and b["z"] >= HI:
                    colonies.append(dict(b, photo=bname, blue_x=b["x"], blue_y=b["y"],
                                         fluorescence_z=b["z"], phenotype="green", blue_only=True))
    elif blue and blue["plate"]:
        pale = P.get("PALE_RATIO", 0.0)
        for b in blue["blobs"]:
            ph = "green" if b["z"] >= HI else "intermediate"
            if pale > 0 and b.get("red_over_green", 0.0) >= pale:
                ph = "white"   # pale under blue light: reflects, does not glow
            colonies.append(dict(b, photo=bname, blue_x=b["x"], blue_y=b["y"], fluorescence_z=b["z"], phenotype=ph))
        if pale > 0:
            flags.append("no white-light photo: white colonies called by colour under blue light "
                         "(centre red/green >= PALE_RATIO %.2f), not seen in white light" % pale)
        else:
            flags.append("no white-light photo: only fluorescent colonies can be seen")
    return colonies, reg, rnd, flags


def blue_phenotype(b, P):
    """A blue spot's phenotype read from the blue-light photo alone: green at z >= HI, else
    intermediate, or white when PALE_RATIO is on and its centre's red/green is at or above it."""
    pale = P.get("PALE_RATIO", 0.0)
    if pale > 0 and b.get("red_over_green", 0.0) >= pale:
        return "white"
    return "green" if b["z"] >= P["HI"] else "intermediate"


def vote(colonies, blobs, bp, P, bname, reg):
    """The two-photo vote. colonies: classify's white-light rows, each at its refined position on
    the blue photo (blue_x, blue_y); blobs: the blue photo's spots. Each round white-light colony is
    paired with the nearest unpaired blue spot within VOTE_MATCH_RADII plate radii. A pair is a
    colony (votes white+blue), its phenotype from the blue z as before. A white-light colony with no
    spot counts when its white z >= VOTE_SOLO_Z_WHITE (votes white); a spot with no colony counts
    when its blue z >= VOTE_SOLO_Z_BLUE (votes blue, blue_only, blue_phenotype). Unresolved blobs
    neither vote nor are paired. What was dropped is listed in reg["vote"]; it is not a colony."""
    rr = P["VOTE_MATCH_RADII"] * bp[2]
    taken, out, dropped = set(), [], []
    tally = {"both": 0, "white_only_counted": 0, "white_only_dropped": 0, "blue_only_counted": 0,
             "blue_only_dropped": 0}
    for row in colonies:
        if row["phenotype"] == "unresolved":
            out.append(row)
            continue
        near = [(math.hypot(b["x"] - row["blue_x"], b["y"] - row["blue_y"]), i) for i, b in enumerate(blobs)
                if i not in taken]
        near = [t for t in near if t[0] < rr]
        if near:
            taken.add(min(near)[1])
            tally["both"] += 1
            out.append(dict(row, votes=["white", "blue"]))
        elif row["z"] >= P["VOTE_SOLO_Z_WHITE"]:
            tally["white_only_counted"] += 1
            out.append(dict(row, votes=["white"]))
        else:
            tally["white_only_dropped"] += 1
            dropped.append({"photo": row.get("photo"), "x": round(row["x"]), "y": round(row["y"]), "z": row["z"]})
    for i, b in enumerate(blobs):
        if i in taken:
            continue
        if b["z"] >= P["VOTE_SOLO_Z_BLUE"]:
            tally["blue_only_counted"] += 1
            out.append(dict(b, photo=bname, blue_x=b["x"], blue_y=b["y"], fluorescence_z=b["z"],
                            phenotype=blue_phenotype(b, P), blue_only=True, votes=["blue"]))
        else:
            tally["blue_only_dropped"] += 1
            dropped.append({"photo": bname, "x": round(b["x"]), "y": round(b["y"]), "z": b["z"]})
    reg["vote"] = dict(tally, dropped=dropped)
    return out


def counts(colonies):
    c = {}
    for col in colonies:
        if col["phenotype"] == "unresolved":
            continue
        c[col["phenotype"]] = c.get(col["phenotype"], 0) + 1
    for k in ("green", "white", "intermediate", "other"):
        c.setdefault(k, 0)
    return c


def quality(colonies, cnt, metrics, P, wname=None, wplate=None, reg=None, n_blue=0, n_rnd=0, flags=()):
    """The quality record and its line ('- Plate is interpretable', or one '- <defect>' per defect)."""
    flags = list(flags)
    sats = []
    big = [c for c in colonies if c.get("photo") == (wname or "") and c["phenotype"] != "unresolved"]
    if big:
        med_r = sorted(c["radius"] for c in big)[len(big) // 2]
        for c in big:
            if c["radius"] < P["SATELLITE_RADIUS_FRAC"] * med_r:
                near = [o for o in big if o is not c and o["radius"] >= med_r
                        and math.hypot(o["x"] - c["x"], o["y"] - c["y"]) < P["SATELLITE_NEAR_RADII"] * o["radius"]]
                if near:
                    sats.append({"x": round(c["x"]), "y": round(c["y"])})
    contam = [{"x": round(c["x"]), "y": round(c["y"]), "area": c["area"], "roundness": c["roundness"]}
              for c in colonies if c["phenotype"] == "unresolved"]
    n_col = sum(cnt.values())
    coverage = (sum(c["area"] for c in colonies if c.get("photo") == wname)
                / (math.pi * (P["RIM"] * wplate[2]) ** 2)) if wplate else None
    sharp = [m["edge_sharpness"] for m in metrics.values() if m.get("edge_sharpness") is not None]
    sharp_min = min(sharp) if sharp else None
    if n_col == 0:
        flags.append("no colonies")
    if sharp_min is not None and sharp_min < P["SHARP"]:
        flags.append("blurry/foggy (colony edge sharpness %.2f < %.2f per px)" % (sharp_min, P["SHARP"]))
    if sats:
        flags.append("satellites (%d)" % len(sats))
    if contam:
        flags.append("possible contamination: %d irregular or oversized blob(s), not counted; glare, ink "
                     "and condensation look the same to this tool, so the photo decides" % len(contam))
    if coverage is not None and coverage > P["COVERAGE_MAX"]:
        flags.append("colonies not readily distinguishable (coverage %.0f%%)" % (coverage * 100))
    if reg is not None and n_blue and reg["matched"] < P["REG_MIN_MATCH_FRAC"] * min(n_blue, n_rnd or 1):
        flags.append("photos did not register: phenotype calls are unreliable")
    return {"interpretable": not flags,
            "line": "- Plate is interpretable" if not flags else "\n".join("- " + f for f in flags),
            "flags": flags, "sharpness": metrics, "coverage": round(coverage, 4) if coverage is not None else None,
            "satellites": sats, "contamination": contam, "colonies": n_col,
            "dried_out": "not measured (a model's reading of the photo decides it)",
            "registration": reg}


def ring(d, x, y, r, rgb, width, dashed=False):
    if not dashed:
        d.ellipse([x - r, y - r, x + r, y + r], outline=rgb, width=width)
        return
    for a in range(0, 360, 30):
        d.arc([x - r, y - r, x + r, y + r], a, a + 18, fill=rgb, width=width)


def draw_key(im):
    """KEY drawn onto the top-left of im as bullets, each led by its ring in its own colour."""
    d = ImageDraw.Draw(im)
    fs = max(12, im.size[0] // 60)
    try:
        font = ImageFont.load_default(size=fs)
    except TypeError:                         # Pillow < 10.1: the bitmap default has one size
        font = ImageFont.load_default()
    pad, line, r = fs // 2, int(fs * 1.6), fs // 2 + 2
    w = 2 * pad + 2 * r + pad + max(int(d.textlength(k["text"], font=font)) for k in KEY)
    d.rectangle([0, 0, min(w, im.size[0] - 1), 2 * pad + line * len(KEY)], fill=(0, 0, 0))
    for i, k in enumerate(KEY):
        cy = pad + line * i + line // 2
        ring(d, pad + r, cy, r, k["rgb"], 1 if k.get("thin") else 3, k.get("dashed"))
        d.text((2 * pad + 2 * r, cy), k["text"], fill=(255, 255, 255), font=font, anchor="lm")


def draw(im, colonies, photo, isblue):
    """Colour-coded rings on a COPY of a PIL image, with the key drawn on it; the copy is returned,
    the input untouched. Pieces of a split blob are drawn with a thinner line so the split shows; a
    green colony seen only under blue light is a dashed ring."""
    im = im.copy()
    d = ImageDraw.Draw(im)
    for c in colonies:
        if isblue and "blue_x" in c:
            x, y = c["blue_x"], c["blue_y"]
        elif not isblue and c.get("photo") == photo:
            x, y = c["x"], c["y"]
        else:
            continue
        r = max(6, c["radius"] * 1.8)
        ring(d, x, y, r, COLOURS.get(c["phenotype"], (255, 255, 255)), 2 if "split_from" in c else 3,
             c.get("blue_only", False))
    draw_key(im)
    return im


# ---- one photo, through find/flatten/detect -----------------------------------------------------

def per_photo(rgb, light, P):
    """find + flatten + detect on one photo: {"plate", "blobs", "z", "noise", "k", "signal"}."""
    sig_plate, sig = signals(rgb, light)
    pl = find_plate(sig_plate, P)
    if pl is None:
        return {"plate": None, "blobs": []}
    inside = disc(sig.shape, pl, P["RIM"])
    k = bg_window(pl, P)
    z, noise = flatten(sig, inside, k, P)
    zmin = P["BLOB_Z_WHITE"] if light == "white" else P["BLOB_Z_BLUE"]
    blobs = detect(z, inside, pl, zmin, P)
    if light == "blue":
        for b in blobs:
            b["red_over_green"] = red_over_green(rgb, b)
    return {"plate": pl, "blobs": blobs, "z": z, "noise": noise, "k": k,
            "signal": sig, "inside": inside}


def red_over_green(rgb, b, f=0.5):
    """Mean red over mean green in the central disc (f x radius) of a spot: an illumination-free
    colour. Under blue light a green colony reads about 0.6, a pale (non-glowing) one 0.74 and up,
    the agar about 1.1 (test/plates/set/12)."""
    rr = max(1.5, b["radius"] * f)
    y0, y1 = max(0, int(b["y"] - rr)), min(rgb.shape[0], int(b["y"] + rr) + 2)
    x0, x1 = max(0, int(b["x"] - rr)), min(rgb.shape[1], int(b["x"] + rr) + 2)
    Y, X = np.ogrid[y0:y1, x0:x1]
    c = rgb[y0:y1, x0:x1][(Y - b["y"]) ** 2 + (X - b["x"]) ** 2 <= rr * rr].mean(0)
    return round(float(c[0] / max(c[1], 1.0)), 2)


# ---- reading by eye (plate.grid, plate.read) ------------------------------------------------------
# Chris 2026-12-12: "put a grid over the image and then label things you see ... If it ends up being
# computationally intensive to label highly-dense plates, you might also need to just label a few from
# the method, and from that be able to calibrate a color-based algorithm to find the pattern
# algorithmically." A reader (a model or a person) looks at the photo under plate.grid and writes a
# READING: what each colony is and where, in the photo's own pixels. plate.read takes the reading as its
# input, measures every colony, and on a dense plate calibrates a spot finder on the boxes the reader
# read in full and counts the rest. The reading is a file, kept with the run, so the count can be redone.

READ_CLASSES = ("green", "weak", "white", "satellite", "contamination")
READ_PHENOTYPE = {"green": "green", "weak": "intermediate", "white": "white", "satellite": "satellite",
                  "contamination": "contamination"}
READ_COLOURS = {"green": (0, 230, 0), "weak": (255, 150, 0), "white": (255, 0, 255), "satellite": (60, 160, 255),
                "contamination": (255, 0, 0)}


# What the reader notes about the plate as a whole, beyond its colonies (Chris 2026-12-12: "comments to also
# include when examining the plate"). kind -> (what it is, whether colonies in its zone can be counted).
# A condition's zone is a box [x0, y0, x1, y1] in the photo's pixels, or "whole" for the whole plate; a
# zone that cannot be counted is left out of the finder's count and the picture says so.
CONDITIONS = {
    "fog": ("fog or condensation on the lid (plates are photographed face up with the lid on)", False),
    "blur": ("the photo is out of focus or shaken", True),
    "streak": ("smeared colonies: evidence the cells were streaked or dragged, the zone of streakiness", False),
    "contamination": ("growth that is not the expected E. coli: mold, odd colour or morphology", False),
    "satellites": ("satellite colonies: small colonies clustered round larger ones (antibiotic used up)", True),
    "overgrown": ("too much growth: a lawn, or colonies grown into one another", False),
    "dried_out": ("dried out agar: shrunk from the rim, cracked or wrinkled", True),
    "bubbles": ("bubbles in the agar", False),
    "other": ("anything else worth saying about the plate", True),
}
COND_COLOURS = {"fog": (200, 200, 255), "blur": (180, 180, 180), "streak": (255, 120, 200), "contamination": (255, 50, 50),
                "satellites": (120, 185, 255), "overgrown": (255, 150, 0), "dried_out": (210, 170, 110),
                "bubbles": (140, 255, 255), "other": (255, 255, 255)}


def read_reading(path, tool="plate.read"):
    """A reading as written by the reader, checked: every colony has x, y and a class from READ_CLASSES."""
    with open(path) as f:
        d = json.load(f)
    if not isinstance(d, dict) or not isinstance(d.get("colonies"), list):
        raise Refused("%s: %s is not a reading: it needs a 'colonies' list" % (tool, path))
    for i, c in enumerate(d["colonies"], 1):
        if not all(k in c for k in ("x", "y", "c")):
            raise Refused("%s: colony %d of %s needs x, y and c" % (tool, i, path))
        if c["c"] not in READ_CLASSES:
            raise Refused("%s: colony %d is '%s'; a class is one of %s" % (tool, i, c["c"], ", ".join(READ_CLASSES)))
    for k in ("exclude", "ignore", "boxes", "text", "conditions"):
        d.setdefault(k, [])
    for i, c in enumerate(d["conditions"], 1):
        if c.get("kind") not in CONDITIONS:
            raise Refused("%s: condition %d is '%s'; a condition is one of %s" % (tool, i, c.get("kind"), ", ".join(CONDITIONS)))
        z = c.get("zone", "whole")
        if z != "whole" and not (isinstance(z, list) and len(z) == 4):
            raise Refused("%s: condition %d's zone is \"whole\" or a box [x0, y0, x1, y1]" % (tool, i))
        c["zone"] = z
        c.setdefault("count", CONDITIONS[c["kind"]][1])
    for i, t in enumerate(d["text"], 1):
        if not isinstance(t, dict) or "text" not in t or len(t.get("box", [])) != 4:
            raise Refused("%s: text %d of %s needs a box [x0, y0, x1, y1] and what it says" % (tool, i, path))
    return d


def photo_rgb(path):
    """The photo upright at its own size, as float RGB: a reading's pixels are the photo's pixels."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    return np.asarray(im, dtype=np.float32), im


def dish_full(rgb, light, P):
    """The dish (cx, cy, r) in the photo's own pixels, found at the working size."""
    s = P["WORK"] / max(rgb.shape[:2])
    small = np.asarray(Image.fromarray(rgb.astype(np.uint8)).resize(
        (round(rgb.shape[1] * s), round(rgb.shape[0] * s)), Image.LANCZOS), dtype=np.float32)
    p = find_plate(signals(small, light)[0], P)
    return None if p is None else (p[0] / s, p[1] / s, p[2] / s)


def _blur(a, sigma):
    if sigma <= 0:
        return a
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    p = np.pad(a, r, mode="edge")
    p = np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 1, p)
    return np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 0, p)


def colony_radius(lum, x, y, rmax):
    """Radius where the mean ring brightness falls halfway from the centre to the agar beyond, in px."""
    h, w = lum.shape
    r0 = int(math.ceil(rmax))
    x0, x1, y0, y1 = max(0, int(x) - r0), min(w, int(x) + r0 + 1), max(0, int(y) - r0), min(h, int(y) + r0 + 1)
    sub = lum[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - x, yy - y)
    # each ring's upper quartile, not its mean: a lid rim's line or a scratch across a colony darkens a
    # slice of every ring and would otherwise end the colony early
    prof = [float(np.percentile(sub[(d >= i) & (d < i + 1)], 75)) if np.any((d >= i) & (d < i + 1)) else np.nan
            for i in range(r0)]
    prof = np.array(prof)
    if len(prof) < 4 or np.isnan(prof[0]):
        return 1.0
    bg = np.nanmedian(prof[int(0.75 * len(prof)):])
    half = bg + 0.5 * (prof[0] - bg)
    below = np.nonzero((prof < half) if prof[0] >= bg else (prof > half))[0]
    return float(max(1.0, below[0] if len(below) else rmax / 2))


def _flood(on, seed, lim):
    seen = np.zeros_like(on)
    q = deque([seed])
    seen[seed] = True
    pts = []
    while q:
        cy, cx = q.popleft()
        pts.append((cy, cx))
        for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
            if 0 <= ny < on.shape[0] and 0 <= nx < on.shape[1] and not seen[ny, nx] and on[ny, nx] and lim[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    return np.array(pts, dtype=float)


def colony_measure(rgb, x, y, rmax, near=8, zmin=3.0):
    """(cx, cy, r, channel) of the colony under a mark, or None: the blob of pixels above half the colony's
    contrast against the agar round it, its centroid and the radius of a disc of its area. Measured in
    brightness and in green share, whichever stand out; the smaller blob is the colony. A saturated colony's
    white core is less green than its glow, so its green blob is the glow; a green colony on yellow agar
    is no brighter than the agar, and its brightness blob runs into its neighbours (Chris 2026-12-12: the
    idealized plate drew greens far too big; the old half-height radius read pP6-337's greens at 23 to 32
    px for about 10, and 481's at 33 for 12)."""
    h, w, _ = rgb.shape
    R = int(math.ceil(1.5 * rmax)) + 2
    x0, x1, y0, y1 = max(0, int(x) - R), min(w, int(x) + R + 1), max(0, int(y) - R), min(h, int(y) + R + 1)
    sub = rgb[y0:y1, x0:x1].astype(np.float32)
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - x, yy - y)
    out = []
    for name, a in (("brightness", (sub[..., 0] + sub[..., 1]) / 2),
                    ("green", sub[..., 1] / (sub[..., 0] + sub[..., 1] + 1e-3))):
        s = _blur(a, 1.0)
        ring = s[(d >= 0.7 * rmax) & (d <= 1.4 * rmax)]
        if ring.size < 8:
            continue
        bg = float(np.median(ring))
        mad = 1.4826 * float(np.median(np.abs(ring - bg))) + 1e-6
        py, px = np.unravel_index(np.argmax(np.where(d <= near, s, -np.inf)), s.shape)
        if (s[py, px] - bg) / mad < zmin:
            continue
        core = float(np.percentile(s[np.hypot(xx - x0 - px, yy - y0 - py) <= 3], 90))
        on = s >= bg + 0.5 * (core - bg)
        sy, sx = int(y) - y0, int(x) - x0
        seed = (sy, sx) if 0 <= sy < on.shape[0] and 0 <= sx < on.shape[1] and on[sy, sx] else (int(py), int(px))
        p = _flood(on, seed, np.hypot(xx - x0 - seed[1], yy - y0 - seed[0]) <= rmax)
        ra = math.sqrt(len(p) / math.pi)
        far = float(np.max(np.hypot(p[:, 0] - p[:, 0].mean(), p[:, 1] - p[:, 1].mean())))
        if far > 1.8 * ra + 1.5:                           # not round: the rim, a reflection or ink's edge
            continue
        out.append((ra, float(x0 + p[:, 1].mean()), float(y0 + p[:, 0].mean()), name))
    if not out:
        return None
    r, cx, cy, name = min(out)
    return cx, cy, max(1.0, r), name


def green_vs_agar(rgb, x, y, r):
    """The colony's green share G/(R+G) over its middle, minus the agar's in a ring 2 to 3.5 radii out:
    relative colour, which holds across photos where absolute colour does not (Cortex log/plate-golden
    2026-12-04-editor/pP6-309-scored.md, 'Relative green': AUC 0.977 against 0.870 absolute)."""
    h, w, _ = rgb.shape
    R = int(math.ceil(3.5 * r)) + 1
    x0, x1, y0, y1 = max(0, int(x) - R), min(w, int(x) + R + 1), max(0, int(y) - R), min(h, int(y) + R + 1)
    sub = rgb[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - x, yy - y)
    core, ring = sub[d <= max(1.0, 0.7 * r)], sub[(d >= 2 * r) & (d <= 3.5 * r)]
    if len(core) == 0 or len(ring) < 4:
        return None
    g = lambda p: float(np.median(p[:, 1] / (p[:, 0] + p[:, 1] + 1e-3)))
    return round(g(core) - g(ring), 4)


def colony_features(rgb, x, y, r):
    """(green against the agar, brightness against the agar) over a colony's middle and a ring of agar
    2 to 3.5 radii out, or None: what an example colony teaches the finder about its phenotype."""
    h, w, _ = rgb.shape
    R = int(math.ceil(3.5 * r)) + 1
    x0, x1, y0, y1 = max(0, int(x) - R), min(w, int(x) + R + 1), max(0, int(y) - R), min(h, int(y) + R + 1)
    sub = rgb[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - x, yy - y)
    core, ring_ = sub[d <= max(1.0, 0.7 * r)], sub[(d >= 2 * r) & (d <= 3.5 * r)]
    if len(core) == 0 or len(ring_) < 4:
        return None
    g = lambda p: float(np.median(p[:, 1] / (p[:, 0] + p[:, 1] + 1e-3)))
    lum = lambda p: float(np.median(p[:, 0] + p[:, 1])) + 1e-3
    return round(g(core) - g(ring_), 4), round(lum(core) / lum(ring_) - 1, 4)


def _feature_vec(rr, f):
    return np.array([math.log(max(rr, 0.5)), f[0], f[1]], dtype=float)


def not_colony_filter(cols, negatives, rgb, P):
    """A test from the reader's examples of what is not a colony (the reading's 'exclude' entries: lid
    reflections, glints, ink, droplets): a spot whose size, green and brightness against the agar sit
    nearer a non-colony example than any colony example is not counted. Distances are in units of each
    measurement's spread over all the examples. Returns (test, number of examples) or (None, 0)."""
    pos = [_feature_vec(c["radius"], c["features"]) for c in cols if c.get("features") and c["class"] != "green"]
    neg = []
    for e in negatives:
        rr = float(e.get("r", 0)) or 4.0
        f = colony_features(rgb, e["x"], e["y"], rr)
        if f is not None:
            neg.append(_feature_vec(rr, f))
    if not pos or not neg:
        return None, 0
    A = np.array(pos + neg)
    sd = A.std(axis=0) + np.array([0.05, 0.002, 0.01])
    Pp, Nn = np.array(pos) / sd, np.array(neg) / sd

    def test(rr, f):
        if f is None:
            return True
        v = _feature_vec(rr, f) / sd
        return np.min(np.linalg.norm(Pp - v, axis=1)) <= P["READ_NOT_COLONY_RATIO"] * np.min(np.linalg.norm(Nn - v, axis=1))
    return test, len(neg)


def phenotype_patterns(cols, P):
    """Each phenotype's pattern from the reader's colonies of it (Chris 2026-12-12: 'identify like 5
    colonies of the same phenotype and characteristic of the diversity on the plate, sample the colors
    and diameter, and then look algorithmically for the patterns'): its range of radius, of green against
    the agar and of brightness against the agar, widened by READ_PATTERN_MARGIN of the range (and a floor).
    Phenotypes with fewer than two examples have no pattern."""
    pats = {}
    for k in ("green", "weak", "white", "satellite"):
        ex = [c for c in cols if c["class"] == k and c.get("features")]
        if len(ex) < 2:
            continue
        r = [c["radius"] for c in ex]
        g = [c["features"][0] for c in ex]
        b = [c["features"][1] for c in ex]
        m = P["READ_PATTERN_MARGIN"]
        wid = lambda v, floor: (min(v) - max(m * (max(v) - min(v)), floor), max(v) + max(m * (max(v) - min(v)), floor))
        pats[k] = {"examples": len(ex), "radius": [round(min(r) / (1 + m), 1), round(max(r) * (1 + m), 1)],
                   "green": [round(v, 4) for v in wid(g, 0.01)], "bright": [round(v, 4) for v in wid(b, 0.03)],
                   "centre": [float(np.median(r)), float(np.median(g)), float(np.median(b))]}
    return pats


def match_pattern(rr, f, pats):
    """The phenotype whose pattern a spot (radius rr, features f) falls inside, nearest centre first; or None."""
    if f is None:
        return None
    best = None
    for k, p in pats.items():
        if not (p["radius"][0] <= rr <= p["radius"][1] and p["green"][0] <= f[0] <= p["green"][1]
                and p["bright"][0] <= f[1] <= p["bright"][1]):
            continue
        c = p["centre"]
        sp = lambda lo_hi: max(1e-3, lo_hi[1] - lo_hi[0])
        d = ((rr - c[0]) / sp(p["radius"])) ** 2 + ((f[0] - c[1]) / sp(p["green"])) ** 2 + ((f[1] - c[2]) / sp(p["bright"])) ** 2
        if best is None or d < best[0]:
            best = (d, k)
    return None if best is None else best[1]


def _maxfilter(a, k):
    from numpy.lib.stride_tricks import sliding_window_view
    return sliding_window_view(np.pad(a, k, mode="edge"), (2 * k + 1, 2 * k + 1)).max(axis=(2, 3))


def read_scales(radii, P):
    """The colony sizes the finder looks at: from the small end to the large end of the colonies read in
    the boxes, in steps of READ_SCALE_STEP. One size when they are all alike."""
    lo, hi = np.percentile(radii, 15), np.percentile(radii, 90)
    out = [float(max(1.0, lo))]
    while out[-1] * P["READ_SCALE_STEP"] <= hi * 1.05 and len(out) < 6:
        out.append(out[-1] * P["READ_SCALE_STEP"])
    return out


def spots(lum, ok, scales, P):
    """Candidate colonies at every scale: the difference of blurs at each size, in that size's own noise
    units (median absolute deviation over the counted area), and its local maxima. Where spots of
    different sizes overlap (a large colony also makes small peaks along its inside edge) the strongest
    is kept and the others, closer than the two radii added, are dropped. Returns arrays x, y, z, radius."""
    cand = []
    for r in scales:
        dog = _blur(lum, P["READ_DOG_SMALL_RADII"] * r) - _blur(lum, P["READ_DOG_LARGE_RADII"] * r)
        v = dog[ok]
        mad = float(np.median(np.abs(v - np.median(v)))) * 1.4826 or 1.0
        z = (dog - np.median(v)) / mad
        pk = (z == _maxfilter(z, max(1, int(round(P["READ_PEAK_RADII"] * r))))) & ok & (z > P["READ_Z_FLOOR"])
        ys, xs = np.nonzero(pk)
        cand += [(float(z[y, x]), float(x), float(y), r) for x, y in zip(xs.tolist(), ys.tolist())]
    cand.sort(reverse=True)
    kept = []
    grid = {}
    cell = max(scales) * 2 + 1
    for z, x, y, r in cand:
        gx, gy = int(x // cell), int(y // cell)
        near = [k for dx in (-1, 0, 1) for dy in (-1, 0, 1) for k in grid.get((gx + dx, gy + dy), ())]
        if any(math.hypot(x - kx, y - ky) < r + kr for kx, ky, kr in near):
            continue
        kept.append((x, y, z, r))
        grid.setdefault((gx, gy), []).append((x, y, r))
    a = np.array(kept, dtype=float).reshape(-1, 4)
    return a[:, 0], a[:, 1], a[:, 2], a[:, 3]


def _pair(pred, truth, tol):
    """One to one pairs between found spots (x, y, radius) and read colonies (x, y), each within tol
    of its own radius (READ_MATCH_RADII); (both, found only, read only)."""
    used, tp = set(), 0
    for x, y in truth:
        best, bd = None, None
        for i, (u, v, r) in enumerate(pred):
            d = math.hypot(u - x, v - y)
            if i not in used and d <= tol * r and (bd is None or d < bd):
                best, bd = i, d
        if best is not None:
            used.add(best)
            tp += 1
    return tp, len(pred) - tp, len(truth) - tp


def calibrate(S, boxes, box_truth, P):
    """The spot threshold (z) that best matches the colonies read in full inside the boxes (F1), and the
    match at it: (threshold, found, extra, missed, table of every threshold tried)."""
    xs, ys, zs, rs = S
    if not len(zs):
        return None
    inb = [(xs >= x0) & (xs < x1) & (ys >= y0) & (ys < y1) for x0, y0, x1, y1 in boxes]
    vals = zs[np.any(inb, axis=0)] if len(boxes) else zs
    if not len(vals):
        return None
    cands = np.unique(np.concatenate([np.quantile(zs, np.linspace(0.0, 0.995, 120)), vals]))
    table = []
    for t in cands:
        tp = fp = fn = 0
        for m, T in zip(inb, box_truth):
            sel = m & (zs > t - 1e-9)
            a, b, c = _pair(list(zip(xs[sel].tolist(), ys[sel].tolist(), rs[sel].tolist())), T, P["READ_MATCH_RADII"])
            tp, fp, fn = tp + a, fp + b, fn + c
        table.append((2 * tp / max(1, 2 * tp + fp + fn), float(t), tp, fp, fn))
    best = max(table, key=lambda q: (q[0], q[1]))
    return best[1], best[2], best[3], best[4], [[round(a, 3), round(b, 3), c, d, e] for a, b, c, d, e in table]


def _cut(hi, lo):
    """The value that best separates two lists (hi above, lo below), midway between neighbours."""
    if not hi or not lo:
        return None
    best = None
    for t in sorted(set(hi + lo)):
        acc = sum(v >= t for v in hi) + sum(v < t for v in lo)
        if best is None or acc > best[0]:
            best = (acc, t)
    below = max([v for v in lo if v < best[1]], default=best[1])
    return round((best[1] + below) / 2, 4)


def colour_cuts(colonies):
    """(green cut, weak cut) on green against the agar, from the reader's own classes: green above the
    first; weak between the two, when the reader read weak colonies; white (and satellite) below. A weak
    cut at or above the green cut is dropped (the reading does not separate them) and is None."""
    v = lambda k: [c["green_vs_agar"] for c in colonies if c["class"] in k and c.get("green_vs_agar") is not None]
    g, w, o = v(("green",)), v(("weak",)), v(("white", "satellite"))
    if not w:
        return _cut(g, o), None
    gc, wc = _cut(g, w + o), _cut(g + w, o)
    if gc is None:
        return None, wc
    if wc is not None and wc >= gc:
        wc = None
    return gc, wc


def colour_class(v, gc, wc):
    if v is None:
        return "white"
    if gc is not None and v >= gc:
        return "green"
    if wc is not None and v >= wc:
        return "weak"
    return "white"


def read_plate(rgb, reading, light, P):
    """The plate.read stage. Every colony the reader read is measured (radius, green against its agar);
    with boxes, a spot finder is set on the boxes and counts the dish outside them. Returns
    (colonies, record): colonies in the photo's pixels with source 'eye' or 'finder'."""
    lum = (rgb[..., 0] + rgb[..., 1]) / 2
    h, w = lum.shape
    rmax = max(8.0, max(h, w) / 40)
    cols = []
    for c in reading["colonies"]:
        x, y = float(c["x"]), float(c["y"])
        m = None if c.get("r") else colony_measure(rgb, x, y, rmax)
        if c.get("r"):
            r = float(c["r"])
        elif m:
            x, y, r = m[0], m[1], m[2]
        else:
            r = None                                       # not measurable: given its phenotype's median below
        cols.append({"x": round(x, 1), "y": round(y, 1), "x_read": c["x"], "y_read": c["y"], "radius": None if r is None else round(r, 1),
                     "radius_from": "reading" if c.get("r") else (m[3] if m else "median of its phenotype"), "class": c["c"],
                     "phenotype": READ_PHENOTYPE[c["c"]], "source": "eye", "sure": c.get("sure", True),
                     "note": c.get("note", "")})
    # a colony too faint or too crowded to outline gets the median size of its phenotype on this plate
    for c in cols:
        if c["radius"] is None:
            same = [o["radius"] for o in cols if o["radius"] is not None and o["class"] == c["class"]]
            alls = [o["radius"] for o in cols if o["radius"] is not None]
            c["radius"] = round(float(np.median(same or alls)) if (same or alls) else
                                colony_radius(lum, c["x"], c["y"], rmax), 1)
            if not (same or alls):
                c["radius_from"] = "half height"
        c["green_vs_agar"] = green_vs_agar(rgb, c["x"], c["y"], c["radius"])
        c["features"] = colony_features(rgb, c["x"], c["y"], c["radius"])
    gc, wc = colour_cuts(cols)
    for c in cols:
        v = c["green_vs_agar"]
        if c["class"] in ("green", "weak", "white") and v is not None and gc is not None:
            m = colour_class(v, gc, wc)
            if wc is None and c["class"] == "weak":
                continue
            if m != c["class"]:
                c["flag"] = "read %s, but its green against the agar (%.3f) reads %s (green from %.3f%s)" % (
                    c["class"], v, m, gc, "" if wc is None else ", weak from %.3f" % wc)
    rec = {"read_by_eye": len(cols), "green_cut": gc, "weak_cut": wc, "boxes": reading["boxes"], "calibration": None}
    if not reading["boxes"] and not reading.get("find"):
        return cols, rec
    # the reader gives the dish: on five crowded pP6 plates (2026-12-12) the dish finder put it on the
    # bench or the lid rim on three, and the spot finder then counted glints by the hundred
    dish = reading.get("dish")
    if not dish or len(dish) != 3:
        raise Refused("plate.read: a reading with boxes or find needs the dish as read off the grid: \"dish\": [cx, cy, r], "
                      "r to the inner edge of the rim")
    boxes = [tuple(int(round(v)) for v in b[:4]) for b in reading["boxes"]]
    inbox = lambda x, y: any(x0 <= x < x1 and y0 <= y < y1 for x0, y0, x1, y1 in boxes)
    small = [c for c in cols if (inbox(c["x"], c["y"]) or not boxes) and c["class"] not in ("green", "contamination")]
    radii = [c["radius"] for c in small] or [c["radius"] for c in cols]
    pats = phenotype_patterns(cols, P) if P["READ_PATTERNS"] else {}
    scales = read_scales(radii, P)
    r = float(np.median(radii))
    yy, xx = np.mgrid[0:h, 0:w]
    ok = np.hypot(xx - dish[0], yy - dish[1]) < P["READ_RIM"] * dish[2]
    for g in reading["ignore"] + [c["zone"] for c in reading["conditions"] if c["zone"] != "whole" and not c["count"]]:
        ok[int(g[1]):int(g[3]), int(g[0]):int(g[2])] = False
    for e in reading["exclude"]:
        ok &= np.hypot(xx - e["x"], yy - e["y"]) > e.get("r", 2 * r)
    rg = float(np.median([c["radius"] for c in cols if c["class"] == "green"] or [r]))
    for c in cols:
        if c["class"] == "green" or not inbox(c["x"], c["y"]):
            big = max(c["radius"], rg) if c["class"] == "green" else c["radius"]
            ok &= np.hypot(xx - c["x"], yy - c["y"]) > P["READ_CLEAR_RADII"] * big
    truth = [[(c["x"], c["y"]) for c in cols if c["class"] != "green" and x0 <= c["x"] < x1 and y0 <= c["y"] < y1]
             for x0, y0, x1, y1 in boxes]
    xs, ys, zs, rs = spots(lum, ok, scales, P)
    feats = [colony_features(rgb, x, y, rr) for x, y, rr in zip(xs.tolist(), ys.tolist(), rs.tolist())]
    match = [match_pattern(rr, f, pats) for rr, f in zip(rs.tolist(), feats)] if pats else [True] * len(xs)
    keep = np.array([m is not None for m in match], dtype=bool)
    unmatched = int((~keep).sum())
    negs = [e for e in reading["exclude"] if e.get("example", True)]
    ntest, n_neg = not_colony_filter(cols, negs, rgb, P) if P["READ_NOT_COLONY"] else (None, 0)
    rejected = 0
    if ntest is not None:
        for i, (rr, f) in enumerate(zip(rs.tolist(), feats)):
            if keep[i] and not ntest(rr, f):
                keep[i] = False
                rejected += 1
    inked = 0
    if P["READ_INK"]:
        for i, (x, y, rr) in enumerate(zip(xs.tolist(), ys.tolist(), rs.tolist())):
            R = int(round(P["READ_INK_RADII"] * max(rr, 2.0)))
            win = lum[max(0, int(y) - R):int(y) + R + 1, max(0, int(x) - R):int(x) + R + 1]
            if keep[i] and win.size and np.percentile(win, 3) < P["READ_INK_FRAC"] * np.median(win):
                keep[i] = False
                inked += 1
    S = (xs[keep], ys[keep], zs[keep], rs[keep])
    feats = [f for f, k in zip(feats, keep) if k]
    match = [m for m, k in zip(match, keep) if k]
    if boxes:
        cal = calibrate(S, boxes, truth, P)
        if cal is None:
            return cols, rec
        t, found, extra, missed, table = cal
    else:
        # no boxes: the examples set the threshold. Each example (not green) is paired to its spot; the
        # faintest paired example, times READ_EXAMPLE_Z_FRAC, is the floor
        ex = [(c["x"], c["y"]) for c in cols if c["class"] not in ("green", "contamination")]
        sx, sy, sz, sr = spots(lum, np.ones_like(ok), scales, P)
        zex = []
        for x, y in ex:
            d = np.hypot(sx - x, sy - y)
            j = int(np.argmin(d)) if len(d) else -1
            if j >= 0 and d[j] <= P["READ_MATCH_RADII"] * sr[j]:
                zex.append(float(sz[j]))
        if not zex:
            return cols, rec
        t = P["READ_EXAMPLE_Z_FRAC"] * min(zex)
        found, extra, missed, table = len(zex), None, len(ex) - len(zex), []
    xs, ys, zs, rs = S
    out = (zs > t - 1e-9) & ~np.array([inbox(x, y) for x, y in zip(xs, ys)], dtype=bool)   # boxes: from the reading
    for i in np.nonzero(out)[0].tolist():
        x, y, rr, f = float(xs[i]), float(ys[i]), float(rs[i]), feats[i]
        m = colony_measure(rgb, x, y, rmax, near=max(2, int(rr)))
        if m and m[2] <= 2.5 * rr:                         # the finder's scale is coarse: measure the colony
            rr = m[2]
        v = None if f is None else f[0]
        cls = match[i] if isinstance(match[i], str) else colour_class(v, gc, wc)
        c = {"x": x, "y": y, "radius": round(rr, 1), "class": cls, "phenotype": READ_PHENOTYPE[cls],
             "source": "finder", "green_vs_agar": v, "features": f}
        if cls == "green":
            c["flag"] = "a spot the finder calls green: look at it; greens are read by eye"
        cols.append(c)
    n_box = sum(len(T) for T in truth)
    rec["calibration"] = {"colony_radius_px": round(r, 1), "scales_px": [round(v, 1) for v in scales],
                          "spot_threshold_z": round(t, 3),
                          "boxes_read": n_box, "found": found, "extra": extra, "missed": missed,
                          "dish": [round(v, 1) for v in dish], "rim": P["READ_RIM"],
                          "finder_spots": int(out.sum()), "patterns": pats, "spots_matching_no_pattern": unmatched,
                          "not_colony_examples": n_neg, "candidates_like_not_colony": rejected,
                          "spots_beside_ink": inked,
                          "mode": "boxes" if boxes else "examples", "tried": table}
    return cols, rec


def read_counts(cols):
    c = {}
    for k in READ_CLASSES:
        c[READ_PHENOTYPE[k]] = sum(1 for x in cols if x["class"] == k)
    return c


def draw_read(im, cols, reading, rec, with_key=True):
    """A COPY of the photo: the reader's colonies as solid rings by class, the finder's as thin rings in a
    light tint, excluded spots dashed, boxes outlined, the plate's writing boxed, and a key."""
    im = im.copy()
    d = ImageDraw.Draw(im)
    lw = max(2, max(im.size) // 500)
    for b in reading.get("boxes", []):
        d.rectangle(b[:4], outline=(255, 255, 255), width=lw)
    for e in reading.get("exclude", []):
        ring(d, e["x"], e["y"], e.get("r", 10), (255, 210, 0), lw, dashed=True)
    for t in reading.get("text", []):
        d.rectangle(t["box"][:4], outline=(0, 220, 255), width=max(1, lw // 2))
    _draw_conditions(d, reading, lambda x: x, lambda y: y, lw, max(12, im.size[0] // 70))
    if rec.get("calibration"):
        cx, cy, R = rec["calibration"]["dish"]
        ring(d, cx, cy, R * rec["calibration"]["rim"], (150, 150, 150), 1, dashed=True)
    # Chris 2026-12-12: show the extrapolated colonies "in a light shade of purple than the ones you
    # actually counted": a colony the finder found is drawn in a light tint of its class's colour
    light = lambda rgb_: tuple(int(v + (255 - v) * 0.6) for v in rgb_)
    for c in cols:
        rr = max(5, c["radius"] * 1.6)
        eye = c["source"] == "eye"
        ring(d, c["x"], c["y"], rr, READ_COLOURS[c["class"]] if eye else light(READ_COLOURS[c["class"]]),
             lw if eye else max(1, lw // 2), dashed=not c.get("sure", True))
    found = {c["class"] for c in cols if c["source"] == "finder"}
    seen = {c["class"] for c in cols if c["source"] == "eye"}
    key = [(READ_COLOURS[k], k + ", read by eye") for k in READ_CLASSES if k in seen] + \
          [(light(READ_COLOURS[k]), k + ", found by the tool from the read ones") for k in READ_CLASSES if k in found] + \
          ([((255, 210, 0), "not a colony (reader's note)")] if reading.get("exclude") else []) + \
          ([((255, 255, 255), "box read in full: every colony in it read by eye")] if reading.get("boxes") else []) + \
          ([((150, 150, 150), "edge of the area the finder counts")] if rec.get("calibration") else []) + \
          ([((0, 220, 255), "writing on the plate, read by eye")] if reading.get("text") else []) + \
          [(COND_COLOURS[k], "zone: " + k.replace("_", " ") + ("" if CONDITIONS[k][1] else ", not counted"))
           for k in CONDITIONS if any(c["kind"] == k and c["zone"] != "whole" for c in reading.get("conditions", []))]
    if not with_key:
        return im, key
    fs = max(12, im.size[0] // 60)
    try:
        font = ImageFont.load_default(size=fs)
    except TypeError:
        font = ImageFont.load_default()
    line = int(fs * 1.5)
    d.rectangle([0, 0, fs * 24, line * len(key) + fs // 2], fill=(0, 0, 0))
    for i, (rgb_, t) in enumerate(key):
        ring(d, fs, fs // 2 + line * i + line // 2, fs // 2, rgb_, 3)
        d.text((2 * fs, fs // 2 + line * i + line // 2), t, fill=(255, 255, 255), font=font, anchor="lm")
    return im


def _draw_conditions(d, reading, X, Y, lw, fs):
    """Each condition with a zone: its box dashed in the condition's colour, its kind written at its corner."""
    try:
        fnt = ImageFont.load_default(size=fs)
    except TypeError:
        fnt = ImageFont.load_default()
    for c in reading.get("conditions", []):
        if c["zone"] == "whole":
            continue
        x0, y0, x1, y1 = X(c["zone"][0]), Y(c["zone"][1]), X(c["zone"][2]), Y(c["zone"][3])
        col = COND_COLOURS[c["kind"]]
        step = 14
        for a_, b_ in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
            n = max(1, int(math.hypot(b_[0] - a_[0], b_[1] - a_[1]) // step))
            for i in range(0, n, 2):
                p = (a_[0] + (b_[0] - a_[0]) * i / n, a_[1] + (b_[1] - a_[1]) * i / n)
                q = (a_[0] + (b_[0] - a_[0]) * min(n, i + 1) / n, a_[1] + (b_[1] - a_[1]) * min(n, i + 1) / n)
                d.line([p, q], fill=col, width=lw)
        d.text((x0 + 4, y0 + 3), c["kind"].replace("_", " "), fill=col, font=fnt, stroke_width=2, stroke_fill=(0, 0, 0))


def condition_lines(reading):
    """The reader's comments on the plate, one line each: kind, where, and the note."""
    out = []
    for c in reading.get("conditions", []):
        where = "whole plate" if c["zone"] == "whole" else "zone outlined"
        line = "%s (%s%s)" % (c["kind"].replace("_", " "), where, "" if c["count"] else ", not counted")
        if c.get("note"):
            line += ": " + c["note"]
        out.append(line)
    if reading.get("examined"):
        seen = {c["kind"] for c in reading.get("conditions", [])}
        none = [k.replace("_", " ") for k in CONDITIONS if k not in seen and k != "other"]
        if none:
            out.append("looked for and not seen: " + ", ".join(none))
    return out


IDEAL_FILL = {"green": (60, 235, 60), "weak": (255, 170, 40), "white": (240, 232, 205), "satellite": (120, 185, 255),
              "contamination": (230, 50, 50)}


def plate_dish(reading, cols, rgb, light, P):
    """The dish (cx, cy, r) in photo pixels: the reader's, else found, else round the colonies."""
    if reading.get("dish"):
        return tuple(float(v) for v in reading["dish"])
    found = dish_full(rgb, light, dict(P, PLATE_FIT="circle"))
    if found:
        return found
    xs, ys = [c["x"] for c in cols], [c["y"] for c in cols]
    return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(max(xs) - min(xs), max(ys) - min(ys)) / 2 * 1.15)


def draw_ideal_plate(cols, reading, dish, side=900):
    """The plate drawn from the reading alone: the dish a circle, each colony a disc of its measured size
    in its phenotype's colour at its place (colonies the finder found a little paler), and the writing
    where it sits on the plate. Reflections, glints, ink and boxes are not drawn: they are not the plate."""
    cx, cy, R = dish
    M = 40
    k = (side - 2 * M) / (2 * R)
    X = lambda x: M + (x - cx + R) * k                     # noqa: E731
    Y = lambda y: M + (y - cy + R) * k                     # noqa: E731
    im = Image.new("RGB", (side, side), (30, 30, 34))
    d = ImageDraw.Draw(im, "RGBA")
    d.ellipse([X(cx - R), Y(cy - R), X(cx + R), Y(cy + R)], fill=(78, 72, 52, 255), outline=(170, 160, 120), width=3)
    for c in sorted(cols, key=lambda c: c["class"] == "green"):
        r = max(2.0, c["radius"] * k)
        col = IDEAL_FILL[c["class"]]
        a = 255 if c["source"] == "eye" else 175
        d.ellipse([X(c["x"]) - r, Y(c["y"]) - r, X(c["x"]) + r, Y(c["y"]) + r], fill=col + (a,))
    try:
        fnt = ImageFont.load_default(size=max(14, side // 34))
    except TypeError:
        fnt = ImageFont.load_default()
    for c in reading.get("conditions", []):
        if c["zone"] != "whole":
            col = COND_COLOURS[c["kind"]]
            d.rectangle([X(c["zone"][0]), Y(c["zone"][1]), X(c["zone"][2]), Y(c["zone"][3])], fill=col + (45,))
    _draw_conditions(d, reading, X, Y, 2, max(13, side // 50))
    for t in reading.get("text", []):
        x0, y0, x1, y1 = t["box"][:4]
        d.text(((X(x0) + X(x1)) / 2, (Y(y0) + Y(y1)) / 2), t["text"], fill=(0, 220, 255), font=fnt, anchor="mm",
               stroke_width=2, stroke_fill=(30, 30, 34))
    return im


def draw_plate_pair(im, cols, reading, rec, dish, counts, title=None, side=900):
    """Two panels, as for gels: left the photo cropped to the dish and marked up, right the plate
    idealized from the reading; the counts above, the key below."""
    marked, key = draw_read(im, cols, reading, rec, with_key=False)
    cx, cy, R = dish
    boxes = [t["box"] for t in reading.get("text", [])]
    x0 = min([cx - R * 1.06] + [b[0] for b in boxes]); x1 = max([cx + R * 1.06] + [b[2] for b in boxes])
    y0 = min([cy - R * 1.06] + [b[1] for b in boxes]); y1 = max([cy + R * 1.06] + [b[3] for b in boxes])
    S = max(x1 - x0, y1 - y0)
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    crop = Image.new("RGB", (int(S), int(S)), (0, 0, 0))
    crop.paste(marked.crop((int(mx - S / 2), int(my - S / 2), int(mx + S / 2), int(my + S / 2))), (0, 0))
    left = crop.resize((side, side), Image.LANCZOS)
    # the ideal plate at the same scale and framing as the crop
    k = side / S
    ideal = draw_ideal_plate(cols, reading, (cx, cy, R), side=int(round(2 * R * k)) + 80)
    right = Image.new("RGB", (side, side), (30, 30, 34))
    right.paste(ideal, (int(round((cx - R - (mx - S / 2)) * k)) - 40, int(round((cy - R - (my - S / 2)) * k)) - 40))
    try:
        f1, f2 = ImageFont.load_default(size=24), ImageFont.load_default(size=17)
    except TypeError:
        f1 = f2 = ImageFont.load_default()
    head = 92
    rows = (len(key) + 1) // 2
    comments = condition_lines(reading) or ["no conditions noted"]
    foot = 30 * rows + 20 + 40 + 26 * len(comments)
    KW = 330                                               # the idealized plate's key: one example of each phenotype
    out = Image.new("RGB", (2 * side + 30 + KW, side + head + foot), (18, 18, 20))
    out.paste(left, (0, head))
    out.paste(right, (side + 30, head))
    d = ImageDraw.Draw(out, "RGBA")
    kx, ky = 2 * side + 46, head + 40
    d.text((kx, ky - 30), "phenotypes on this plate", fill=(170, 170, 170), font=f2)
    for k_ in ("green", "weak", "white", "satellite", "contamination"):
        mine = [c for c in cols if c["class"] == k_]
        if not mine:
            continue
        n_eye = sum(1 for c in mine if c["source"] == "eye")
        r = max(5.0, min(40.0, float(np.median([c["radius"] for c in mine])) * k))
        rowh = max(2 * r + 18, 64)
        cyk = ky + rowh / 2
        col = IDEAL_FILL[k_]
        d.ellipse([kx + 40 - r, cyk - r, kx + 40 + r, cyk + r], fill=col + (255,))
        if n_eye < len(mine):                              # the finder's colonies: the paler disc beside it
            d.ellipse([kx + 40 + r + 8, cyk - r, kx + 40 + 3 * r + 8, cyk + r], fill=col + (175,))
        tx = kx + 40 + (3 * r + 22 if n_eye < len(mine) else r + 14)
        d.text((tx, cyk - 10), "%s  %d" % (k_, len(mine)), fill=(255, 255, 255), font=f1, anchor="lm")
        subs = ["read by eye"] if n_eye == len(mine) else ["%d read by eye (solid)" % n_eye,
                                                          "%d found by the tool (pale)" % (len(mine) - n_eye)]
        rads = sorted(c["radius"] for c in mine)
        subs.append("mean radius %.1f px%s" % (float(np.mean(rads)), "" if len(rads) < 2 else
                                                  " (%.0f to %.0f)" % (rads[0], rads[-1])))
        for j, sub in enumerate(subs):
            d.text((tx, cyk + 16 + 22 * j), sub, fill=(190, 190, 190), font=f2, anchor="lm")
        ky += rowh + 10 + 22 * (len(subs) - 1)
    text = " / ".join(t["text"] for t in reading.get("text", []))
    d.text((14, 12), title or (text or "plate"), fill=(255, 255, 255), font=f1)
    cal = rec.get("calibration")
    parts = []
    for k_ in ("green", "weak", "white", "satellite", "contamination"):
        n_eye = sum(1 for c in cols if c["class"] == k_ and c["source"] == "eye")
        n_f = sum(1 for c in cols if c["class"] == k_ and c["source"] == "finder")
        if n_eye + n_f:
            parts.append("%s %d" % (k_, n_eye + n_f) + (" (%d read, %d found)" % (n_eye, n_f) if n_f else ""))
    line2 = ";  ".join(parts)
    if cal:
        line2 += ";  finder on the boxes: %d found, %d extra, %d missed of %d" % (
            cal["found"], cal["extra"] or 0, cal["missed"], cal["boxes_read"])
    d.text((14, 50), line2, fill=(220, 220, 220), font=f2)
    d.text((side + 44, head + 8), "idealized from the reading", fill=(170, 170, 170), font=f2)
    d.text((14, head + 8), "photo, cropped and marked", fill=(255, 255, 255), font=f2, stroke_width=2, stroke_fill=(0, 0, 0))
    for i, (rgb_, t) in enumerate(key):
        x = 20 + (i % 2) * (side + 30)
        y = head + side + 18 + 30 * (i // 2)
        ring(d, x + 8, y + 10, 8, rgb_, 3)
        d.text((x + 26, y + 10), t, fill=(235, 235, 235), font=f2, anchor="lm")
    y = head + side + 18 + 30 * rows + 12
    d.text((20, y), "the plate, as examined:", fill=(255, 255, 255), font=f2)
    for i, line in enumerate(comments):
        d.text((40, y + 28 + 26 * i), line, fill=(220, 220, 220), font=f2)
    return out

