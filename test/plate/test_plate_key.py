#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The overlay key: one bullet per class, each led by its own colour, and no separate 'fluorescent' class.

    test/plate/test_plate_key.py

Chris 2026-12-03 (msg 1a23cedf1543704e): 'Use the colors, not name them. Make bullets, not an
in-text list. What's the difference between being fluorescent and being green?' A blue-light spot
with no white-light colony is a GREEN colony seen only under blue light: phenotype green, marked
blue_only, drawn as a dashed green ring, counted green. The key is one list (platekit.KEY), drawn
onto every overlay and written as overlay_key.html, so the picture, the page and the table agree.
"""
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "bin", "plate"))
import platekit as pk  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


COLOUR_WORDS = r"\b(cyan|magenta|orange|red|green|blue|white|yellow)\s*="

# one white-light colony over a blue spot, and one blue spot with no white-light colony
P = dict(pk.PARAMS)
plate = (500.0, 500.0, 400.0)
z = np.zeros((1000, 1000))
z[495:506, 495:506] = 20.0       # under the white-light colony
z[295:306, 695:706] = 20.0       # blue only
white = {"plate": plate, "blobs": [{"x": 500.0, "y": 500.0, "radius": 6.0, "area": 110, "roundness": 0.9}]}
blue = {"plate": plate, "z": z, "blobs": [{"x": 500.0, "y": 500.0, "radius": 6.0, "area": 110, "roundness": 0.9, "z": 20.0},
                                          {"x": 700.0, "y": 300.0, "radius": 6.0, "area": 110, "roundness": 0.9, "z": 20.0}]}
cols, reg, _, _ = pk.classify(white, blue, P, "w.jpg", "b.jpg")
phen = sorted(c["phenotype"] for c in cols)
ok(phen == ["green", "green"], "both colonies are green, none 'fluorescent_only' (got %s)" % phen)
bo = [c for c in cols if c.get("blue_only")]
ok(len(bo) == 1 and bo[0]["photo"] == "b.jpg", "the blue-only one is marked blue_only")
cnt = pk.counts(cols)
ok(cnt.get("green") == 2 and "fluorescent_only" not in cnt, "the table counts 2 green and has no fluorescent row")

keys = [k["phenotype"] for k in pk.KEY]
ok("fluorescent_only" not in keys and keys.count("green") == 2, "the key has two green lines (seen in both lights, blue only)")
for k in pk.KEY:
    ok(not re.search(COLOUR_WORDS, k["text"], re.I), "key line for %s does not name a colour: %r" % (k["phenotype"], k["text"]))
blue_only_line = [k for k in pk.KEY if k.get("blue_only")]
ok(len(blue_only_line) == 1 and "seen only under blue light" in blue_only_line[0]["text"],
   "the blue-only line says 'seen only under blue light'")

html = pk.key_html()
lis = re.findall(r"<li>(.*?)</li>", html, re.S)
ok(html.strip().startswith("<ul") and len(lis) == len(pk.KEY), "the HTML key is a bulleted list, one <li> per class")
ok(all(re.match(r"\s*<span[^>]*style=\"[^\"]*border[^\"]*rgb\(", li) for li in lis),
   "every bullet begins with a swatch drawn in its colour")
ok(not re.search(COLOUR_WORDS, html, re.I), "the HTML key names no colour in words")

im = Image.new("RGB", (800, 800), (40, 40, 40))
out = pk.draw(im, cols, "w.jpg", False)
ok(out.size[0] > im.size[0] or out.size[1] > im.size[1] or np.asarray(out)[:, :, :].std() > 0,
   "draw returns an image")
a = np.asarray(out).astype(int)
for k in pk.KEY:
    rgb = np.array(k["rgb"])
    hit = (np.abs(a - rgb).sum(axis=2) < 10).sum()
    ok(hit > 20, "the drawn key shows the %s%s swatch in its colour" % (k["phenotype"], " (blue only)" if k.get("blue_only") else ""))
ok(np.asarray(im).std() == 0, "the input image is untouched")

print("%d failure(s)" % len(fails))
sys.exit(1 if fails else 0)
