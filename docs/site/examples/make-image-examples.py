#!/usr/bin/env python3
"""Write the front page's image analysis figures from real runs of the plate and gel tools.

    docs/site/examples/make-image-examples.py        rewrite docs/site/images.json and its pictures

Needs numpy and Pillow, which the rest of the site does not: these tools are Python working on
pixels and there is no browser build of them. That is the whole reason this section of the page is
pictures of runs rather than a demo. Run it with an interpreter that has them, for example
~/.venvs/c6/bin/python3, and commit what it writes.

WHAT IT RUNS, in the order the section explains:

  1. plate.grid  on 24_pp6-two-green-arrows.jpg: the photo under a grid in its own pixels, whole
     and then one region enlarged. This is what a vision model is given. It sees colonies well and
     states positions badly unaided; on the grid it reads them off the lines.
  2. the reading, docs/site/examples/pp6-495.reading.json, which a model wrote looking at those
     pictures: every colony's centre and class, the air bubble that is not a colony, the ink to
     leave alone, and the conditions of the plate. It is an input to this script, not an output of
     it, and plate.read records its sha256 with every run. It was made the way plate.grid's own
     record says to: the whole photo at step 100 for the dish, the ink and how crowded it is; the
     agar's edge read off four ruled strips across the rim (--ruler), because plate.read's record
     says a dish taken from anywhere else makes the rim glint and the finder count the glints; and
     each cluster of colonies at step 10, a step about a colony's width, because a coarser step
     drifts the reads by about 15 pixels. It was checked with plate.grid --read before counting.
  3. plate.read on the photo and that reading: each read colony measured, the colour cut found,
     the overlay and the two panel picture.
  4. plate.colonies on 02/03_tlib3-crowded blue and white, under the tuned preset tlib3-plate:
     the other path, the whole chain in one call with no reading behind it.
  5. gel.grid on 02_clean-blue-labelled-note.jpg, whose lane names are handwritten on a sticky
     note in the frame. No algorithm reads that note.

THE KEYS ARE NOT DRAWN ON THE PICTURES. Both overlay tools draw their key onto the image. The page
needs the overlay to line up with the plain photo pixel for pixel so it can be switched on and off,
so the key is taken as data and rendered by the page instead: plate.read already offers that
(draw_read with_key=False returns the key beside the image), and for plate.colonies draw_key is
stood down for the one call and platekit.key_html() supplies the same key. No ring, colour, radius
or position is decided here; the drawing is the toolkit's.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.realpath(__file__))
ROOT = os.path.realpath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "bin", "plate"))

ART = os.path.join(ROOT, "docs", "site", "art", "images")
OUT = os.path.join(ROOT, "docs", "site", "images.json")

PP6 = "test/plates/set/24_pp6-two-green-arrows.jpg"
READING = os.path.join(HERE, "pp6-495.reading.json")
BLUE = "test/plates/set/02_tlib3-crowded-blue.jpg"
WHITE = "test/plates/set/03_tlib3-crowded-white.jpg"
PRESET = "bin/plate/presets/tlib3-plate.json"
GEL = "test/gels/set/02_clean-blue-labelled-note.jpg"

WIDE = 900          # every picture is drawn at this width, or narrower if it is already
Q = 74              # JPEG quality: these are photographs of plates, not line art


def hexof(rgb):
    return "#%02x%02x%02x" % tuple(int(v) for v in rgb)


def save(im, name, width=WIDE):
    """im written into docs/site/art/images as a JPEG at most `width` across. Returns name, w, h."""
    from PIL import Image
    im = im.convert("RGB")
    if im.size[0] > width:
        im = im.resize((width, round(im.size[1] * width / im.size[0])), Image.LANCZOS)
    os.makedirs(ART, exist_ok=True)
    im.save(os.path.join(ART, name), quality=Q, optimize=True, progressive=True)
    return {"src": "docs/site/art/images/" + name, "w": im.size[0], "h": im.size[1]}


def run(tool, args):
    """One of the toolkit's commands, in a temporary output directory. Returns that directory."""
    tmp = tempfile.mkdtemp()
    r = subprocess.run([sys.executable, os.path.join(ROOT, "bin", tool)] + args + ["--out", tmp],
                       capture_output=True, text=True)
    if r.returncode:
        sys.exit("%s failed:\n%s" % (tool, r.stderr or r.stdout))
    return tmp


