"""Final C6 badge: plasmid ring (one fragment cut out, displaced outward) with C6 inside,
letters converted to outlines from Futura Medium so the files need no font.
Run with the scratch venv python (needs fontTools)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontTools.ttLib import TTCollection
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from mark2 import ring

BLUE, WHITE = "#004373", "#ffffff"
OUT = os.path.dirname(os.path.abspath(__file__))
font = TTCollection("/System/Library/Fonts/Supplemental/Futura.ttc").fonts[0]   # Futura Medium
gs, cmap = font.getGlyphSet(), font.getBestCmap()


def text_path(s, cx, cy, width, track=0.0):
    """outline path for string s, scaled to `width`, centred on (cx, cy) by its ink box."""
    names = [cmap[ord(ch)] for ch in s]
    adv, x = [], 0
    for n in names:
        adv.append(x)
        x += gs[n].width * (1 + track)
    bp = BoundsPen(gs)
    for n, ox in zip(names, adv):
        gs[n].draw(TransformPen(bp, (1, 0, 0, 1, ox, 0)))
    x0, y0, x1, y1 = bp.bounds
    k = width / (x1 - x0)
    # font units are y-up; flip, scale, and centre the ink box on (cx, cy)
    tx = cx - k * (x0 + x1) / 2
    ty = cy + k * (y0 + y1) / 2
    sp = SVGPathPen(gs)
    for n, ox in zip(names, adv):
        gs[n].draw(TransformPen(sp, (k, 0, 0, -k, tx + k * ox, ty)))
    return sp.getCommands()


def badge(fg, bg=None, size=256, pad=0.10, fill=0.66):
    """square SVG. pad: margin around the ring as a fraction of size. fill: C6 width / ring inner diameter."""
    c = size / 2
    D = size * (1 - 2 * pad)                # ring outer diameter, fragment's outward shift sits inside pad
    s = D / 226.0
    rin = 87 * s
    body = ring(c, c, 8, col=fg, scale=s)
    body += '<path fill="%s" d="%s"/>' % (fg, text_path("C6", c, c, 2 * rin * fill))
    back = '<rect width="%d" height="%d" fill="%s"/>' % (size, size, bg) if bg else ""
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">%s%s</svg>'
            % (size, size, size, size, back, body))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    files = {
        "c6-badge.svg": badge(WHITE, BLUE),               # the logo: white on blue square
        "c6-badge-white.svg": badge(WHITE),              # white, transparent: for blue or dark grounds
        "c6-badge-blue.svg": badge(BLUE),                # blue, transparent: for white grounds
    }
    for name, svg in files.items():
        open(os.path.join(OUT, name), "w").write(svg)
    print("\n".join("%s %d bytes" % (n, len(s)) for n, s in files.items()))
