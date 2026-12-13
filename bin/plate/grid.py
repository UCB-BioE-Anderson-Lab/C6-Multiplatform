#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""A region of a plate photo enlarged under a faint grid in the photo's own pixels, for reading colonies
by eye (c11 plate.grid).

    bin/plate/grid.py PHOTO --out DIR [--region X0,Y0,X1,Y1] [--step N] [--stretch] [--ruler]
                      [--read READING] [--json]

Chris 2026-12-12: "put a grid over the image and then label things you see". The grid is a ruler: thin
see-through lines every --step pixels of the photo, their numbers in the margins and never on the plate,
so a reader who sees a colony reads its centre off the lines. Read the whole photo first (where the dish,
ink, glare and lid reflections are, and how crowded it is), then regions enlarged until one step is about
a colony's size (10 to 25 px), writing a reading for plate.read:

    {"light": "blue",
     "colonies": [{"x": 403, "y": 262, "c": "green", "sure": true, "note": "round, smooth edge"}, ...],
     "exclude":  [{"x": 405, "y": 292, "r": 24, "why": "lid reflection of the colony above"}],
     "ignore":   [[380, 860, 860, 985, "ink"]],
     "boxes":    [[180, 280, 330, 430]],
     "dish":     [567, 552, 452],
     "text":     [{"box": [390, 860, 810, 960], "text": "Pst (w/ lig)"}],
     "conditions": [{"kind": "fog", "zone": [700, 800, 1050, 1200], "note": "condensation, 3 to 6 o'clock"},
                    {"kind": "blur", "zone": "whole", "note": "slightly soft"}]}

c is one of green, weak, white, satellite, contamination. Each "exclude" entry is also an example of what
is not a colony (lid reflection, glint, ink, droplet): plate.read drops spots that look more like those
than like any colony read. Five well chosen ones do the work of drawing ignore boxes (plate 238). "boxes" are regions in which EVERY colony was
read: on a crowded plate read a few boxes and plate.read counts the rest. "dish" is the agar's centre
and radius as read off the grid (to the rim's inner edge); plate.read needs it whenever there are boxes.
"text" is what is written on the plate, each with its box: read it, it names the plate ("title", optional, names
it instead, for a plate with no writing). "conditions" are
the reader's comments on the plate as examined, each a kind with a zone (a box, or "whole") and a note:
fog (lid condensation), blur, streak (smeared colonies: outline the zone of streakiness), contamination,
satellites, overgrown, dried_out, bubbles, other. Colonies in a fog, streak, contamination, overgrown or
bubbles zone are not counted by the finder unless the condition says "count": true. Note every one you
see, and set "examined": true once you have looked for all of them: the picture then lists those not seen. --read draws a reading back on
the picture to check it: rings by class, exclusions dashed, boxes outlined. The drawing is the gel
grid's (bin/gel/grid.py draw), so plates and gels are read the same way.

Writes grid_<photo>.png.
"""
import importlib.util
import json
import os
import sys

from PIL import Image, ImageDraw, ImageOps

HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
import _cli  # noqa: E402
import platekit as pk  # noqa: E402

_spec = importlib.util.spec_from_file_location("gel_grid", os.path.join(HERE, "..", "gel", "grid.py"))
gel_grid = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gel_grid)

TOOL = "plate.grid"


def overlay_reading(im, reading):
    """A copy of the photo with the reading drawn on it, before the grid is laid over."""
    im = im.copy()
    d = ImageDraw.Draw(im)
    lw = max(2, max(im.size) // 600)
    for b in reading.get("boxes", []):
        d.rectangle(b[:4], outline=(255, 255, 255), width=lw)
    for e in reading.get("exclude", []):
        pk.ring(d, e["x"], e["y"], e.get("r", 10), (255, 210, 0), lw, dashed=True)
    for c in reading["colonies"]:
        r = c.get("r") or max(6, max(im.size) / 250)
        pk.ring(d, c["x"], c["y"], r, pk.READ_COLOURS[c["c"]], lw, dashed=not c.get("sure", True))
    return im


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    ap.add_argument("--region", help="X0,Y0,X1,Y1 in the photo's pixels")
    ap.add_argument("--step", type=int, help="grid spacing, photo pixels")
    ap.add_argument("--stretch", action="store_true", help="spread the brightness, for faint colonies")
    ap.add_argument("--ruler", action="store_true", help="rulers in the margins, a tick per pixel")
    ap.add_argument("--read", help="a reading (JSON) to draw back")
    a = ap.parse_args(argv)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    pk.guard_out(a.out, [a.photo], TOOL)
    region = None
    if a.region:
        try:
            region = tuple(int(float(v)) for v in a.region.split(","))
            assert len(region) == 4
        except (ValueError, AssertionError):
            raise SystemExit("%s: --region is X0,Y0,X1,Y1, got %r" % (TOOL, a.region))
    with Image.open(a.photo) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    if a.read:
        im = overlay_reading(im, pk.read_reading(a.read, TOOL))
    try:
        pic, box, step = gel_grid.draw(im, region, a.step, a.stretch, None, a.ruler)
    except SystemExit as e:
        raise SystemExit(str(e).replace("gel.grid", TOOL))
    p = os.path.join(a.out, "grid_%s.png" % _cli.stem(a.photo))
    pic.save(p)
    res = {"file": p, "photo_size": list(im.size), "region": list(box), "step": step}
    print(json.dumps(res, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in res.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
