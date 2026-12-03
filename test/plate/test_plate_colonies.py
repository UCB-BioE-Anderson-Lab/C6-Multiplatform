#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The plate-image tool counts and classifies colonies and never touches its inputs. Cortex runtime.md § 2.95.8 step 2-3, § 2.95.9.

    test/plate/test_plate_colonies.py

Offline, on two synthetic photos of one plate made here: a blue-light one (dark room, yellow agar,
bright green spots) and a white-light one (grey bench, beige agar, cream colonies), the second
shifted and rotated a little the way a hand-held phone moves between shots. Five colonies; four
fluoresce. The tool must say 4 green and 1 white, decide by itself which photo is which, leave
both photos byte-identical, and write the overlay and the table as new files elsewhere.
"""
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
TOOL = os.path.join(ROOT, "bin", "plate", "colonies.py")
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


# colonies in plate-normalised coordinates (fraction of radius from centre); last one is white
COLONIES = [(-0.5, -0.3), (0.4, -0.45), (0.1, 0.2), (-0.2, 0.6), (0.55, 0.35)]
GREEN = 4


def _plate(path, blue, rot_deg=0.0, shift=(0, 0)):
    w, h = 1500, 2000
    im = Image.new("RGB", (w, h), (25, 18, 12) if blue else (150, 152, 155))
    d = ImageDraw.Draw(im)
    cx, cy, r = w / 2 + shift[0], h / 2 + shift[1], 600
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(190, 185, 60) if blue else (200, 185, 140))
    t = math.radians(rot_deg)
    for i, (x, y) in enumerate(COLONIES):
        px = cx + r * (x * math.cos(t) - y * math.sin(t))
        py = cy + r * (x * math.sin(t) + y * math.cos(t))
        c = 18
        if blue:
            if i < GREEN:
                d.ellipse([px - c, py - c, px + c, py + c], fill=(120, 255, 90))
        else:
            d.ellipse([px - c, py - c, px + c, py + c], fill=(225, 200, 110))  # cream: yellower than agar
    im.save(path, quality=92)


def _sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "checkpoint")
        os.makedirs(src)
        a = os.path.join(src, "IMG_1.JPG")  # white light, deliberately listed first
        b = os.path.join(src, "IMG_2.JPG")  # blue light
        _plate(a, blue=False, rot_deg=6, shift=(40, -30))
        _plate(b, blue=True)
        before = {p: _sha(p) for p in (a, b)}
        listing = sorted(os.listdir(src))
        out = os.path.join(tmp, "analysis")
        r = subprocess.run([sys.executable, TOOL, a, b, "--out", out, "--json"],
                           capture_output=True, text=True)
        ok(r.returncode == 0, "tool exits 0 (stderr: %s)" % r.stderr.strip()[-300:])
        try:
            res = json.loads(r.stdout)
        except ValueError:
            res = {}
        ok(res.get("lighting", {}).get(b) == "blue" and res.get("lighting", {}).get(a) == "white",
           "decides which photo is blue light and which white: %s" % res.get("lighting"))
        counts = res.get("counts", {})
        ok(counts.get("green") == GREEN, "green count is %d: %s" % (GREEN, counts))
        ok(counts.get("white") == 1, "white count is 1: %s" % counts)
        ok(all(_sha(p) == before[p] for p in (a, b)), "both input photos byte-identical after the run")
        ok(sorted(os.listdir(src)) == listing, "nothing written into the input folder")
        overlays = res.get("overlays", [])
        ok(len(overlays) == 2 and all(os.path.isfile(o) and o.startswith(out) for o in overlays),
           "an overlay per photo, written as a new file under --out: %s" % overlays)
        ok(all(json.load(open(os.path.join(out, "overlay_sources.json"))).get(os.path.basename(o))
               for o in overlays) if overlays else False, "each overlay names its source photo")
        ok(os.path.isfile(os.path.join(out, "phenotype_table.tsv")), "counts table written as phenotype_table.tsv")
        q = res.get("quality", {})
        ok(q.get("interpretable") is True and q.get("line") == "- Plate is interpretable",
           "clean synthetic plate reads '- Plate is interpretable': %s" % q.get("line"))
        ok(all(k in q for k in ("sharpness", "coverage", "satellites", "contamination", "colonies")),
           "quality reports sharpness, coverage, satellites, contamination, colonies")
    print("\n%d failed" % len(fails) if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
