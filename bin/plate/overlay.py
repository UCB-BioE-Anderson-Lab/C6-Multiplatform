#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Draw colony calls on a copy of a plate photo, never on the photo (c11 plate.overlay).

    bin/plate/overlay.py PHOTO COLONIES.json --out DIR [--light blue|white] [--params P] [--json]

Rings from plate.classify's colonies.json on an upright, working-size COPY, with the key drawn on
the image: one bullet per class, each led by its ring in its own colour (platekit.KEY). A green
colony seen only under blue light is a dashed ring; a thinner ring marks a piece of a split blob. On
a blue-light photo each colony is drawn at its registered blue position, refined below the grid
step and, for a colony that glows, centred on its blue spot (platekit.refine, snap). WORK must be the value the
colonies were found at. Writes overlay_<photo>.png, overlay_key.html (the same key as an HTML
bulleted list) and overlay_sources.json naming the photo each overlay was drawn from.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    ap.add_argument("colonies")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, "plate.overlay", [a.photo])
    rgb, im, light = _cli.open_photo(a.photo, P, a.light)
    name = "overlay_%s.png" % _cli.stem(a.photo)
    o = os.path.join(a.out, name)
    pk.draw(im, _cli.read_json(a.colonies), os.path.basename(a.photo), light == "blue").save(o)
    with open(os.path.join(a.out, "overlay_key.html"), "w") as f:
        f.write(pk.key_html())
    src = os.path.join(a.out, "overlay_sources.json")
    m = _cli.read_json(src) if os.path.isfile(src) else {}
    m[name] = os.path.basename(a.photo)
    with open(src, "w") as f:
        json.dump(m, f, indent=1)
    return _cli.finish(a, "overlay.py", "overlay", P, preset, [a.photo], {"overlay": o, "lighting": light},
                       [a.colonies])


if __name__ == "__main__":
    sys.exit(main())
