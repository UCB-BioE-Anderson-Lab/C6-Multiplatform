#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Find the dish in a plate photo, and cut a copy to it (c11 plate.find).

    bin/plate/find.py PHOTO... --out DIR [--light blue|white] [--set PLATE_FIT=circle] [--json]

Per photo, NEW files under --out: plate_<photo>.json (lighting, centre and radius in working pixels,
the working size), crop_<photo>.png (an upright copy cut to the dish plus CROP_MARGIN_FRAC) and
mask_<photo>.png (white = the RIM fraction of the dish that analysis reads). PLATE_FIT=bbox takes
the bounding box of the largest above-Otsu component; =circle fits a circle to its rim.
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photos", nargs="+")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, "plate.find", a.photos)
    res = {}
    for p in a.photos:
        rgb, im, light = _cli.open_photo(p, P, a.light)
        pl = pk.find_plate(pk.signals(rgb, light)[0], P)
        s = _cli.stem(p)
        if pl is None:
            res[os.path.basename(p)] = {"lighting": light, "plate": None, "error": "no plate found"}
            continue
        c, b = pk.crop(im, pl, P)
        c.save(os.path.join(a.out, "crop_%s.png" % s))
        Image.fromarray((pk.disc(rgb.shape[:2], pl, P["RIM"]) * 255).astype(np.uint8)).save(
            os.path.join(a.out, "mask_%s.png" % s))
        d = {"photo": os.path.abspath(p), "lighting": light, "work_size": list(im.size),
             "plate": {"cx": round(pl[0], 1), "cy": round(pl[1], 1), "r": round(pl[2], 1)},
             "crop_box": list(b), "fit": P["PLATE_FIT"]}
        _cli.write_json(a.out, "plate_%s.json" % s, d)
        res[os.path.basename(p)] = d
    return _cli.finish(a, "find.py", "find", P, preset, a.photos, {"plates": res})


if __name__ == "__main__":
    sys.exit(main())
