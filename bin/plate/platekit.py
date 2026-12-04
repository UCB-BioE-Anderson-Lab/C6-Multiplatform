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
