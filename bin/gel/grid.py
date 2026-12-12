#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""A region of a gel photo enlarged under a faint grid in the photo's own pixels, for reading wells by eye
(c11 gel.grid).

    bin/gel/grid.py PHOTO --out DIR [--region X0,Y0,X1,Y1] [--step N] [--stretch] [--read FILE] [--json]

Chris 2026-12-11: "llm first, math second". The reader (Claude, or a person) looks at the picture this
draws and writes down where each well's centre is, in PHOTO's pixels, as a gel.wells reading (WEL_READ):

    {"wells": [[x, y], ...], "dna": "down", "confidence": "high", "notes": "..."}

The grid lines are see-through and their numbers sit in the margins, never on the gel. Every --step pixels
a line is drawn (every fifth stronger); --region enlarges a part of the photo to 1100 pixels across;
--stretch spreads the brightness (1% clipped each end) for dark or faint gels; --read draws a reading's
centres back on the picture, numbered, to check it. Read the whole photo first to find the wells, then a
region round them at a step of 5 to 20 pixels.

Precise reading (Chris 2026-12-11: "figure out how to get you to be precise about pixel locations"):
--ruler draws rulers in the margins with a tick at every pixel (every 2 or 5 when the picture is small), a
longer tick every 5 and a number every 10, and the faint grid over the gel only every 10 pixels, so the
gel stays clear and a position is read off the rulers. --tiles (with --read) draws, instead of one
region, a tile round each well of the reading (or the wells named by --wells), side by side, each
enlarged with its own rulers and a thin cross where the reading puts the well: read the well's middle
off the rulers and correct the reading.

Writes grid_<photo>.png (or tiles_<photo>.png).
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402

TOOL = "gel.grid"
SIDE = 1100            # the region's long side, drawn
M = 46                 # margin for the numbers


