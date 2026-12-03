#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Is this plate interpretable? The quality checks on a classified plate (c11 plate.quality).

    bin/plate/quality.py CLASSIFY_DIR --out DIR [--params P] [--json]

Reads plate.classify's colonies.json and classify.json. Flags: no colonies; blurry (colony-edge
sharpness below SHARP); satellites (colonies under SATELLITE_RADIUS_FRAC of the median radius within
SATELLITE_NEAR_RADII radii of a large one); possible contamination (unresolved blobs: glare, ink and
condensation look the same to it, so the photo decides); not distinguishable (colony area over
COVERAGE_MAX of the analysed disc); photos did not register (fewer than REG_MIN_MATCH_FRAC matched).
'Dried out' is not measured and says so. Writes quality.json with the quality line: '- Plate is
interpretable', or one '- <defect>' line per defect.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("classified")
    a = ap.parse_args(argv)
    cj, colj = os.path.join(a.classified, "classify.json"), os.path.join(a.classified, "colonies.json")
    P, preset = _cli.start(a, "plate.quality", [cj, colj])
    c, colonies = _cli.read_json(cj), _cli.read_json(colj)
    q = pk.quality(colonies, c["counts"], c["metrics"], P, c["white_photo"], c["white_plate"], c["registration"],
                   c["blue_points"], c["registered_points"], c["flags"])
    _cli.write_json(a.out, "quality.json", q)
    if not a.json:
        print(q["line"])
    return _cli.finish(a, "quality.py", "quality", P, preset, [], {"interpretable": q["interpretable"],
                                                                     "flags": q["flags"]}, [cj])


if __name__ == "__main__":
    sys.exit(main())