def main():
    import platekit as pk
    from PIL import Image

    figures = []

    # ---- 1. the grid, whole and enlarged ---------------------------------------------------
    whole = run("plate/grid.py", [os.path.join(ROOT, PP6), "--step", "100"])
    close = run("plate/grid.py", [os.path.join(ROOT, PP6), "--region", "995,830,1110,940",
                                  "--step", "10"])
    g1 = save(Image.open(os.path.join(whole, os.listdir(whole)[0])), "grid-plate-whole.jpg")
    g2 = save(Image.open(os.path.join(close, os.listdir(close)[0])), "grid-plate-close.jpg")

    figures.append({
        "id": "grid",
        "title": "The photo under a grid",
        "note": "What the model is given. The lines are drawn every 100 pixels of the photo and "
                "the numbers sit in the margins, never on the plate, so a colony's centre is read "
                "off the lines rather than guessed. Zoom in: the two bright spots are the "
                "colonies, the red marks are a student's arrows, and the ring left of centre is "
                "an air bubble in the agar.",
        "layers": [dict(g1, label="on the grid",
                        alt="A petri dish photographed under blue light, under a faint grid "
                            "numbered in the margins. Two small bright green colonies, two red "
                            "marker arrows and handwriting on the lid.")],
        "facts": [["photo", PP6], ["tool", "plate.grid, step 100"]],
    })
    figures.append({
        "id": "grid-close",
        "title": "The same plate, one region enlarged",
        "note": "A region 115 pixels across, with a line every 10. The skill asks for a step "
                "about the width of a colony before anything is written down, because a step much "
                "larger than that drifts the reads by about 15 pixels. The green colony here is "
                "at x 1028, y 902, and its radius is 15; the dark red shape above it is ink on "
                "the lid, and the two faint spots to the right are white colonies.",
        "layers": [dict(g2, label="enlarged",
                        alt="An enlarged region of the plate photo under a grid every 10 pixels, "
                            "showing one bright green colony, the tip of a red marker arrow and "
                            "two faint pale spots.")],
        "facts": [["region", "995,830 to 1110,940"], ["tool", "plate.grid, step 10"]],
    })

    # ---- 2 and 3. the reading, and plate.read on it -----------------------------------------
    reading = json.load(open(READING))
    out = run("plate/read.py", [os.path.join(ROOT, PP6), READING])
    cols = json.load(open(os.path.join(out, "colonies.json")))
    rec = json.load(open(os.path.join(out, "read.json")))
    setg = json.load(open(os.path.join(out, "settings.json")))
    counts = rec["counts"]

    rgb, im = pk.photo_rgb(os.path.join(ROOT, PP6))
    plain = save(im, "plate-pp6-photo.jpg")
    marked, key = pk.draw_read(im, cols, reading, rec, with_key=False)
    read_overlay = save(marked, "plate-pp6-overlay.jpg")
    pair = save(Image.open(os.path.join(out, "plate_24_pp6-two-green-arrows.png")),
                "plate-pp6-panels.jpg", width=1400)

    figures.append({
        "id": "pp6",
        "title": "pP6-495, read by eye and measured by the tools",
        "note": "The model's reading has twelve colonies on it, the bubble marked as not a "
                "colony, the two arrows and the lid writing marked as ink to leave alone, and the "
                "bright rectangle across the middle noted as the light box reflected in the lid. "
                "plate.read then measured every one of them: the ring you see is the colony's "
                "measured radius, not a fixed mark. Switch the overlay off and the photo "
                "underneath is untouched.",
        "layers": [dict(plain, label="the photograph",
                        alt="A petri dish under blue light with two bright green colonies, red "
                            "marker arrows and handwriting on the lid."),
                   dict(read_overlay, label="what the tools made of it",
                        alt="The same dish with a coloured ring drawn round each colony the model "
                            "read, a dashed ring on the air bubble, and the noted zones outlined.")],
        "key": [{"colour": hexof(c), "text": t} for c, t in key],
        "counts": counts,
        "facts": [["photo", PP6],
                  ["reading", "docs/site/examples/" + os.path.basename(READING)],
                  ["green colour cut", "%.3f green against the agar" % rec["green_cut"]],
                  ["toolkit commit", setg["commit"][:12]]],
    })

    # ---- 4. the other path: the whole chain in one call --------------------------------------
    with tempfile.TemporaryDirectory() as tmp:
        r = subprocess.run([sys.executable, os.path.join(ROOT, "bin", "plate", "colonies.py"),
                            os.path.join(ROOT, BLUE), os.path.join(ROOT, WHITE),
                            "--params", os.path.join(ROOT, PRESET), "--out", tmp, "--json"],
                           capture_output=True, text=True)
        if r.returncode:
            sys.exit(r.stderr or r.stdout)
        colonies = json.load(open(os.path.join(tmp, "colonies.json")))
        quality = json.load(open(os.path.join(tmp, "quality.json")))
        auto = json.load(open(os.path.join(tmp, "settings.json")))

    P = auto["params"]
    _, blue_im = pk.load(os.path.join(ROOT, BLUE), P)
    keyless, pk.draw_key = pk.draw_key, (lambda _im: None)      # the key is rendered by the page
    try:
        rings = pk.draw(blue_im, colonies, os.path.basename(BLUE), True)
    finally:
        pk.draw_key = keyless
    tl_plain = save(blue_im, "plate-tlib3-photo.jpg")
    tl_rings = save(rings, "plate-tlib3-overlay.jpg")

    figures.append({
        "id": "tlib3",
        "title": "pTlib3U, counted without a reading",
        "note": "The other path. This plate's type has a preset that was tuned against a count by "
                "eye, so plate.colonies ran the whole chain in one call: dish found, the blue "
                "light photo registered onto the white light one, background flattened, colonies "
                "detected and each one called on how much it glows. Nothing was read by eye. The "
                "red rings are what it refused to count, and on this plate they are the writing "
                "across the top of the dish and glare at the rim.",
        "layers": [dict(tl_plain, label="the photograph",
                        alt="A crowded petri dish under blue light with glowing green colonies "
                            "and marker writing across the top."),
                   dict(tl_rings, label="what the tools made of it",
                        alt="The same dish with a green ring round each colony counted and red "
                            "rings round the writing and the rim glare, which were not counted.")],
        "key": [{"colour": hexof(k["rgb"]), "text": k["text"]} for k in pk.KEY],
        "counts": {k: sum(1 for c in colonies if c.get("phenotype") == k)
                   for k in ("green", "intermediate", "white", "unresolved")},
        "quality": quality["line"].lstrip("- ").strip(),
        "facts": [["photos", BLUE + " and " + WHITE],
                  ["preset", auto["preset"] + " (" + PRESET + ")"],
                  ["toolkit commit", auto["commit"][:12]]],
    })

    # ---- 5. a gel on the same grid ------------------------------------------------------------
    gel = run("gel/grid.py", [os.path.join(ROOT, GEL), "--step", "100"])
    gg = save(Image.open(os.path.join(gel, os.listdir(gel)[0])), "grid-gel.jpg")
    figures.append({
        "id": "gel",
        "title": "A gel, on the same grid",
        "note": "Which lane is the marker, and what was loaded in each of the others, is written "
                "by hand on a sticky note in the frame and in white numbers on the slab. No "
                "algorithm reads that note. A model reads it, writes down each well's centre and "
                "the lane names, and hands gel.lanes and gel.ladder a gel whose lanes already "
                "have names.",
        "layers": [dict(gg, label="on the grid",
                        alt="A photograph of an agarose gel under blue light, lanes numbered one "
                            "to five, with a pink sticky note below listing what was loaded in "
                            "each lane.")],
        "facts": [["photo", GEL], ["tool", "gel.grid, step 100"]],
    })

    doc = {
        "what": "Real runs of the plate and gel tools on photographs in this repository, made by "
                "docs/site/examples/make-image-examples.py. The page shows these runs; it does not "
                "redo them in the browser, and says so.",
        "panels": pair,
        "figures": figures,
    }
    with open(OUT, "w") as f:
        json.dump(doc, f, indent=1)

    total = sum(os.path.getsize(os.path.join(ART, n)) for n in os.listdir(ART))
    print("%s: %d figures, %d pictures, %.0f kB" % (OUT, len(figures), len(os.listdir(ART)),
                                                    total / 1024))


if __name__ == "__main__":
    main()
