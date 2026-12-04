#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Is the expected PCR product in each lane of a gel: size and relative intensity (c11 gel.call).

    bin/gel/call.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

call_<photo>.json and overlay_<photo>.png. Per lane: present when a band lies within CALL_TOL_FRAC of
EXPECTED_BP (the largest if several), its bp, error, residual, relative intensity (its volume over the
lane's band volume), SNR and saturation; absent lanes give the nearest band's size. Refuses without
EXPECTED_BP.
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
    result.update({k: v for k, v in pub.items() if k in ("call", "ladder")}, overlay=o)


def main(argv=None):
    return _cli.stage_tool(__doc__, "call.py", "call", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
