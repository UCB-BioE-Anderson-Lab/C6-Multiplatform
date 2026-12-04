#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Find the marker (DNA ladder) lane of a gel, with a confidence, or none (c11 gel.marker).

    bin/gel/marker.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

marker_<photo>.json: marker_lane (a lane number from the left of the slab, or null), side (left /
right / none), confidence (1 - second lane's score / best), why, and each lane's counted bands, span,
gap CV and score. A ladder is many bands spread evenly down one lane; a sample lane is one or two
bands and a primer dimer at the bottom. Runs after find (crop, deskew), lanes and background.
MARKER=none says the gel has none; MARKER=<n> names it. Dials: MARKER_* (bin/gel/gelkit.py PARAMS).
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402


def extra(a, r, P, result, pub):
    result.update({k: pub["marker"][k] for k in ("marker_lane", "side", "confidence", "why")})


def main(argv=None):
    return _cli.stage_tool(__doc__, "marker.py", "marker", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
