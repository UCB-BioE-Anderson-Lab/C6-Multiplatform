#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Call each colony's phenotype from its fluorescence: green, intermediate, white (c11 plate.classify).

    bin/plate/classify.py [--white WHITE_BLOBS.json] [--blue BLUE_BLOBS.json] --out DIR [--params P] [--json]

Takes plate.detect's output for each photo (either may be missing). Registers white onto blue as
plate.register does, then reads the blue-light z map in a window of FLUOR_WINDOW_X_RADIUS colony radii
at each white-light colony: green at z >= HI, white below LO, intermediate between. White-light
blobs below ROUND or larger than OVERSIZE_X_MEDIAN median areas are 'unresolved' and not counted; a
blue spot >= HI with no white-light colony is a green colony seen only under blue light (phenotype
green, blue_only true) and counts green. Blue alone counts
only fluorescent colonies, and says so. Writes colonies.json, phenotype_table.tsv and classify.json
(registration, the plate, flags) which plate.quality reads.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def side(path):
    if not path:
        return None, None
    d = _cli.read_json(path)
    d["plate"] = tuple(d["plate"]) if d["plate"] else None
    if d.get("z") and os.path.isfile(d["z"]):
        d["z"] = np.load(d["z"])
    return d, os.path.basename(d["photo"])


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("--white")
    ap.add_argument("--blue")
    a = ap.parse_args(argv)
    if not (a.white or a.blue):
        raise SystemExit("plate.classify: give --white, --blue, or both")
    P, preset = _cli.start(a, "plate.classify", [p for p in (a.white, a.blue) if p])
    w, wname = side(a.white)
    b, bname = side(a.blue)
    if b is not None and not isinstance(b.get("z"), np.ndarray):
        raise SystemExit("plate.classify: the blue-light z map named in %s is missing" % a.blue)
    colonies, reg, rnd, flags = pk.classify(w, b, P, wname, bname)
    cnt = pk.counts(colonies)
    _cli.write_json(a.out, "colonies.json", colonies)
    with open(os.path.join(a.out, "phenotype_table.tsv"), "w") as f:
        f.write("phenotype\tcount\n" + "".join("%s\t%d\n" % kv for kv in cnt.items()))
    metrics = {n: {"lighting": d["lighting"], "edge_sharpness": d.get("edge_sharpness"),
                   "plate_radius_px": round(d["plate"][2], 1), "noise": round(d["noise"], 2)}
               for d, n in ((w, wname), (b, bname)) if d and d["plate"]}
    _cli.write_json(a.out, "classify.json", {"registration": reg, "white_photo": wname, "blue_photo": bname,
                                             "white_plate": list(w["plate"]) if w else None,
                                             "registered_points": len(rnd), "blue_points": len(b["blobs"]) if b else 0,
                                             "flags": flags, "metrics": metrics, "counts": cnt})
    return _cli.finish(a, "classify.py", "classify", P, preset, [], {"counts": cnt, "registration": reg, "flags": flags},
                       [p for p in (a.white, a.blue) if p])


if __name__ == "__main__":
    sys.exit(main())
