#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Edge map of a plate photo, and how sharp its colony edges are (c11 plate.edges).

    bin/plate/edges.py PHOTO --out DIR [--light blue|white] [--set EDGE_METHOD=sobel|canny] [--json]

EDGE_METHOD 'sobel' draws the gradient magnitude of the colony signal inside the dish; 'canny'
(scikit-image, EDGE_SIGMA) draws thin edges. Writes edges_<photo>.png. Also reports colony-edge
sharpness: the steepest gradient at each detected colony over its contrast, i.e. 1 / edge width in
px, median over colonies (plate.quality flags a photo blurry below SHARP). None when nothing was
detected to measure on.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, "plate.edges", [a.photo])
    rgb, im, light = _cli.open_photo(a.photo, P, a.light)
    r = pk.per_photo(rgb, light, P)
    if r["plate"] is None:
        raise SystemExit("plate.edges: no plate found in %s" % a.photo)
    png = _cli.save_gray(os.path.join(a.out, "edges_%s.png" % _cli.stem(a.photo)),
                         pk.edges(r["signal"], r["inside"], P), 0.0, 1.0)
    return _cli.finish(a, "edges.py", "edges", P, preset, [a.photo],
                       {"lighting": light, "method": P["EDGE_METHOD"], "png": png,
                        "edge_sharpness": pk.sharpness(r["signal"], r["blobs"], r["k"], P)})


if __name__ == "__main__":
    sys.exit(main())
