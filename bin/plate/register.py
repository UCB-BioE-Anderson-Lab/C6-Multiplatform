#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Register a white-light plate photo onto its blue-light photo (c11 plate.register).

    bin/plate/register.py WHITE_BLOBS.json BLUE_BLOBS.json --out DIR [--params P] [--json]

Takes plate.detect's output for each photo. Searches rotations of +/- REG_ROT_DEG (1-degree steps)
and shifts of +/- REG_SHIFT_RADII (steps of REG_STEP_RADII), in plate-normalised coordinates, for
the one that lands the most round, not-oversize white-light colonies within REG_MATCH_RADII of a
blue-light spot. Writes registration.json: rotation_deg, shift_radii, matched, and how many points
it had on each side. plate.rotate --registration turns the white photo by it.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("white")
    ap.add_argument("blue")
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, "plate.register", [a.white, a.blue])
    w, b = _cli.read_json(a.white), _cli.read_json(a.blue)
    rnd = pk.registrable(w["blobs"], P)
    deg, dx, dy, n = pk.register(rnd, w["plate"], b["blobs"], b["plate"], P)
    reg = {"rotation_deg": deg, "shift_radii": [round(dx, 2), round(dy, 2)], "matched": n}
    d = {"white": os.path.abspath(a.white), "blue": os.path.abspath(a.blue), "registration": reg,
         "white_points": len(rnd), "blue_points": len(b["blobs"])}
    o = _cli.write_json(a.out, "registration.json", d)
    return _cli.finish(a, "register.py", "register", P, preset, [], dict(d, file=o), [a.white, a.blue])


if __name__ == "__main__":
    sys.exit(main())
