#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Draw lanes, bands and sizes on a copy of a gel photo (c11 gel.overlay).

    bin/gel/overlay.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

overlay_<photo>.png: the deskewed slab, lane strips numbered (gel.marker's lane marked M, ladder lane cyan), ladder bands labelled
bp and residual, other bands with their size (yellow), the called product thicker (green, when
EXPECTED_BP is set), absent lanes '--', clipped pixels red, a header with deskew, marker lane and confidence, ladder and fit.
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402


def extra(a, r, P, result, pub):
    o = os.path.join(a.out, "overlay_%s.png" % _cli.stem(a.photo))
    gk.draw(r, P).save(o)
    result.update({k: v for k, v in pub.items() if k in ("ladder",)}, overlay=o,
                  marker={k: pub["marker"][k] for k in ("marker_lane", "side", "confidence", "why")})


def main(argv=None):
    return _cli.stage_tool(__doc__, "overlay.py", "overlay", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
