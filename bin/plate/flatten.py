#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Flatten uneven illumination on a plate photo into a contrast map (c11 plate.flatten).

    bin/plate/flatten.py PHOTO --out DIR [--light blue|white] [--set FLATTEN=box|gaussian|median] [--json]

The colony signal (green over red under blue light; yellowness R-B under white light) minus a local
background model, divided by the plate's robust noise (1.4826 x MAD inside the RIM disc): z, in
noise units. FLATTEN picks the background: 'box' mean over a BG_WINDOW window (the default), a
'gaussian' of the same scale, or the 'median' of a 4x-downsampled copy (OpenCFU's). Writes
z_<photo>.npy (the map detect thresholds) and flat_<photo>.png (z from 0 to the detect threshold,
for looking at).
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
    P, preset = _cli.start(a, "plate.flatten", [a.photo])
    rgb, im, light = _cli.open_photo(a.photo, P, a.light)
    sig_plate, sig = pk.signals(rgb, light)
    pl = pk.find_plate(sig_plate, P)
    if pl is None:
        raise SystemExit("plate.flatten: no plate found in %s" % a.photo)
    inside = pk.disc(sig.shape, pl, P["RIM"])
    z, noise = pk.flatten(sig, inside, pk.bg_window(pl, P), P)
    s = _cli.stem(a.photo)
    np.save(os.path.join(a.out, "z_%s.npy" % s), z.astype(np.float32))
    top = P["BLOB_Z_WHITE"] if light == "white" else P["BLOB_Z_BLUE"]
    png = _cli.save_gray(os.path.join(a.out, "flat_%s.png" % s), z * inside, 0.0, top)
    return _cli.finish(a, "flatten.py", "flatten", P, preset, [a.photo],
                       {"lighting": light, "model": P["FLATTEN"], "noise": round(noise, 3),
                        "window_px": pk.bg_window(pl, P), "z": os.path.join(a.out, "z_%s.npy" % s), "png": png})


if __name__ == "__main__":
    sys.exit(main())