def draw(im, region=None, step=None, stretch=False, read=None, ruler=False, side=SIDE, cross=None, label=None):
    W, H = im.size
    x0, y0, x1, y1 = region or (0, 0, W, H)
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(W, x1), min(H, y1)
    if x1 - x0 < 2 or y1 - y0 < 2:
        raise gk.Refused("%s: --region %s is outside the photo (%dx%d)" % (TOOL, region, W, H))
    reg = im.crop((x0, y0, x1, y1))
    if stretch:
        reg = ImageOps.autocontrast(reg, cutoff=1)
    s = side / max(reg.size)
    reg = reg.resize((max(1, round(reg.width * s)), max(1, round(reg.height * s))), Image.LANCZOS)
    step = step or (10 if ruler else (100 if max(x1 - x0, y1 - y0) > 1200 else 50))
    out = Image.new("RGBA", (reg.width + 2 * M, reg.height + 2 * M), (0, 0, 0, 255))
    out.paste(reg, (M, M))
    ov = Image.new("RGBA", out.size, (0, 0, 0, 0))
    g = ImageDraw.Draw(ov)
    t = ImageDraw.Draw(out)
    for X in range((x0 // step + 1) * step, x1, step):
        px = M + (X - x0) * s
        g.line((px, M, px, M + reg.height), fill=(0, 255, 255, 110 if X % (5 * step) == 0 else 55), width=1)
        t.text((px - 10, 6), str(X), fill=(0, 255, 255)); t.text((px - 10, M + reg.height + 28), str(X), fill=(0, 255, 255))
    for Y in range((y0 // step + 1) * step, y1, step):
        py = M + (Y - y0) * s
        g.line((M, py, M + reg.width, py), fill=(255, 0, 255, 110 if Y % (5 * step) == 0 else 55), width=1)
        t.text((2, py - 6), str(Y), fill=(255, 0, 255)); t.text((M + reg.width + 4, py - 6), str(Y), fill=(255, 0, 255))
    if ruler:                                                       # ticks in the margins, one per pixel when they fit
        tk = 1 if s >= 4 else (2 if s >= 2 else 5)
        for X in range(x0 - x0 % tk + tk, x1, tk):
            px = M + (X - x0) * s; L = 14 if X % 10 == 0 else (9 if X % 5 == 0 else 5)
            t.line((px, M - L, px, M - 1), fill=(0, 255, 255)); t.line((px, M + reg.height + 1, px, M + reg.height + L), fill=(0, 255, 255))
        for Y in range(y0 - y0 % tk + tk, y1, tk):
            py = M + (Y - y0) * s; L = 14 if Y % 10 == 0 else (9 if Y % 5 == 0 else 5)
            t.line((M - L, py, M - 1, py), fill=(255, 0, 255)); t.line((M + reg.width + 1, py, M + reg.width + L, py), fill=(255, 0, 255))
    if cross is not None:
        px, py = M + (cross[0] - x0) * s, M + (cross[1] - y0) * s
        g.line((px - 18, py, px - 5, py), fill=(255, 255, 0, 200), width=1); g.line((px + 5, py, px + 18, py), fill=(255, 255, 0, 200), width=1)
        g.line((px, py - 18, px, py - 5), fill=(255, 255, 0, 200), width=1); g.line((px, py + 5, px, py + 18), fill=(255, 255, 0, 200), width=1)
    if label:
        t.rectangle((0, 0, 9 * len(label) + 6, 16), fill=(0, 0, 0)); t.text((3, 2), label, fill=(255, 255, 0))
    if read:
        for j, (x, y) in enumerate(read, 1):
            px, py = M + (x - x0) * s, M + (y - y0) * s
            g.ellipse((px - 6, py - 6, px + 6, py + 6), outline=(255, 255, 0, 230), width=2)
            g.text((px + 8, py - 16), str(j), fill=(255, 255, 0, 230))
    return Image.alpha_composite(out, ov).convert("RGB"), (x0, y0, x1, y1), step


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("--region", help="X0,Y0,X1,Y1 in the photo's pixels")
    ap.add_argument("--step", type=int, help="grid spacing, photo pixels")
    ap.add_argument("--stretch", action="store_true")
    ap.add_argument("--read", help="a gel.wells reading (JSON) to draw back")
    ap.add_argument("--ruler", action="store_true", help="rulers in the margins, a tick per pixel")
    ap.add_argument("--tiles", action="store_true", help="with --read: a tile round each well, rulers, the read centre crossed")
    ap.add_argument("--wells", help="with --tiles: the wells to draw, e.g. 4,5,6 (default all)")
    ap.add_argument("--half", type=float, help="with --tiles: half the tile's side, pixels (default 0.6 of the wells' spacing)")
    a = ap.parse_args(argv)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (TOOL, a.photo))
    gk.guard_out(a.out, [a.photo], TOOL)
    region = None
    if a.region:
        try:
            region = tuple(int(float(v)) for v in a.region.split(","))
            assert len(region) == 4
        except (ValueError, AssertionError):
            raise SystemExit("%s: --region is X0,Y0,X1,Y1, got %r" % (TOOL, a.region))
    read = None
    if a.read:
        with open(a.read) as f:
            read = json.load(f).get("wells", [])
    im = ImageOps.exif_transpose(Image.open(a.photo)).convert("RGB")
    if a.tiles:
        if not read:
            raise SystemExit("%s: --tiles needs --read (a reading with wells)" % TOOL)
        sel = [int(v) for v in a.wells.split(",") if v.strip()] if a.wells else list(range(1, len(read) + 1))
        if any(j < 1 or j > len(read) for j in sel):
            raise SystemExit("%s: --wells %s: the reading has wells 1 to %d" % (TOOL, a.wells, len(read)))
        xs = sorted(read, key=lambda p: (p[0], p[1]))
        sp = min(((xs[j + 1][0] - xs[j][0]) ** 2 + (xs[j + 1][1] - xs[j][1]) ** 2) ** 0.5 for j in range(len(xs) - 1)) if len(xs) > 1 else 100
        half = a.half or 0.6 * max(sp, 10)
        tiles = []
        for j in sel:
            x, y = read[j - 1]
            box = (int(round(x - half)), int(round(y - half)), int(round(x + half)), int(round(y + half)))
            try:
                tp, _, _ = draw(im, box, a.step or 10, a.stretch, None, True, 560, (x, y), "well %d" % j)
            except gk.Refused as e:
                raise SystemExit(str(e))
            tiles.append(tp)
        pic = Image.new("RGB", (sum(t_.width for t_ in tiles) + 10 * (len(tiles) - 1), max(t_.height for t_ in tiles)), (40, 40, 40))
        xo = 0
        for t_ in tiles:
            pic.paste(t_, (xo, 0)); xo += t_.width + 10
        p = os.path.join(a.out, "tiles_%s.png" % _cli.stem(a.photo))
        pic.save(p)
        res = {"file": p, "photo_size": list(im.size), "wells": sel, "half": round(half, 1)}
        print(json.dumps(res, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in res.items()))
        return 0
    try:
        pic, box, step = draw(im, region, a.step, a.stretch, read, a.ruler)
    except gk.Refused as e:
        raise SystemExit(str(e))
    p = os.path.join(a.out, "grid_%s.png" % _cli.stem(a.photo))
    pic.save(p)
    res = {"file": p, "photo_size": list(im.size), "region": list(box), "step": step}
    print(json.dumps(res, indent=1) if a.json else "\n".join("%s: %s" % kv for kv in res.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
