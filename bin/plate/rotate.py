#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Turn a copy of a plate photo by a given angle, about the dish centre (c11 plate.rotate).

    bin/plate/rotate.py PHOTO --deg D --out DIR [--registration registration.json] [--json]

Writes rotate_<photo>.png: an upright, working-size copy turned counter-clockwise by D degrees about
the dish centre (found as plate.find finds it). --registration takes plate.register's output and
turns the white-light photo by its rotation, so the two photos can be compared side by side; --deg
is then not needed. The photo is never written.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    ap.add_argument("--deg", type=float)
    ap.add_argument("--registration")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    if (a.deg is None) == (a.registration is None):
        raise SystemExit("plate.rotate: give exactly one of --deg or --registration")
    P, preset = _cli.start(a, "plate.rotate", [a.photo])
    deg = a.deg if a.deg is not None else -float(_cli.read_json(a.registration)["registration"]["rotation_deg"])
    rgb, im, light = _cli.open_photo(a.photo, P, a.light)
    pl = pk.find_plate(pk.signals(rgb, light)[0], P)
    centre = (pl[0], pl[1]) if pl else None
    o = os.path.join(a.out, "rotate_%s.png" % _cli.stem(a.photo))
    pk.rotate(im, deg, centre).save(o)
    return _cli.finish(a, "rotate.py", "rotate", P, preset, [a.photo],
                       {"rotated": o, "deg": deg, "about": centre},
                       [a.registration] if a.registration else [])


if __name__ == "__main__":
    sys.exit(main())
