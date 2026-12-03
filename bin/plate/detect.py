#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Detect colonies on one plate photo, splitting touching ones (c11 plate.detect).

    bin/plate/detect.py PHOTO --out DIR [--light blue|white] [--params P] [--set SPLIT_MIN_DIST_RADII=0.02] [--json]

find + flatten, then every 4-connected spot above BLOB_Z_BLUE / BLOB_Z_WHITE noise units inside the
RIM disc and at least the minimum colony area (MIN_AREA_FRAC of the plate radius). With
SPLIT_MIN_DIST_RADII > 0, a blob larger than SPLIT_MIN_AREA_X_MEDIAN median areas is split by
watershed on its distance transform, seeded at peaks that far apart; its pieces carry split_from.
Writes blobs_<photo>.json (lighting, plate, noise, edge sharpness, every blob: x, y, area, radius,
roundness, peak z) and z_<photo>.npy, which plate.classify reads for a blue-light photo.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, "plate.detect", [a.photo])
    rgb, im, light = _cli.open_photo(a.photo, P, a.light)
    r = pk.per_photo(rgb, light, P)
    if r["plate"] is None:
        raise SystemExit("plate.detect: no plate found in %s" % a.photo)
    s = _cli.stem(a.photo)
    zp = os.path.join(a.out, "z_%s.npy" % s)
    np.save(zp, r["z"].astype(np.float32))
    d = {"photo": os.path.abspath(a.photo), "lighting": light, "plate": list(r["plate"]), "noise": r["noise"],
         "edge_sharpness": pk.sharpness(r["signal"], r["blobs"], r["k"], P), "z": zp, "blobs": r["blobs"],
         "split": sum(1 for b in r["blobs"] if "split_from" in b)}
    o = _cli.write_json(a.out, "blobs_%s.json" % s, d)
    return _cli.finish(a, "detect.py", "detect", P, preset, [a.photo],
                       {"lighting": light, "blobs": len(r["blobs"]), "split_pieces": d["split"], "file": o})


if __name__ == "__main__":
    sys.exit(main())
