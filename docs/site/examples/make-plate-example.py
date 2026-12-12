#!/usr/bin/env python3
"""Write the front page's plate example from a real run of bin/plate/colonies.py.

    docs/site/examples/make-plate-example.py            rewrite plate-tlib3u.json

WHY THERE IS A FILE AT ALL. Every other demo on the front page runs C6's own source in the
reader's browser. The plate toolkit cannot: it is numpy and PIL, it reads pixels, and there is no
browser build of it. So the page shows a RUN rather than a reimplementation, and this script is
what makes that run, from photos that are already in this repository, with a preset that is
already in this repository. The page says so in as many words.

WHAT THE PAGE STILL COMPUTES. Phenotype. `platekit.classify` calls a colony green at
fluorescence z >= HI, white below LO and intermediate between, and the page re-applies exactly
that rule to each colony's recorded z when the reader moves the thresholds. The detection is the
tool's; the call on each colony is the rule, out in the open.

Coordinates are the toolkit's WORK space (the photo resized so its longest side is WORK px), so
the page is told that size and scales to whatever width the image is drawn at.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.realpath(__file__))
ROOT = os.path.realpath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "bin", "plate"))

BLUE = "test/plates/set/02_tlib3-crowded-blue.jpg"
WHITE = "test/plates/set/03_tlib3-crowded-white.jpg"
PRESET = "bin/plate/presets/tlib3-plate.json"
OUT = os.path.join(HERE, "plate-tlib3u.json")


def main():
    import platekit as pk  # needs numpy and PIL; see docs/PLATE-IMAGE-ANALYSIS.md

    with tempfile.TemporaryDirectory() as tmp:
        run = subprocess.run(
            [sys.executable, os.path.join(ROOT, "bin", "plate", "colonies.py"),
             os.path.join(ROOT, BLUE), os.path.join(ROOT, WHITE),
             "--params", os.path.join(ROOT, PRESET), "--out", tmp, "--json"],
            capture_output=True, text=True)
        if run.returncode:
            sys.exit(run.stderr or run.stdout)
        colonies = json.load(open(os.path.join(tmp, "colonies.json")))
        quality = json.load(open(os.path.join(tmp, "quality.json")))
        settings = json.load(open(os.path.join(tmp, "settings.json")))

    P = settings["params"]
    work = {}
    for rel in (BLUE, WHITE):
        _, im = pk.load(os.path.join(ROOT, rel), P)
        work[rel] = list(im.size)

    doc = {
        "what": "One real plate, read by bin/plate/colonies.py. The front page draws this run; it "
                "does not re-detect in the browser, and says so.",
        "plate": "pTlib3U transform, 2026-10-16, from a BioE 140L teaching lab. The ink on the lid "
                 "is the student's own.",
        "photos": {"blue": BLUE, "white": WHITE},
        "work_size": work,
        "plate_radius_px": {k: v["plate_radius_px"] for k, v in quality["sharpness"].items()},
        "preset": settings["preset"],
        "preset_file": PRESET,
        "commit": settings["commit"],
        "thresholds": {"HI": P["HI"], "LO": P["LO"]},
        "quality_line": quality["line"],
        "counts": {k: sum(1 for c in colonies if c.get("phenotype") == k)
                   for k in ("green", "intermediate", "white", "unresolved")},
        "colonies": [{k: c[k] for k in ("blue_x", "blue_y", "radius", "roundness",
                                        "fluorescence_z", "phenotype", "blue_only") if k in c}
                     for c in colonies],
    }
    with open(OUT, "w") as f:
        json.dump(doc, f, indent=1)
    print("%s: %d colonies, %s" % (OUT, len(colonies), doc["counts"]))


if __name__ == "__main__":
    main()
