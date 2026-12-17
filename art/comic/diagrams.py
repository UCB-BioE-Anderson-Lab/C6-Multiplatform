"""The comic's three diagram slides (parts, design, simulate), drawn directly as SVG.

Each slide is drawn in its scene's own coordinates (the scene image's pixels), one group
per storyboard object, so the comic's reveal timing applies to it unchanged. Lettering
is live text, not traced outlines.
"""
import math

INK, BLUE, ORANGE, PAPER, WHITE = "#17232C", "#064B75", "#C44C23", "#F7F6F1", "#FFFFFF"
FONT = "'Avenir Next', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif"
W = 2.6                                   # the drawing's line weight, in scene pixels


def f(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


def line(pts, colour=INK, w=W, cap="round"):
    d = "M" + " L".join(f"{f(x)} {f(y)}" for x, y in pts)
    return (f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{f(w)}" '
            f'stroke-linecap="{cap}" stroke-linejoin="round"/>')


def arrow(x0, y0, x1, y1, colour=INK, w=W, head=7):
    a = math.atan2(y1 - y0, x1 - x0)
    l = (x1 - head * math.cos(a - 0.6), y1 - head * math.sin(a - 0.6))
    r = (x1 - head * math.cos(a + 0.6), y1 - head * math.sin(a + 0.6))
    return line([(x0, y0), (x1, y1)], colour, w) + line([l, (x1, y1), r], colour, w)


def text(x, y, s, size, weight=700, colour=INK, anchor="middle", italic=False):
    st = ' font-style="italic"' if italic else ""
    return (f'<text x="{f(x)}" y="{f(y)}" font-family="{FONT}" font-size="{f(size)}" '
            f'font-weight="{weight}" fill="{colour}" text-anchor="{anchor}"{st}>{s}</text>')


def rect(x0, y0, x1, y1, fill=WHITE, stroke=INK, w=W, r=0):
    return (f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(x1 - x0)}" height="{f(y1 - y0)}" rx="{f(r)}" '
            f'fill="{fill}" stroke="{stroke}" stroke-width="{f(w)}"/>')


def bar(x0, x1, y, colour, w=4.5):
    return line([(x0, y), (x1, y)], colour, w)


def page(x0, y0, x1, y1, fold, r=5):
    """A sheet with its top right corner folded over."""
    d = (f"M{f(x0 + r)} {f(y0)} L{f(x1 - fold)} {f(y0)} L{f(x1)} {f(y0 + fold)} "
         f"L{f(x1)} {f(y1 - r)} Q{f(x1)} {f(y1)} {f(x1 - r)} {f(y1)} L{f(x0 + r)} {f(y1)} "
         f"Q{f(x0)} {f(y1)} {f(x0)} {f(y1 - r)} L{f(x0)} {f(y0 + r)} Q{f(x0)} {f(y0)} {f(x0 + r)} {f(y0)}Z")
    flap = f"M{f(x1 - fold)} {f(y0)} L{f(x1 - fold)} {f(y0 + fold)} L{f(x1)} {f(y0 + fold)}"
    return (f'<path d="{d}" fill="{WHITE}" stroke="{INK}" stroke-width="{f(W)}" stroke-linejoin="round"/>'
            f'<path d="{flap}" fill="none" stroke="{INK}" stroke-width="{f(W)}" stroke-linejoin="round"/>')


def sector(cx, cy, ro, ri, a0, a1, fill):
    """An annular sector, angles in degrees clockwise from three o'clock."""
    p = lambda r, a: (cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a)))
    big = 1 if (a1 - a0) % 360 > 180 else 0
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = p(ro, a0), p(ro, a1), p(ri, a1), p(ri, a0)
    d = (f"M{f(x0)} {f(y0)} A{f(ro)} {f(ro)} 0 {big} 1 {f(x1)} {f(y1)} L{f(x2)} {f(y2)} "
         f"A{f(ri)} {f(ri)} 0 {big} 0 {f(x3)} {f(y3)}Z")
    return f'<path d="{d}" fill="{fill}" stroke="{INK}" stroke-width="{f(W * 0.8)}" stroke-linejoin="round"/>'


def plasmid(cx, cy, ro, ri, segs):
    """A ring: paper between two circles, coloured arcs, outlined."""
    ring = (f'<path d="M{f(cx - ro)} {f(cy)} a{f(ro)} {f(ro)} 0 1 0 {f(2 * ro)} 0 a{f(ro)} {f(ro)} 0 1 0 {f(-2 * ro)} 0Z '
            f'M{f(cx - ri)} {f(cy)} a{f(ri)} {f(ri)} 0 1 0 {f(2 * ri)} 0 a{f(ri)} {f(ri)} 0 1 0 {f(-2 * ri)} 0Z" '
            f'fill="{WHITE}" fill-rule="evenodd"/>')
    out = [ring] + [sector(cx, cy, ro, ri, a0, a1, c) for a0, a1, c in segs]
    for r in (ro, ri):
        out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="none" stroke="{INK}" stroke-width="{f(W)}"/>')
    return "".join(out)


def tube(cx, y0, y1, half=8, capc=BLUE):
    """A microcentrifuge tube: a lidded rim, straight walls, a pointed base."""
    body = (f"M{f(cx - half)} {f(y0 + 5)} L{f(cx - half)} {f(y0 + (y1 - y0) * 0.55)} "
            f"Q{f(cx - half * 0.6)} {f(y1 - 6)} {f(cx)} {f(y1)} Q{f(cx + half * 0.6)} {f(y1 - 6)} "
            f"{f(cx + half)} {f(y0 + (y1 - y0) * 0.55)} L{f(cx + half)} {f(y0 + 5)}")
    return (f'<path d="{body}" fill="{WHITE}" stroke="{INK}" stroke-width="{f(W)}" stroke-linejoin="round"/>'
            + rect(cx - half - 3, y0, cx + half + 3, y0 + 5, capc, INK, W * 0.8, 1.5)
            + line([(cx + half + 3, y0 + 2.5), (cx + half + 10, y0 + 2.5)], INK, W * 0.8)
            + line([(cx - half * 0.45, y0 + 14), (cx + half * 0.45, y0 + 14)], INK, 1.4))


def dsbox(x0, y0, x1, y1, parts):
    """A double stranded piece as a box split into coloured runs: parts are (x_from, x_to, colour)."""
    out = [rect(x0, y0, x1, y1, WHITE, INK, W)]
    for a, b, c in parts:
        out.append(f'<rect x="{f(a)}" y="{f(y0)}" width="{f(b - a)}" height="{f(y1 - y0)}" fill="{c}" '
                   f'stroke="{INK}" stroke-width="{f(W * 0.8)}"/>')
    out.append(rect(x0, y0, x1, y1, "none", INK, W))
    return "".join(out)


# ------------------------------------------------------------------------------ parts
def parts():
    g = {}
    g["sequence-files"] = (
        page(40, 30, 165, 148, 28) + page(23, 45, 150, 163, 22)
        + text(80, 72, "Sequence", 17) + text(80, 95, "files", 17)
        + bar(35, 82, 112, BLUE) + bar(35, 125, 82, BLUE).replace(
            f'M35 125 L82 125', 'M35 125 L82 125')
        + plasmid(117, 131, 24, 17, [(-180, -95, BLUE), (-60, -15, ORANGE)]))
    # (the second bar, drawn plainly)
    g["sequence-files"] = g["sequence-files"].replace(bar(35, 125, 82, BLUE), bar(35, 82, 125, BLUE))
    g["inventory"] = (
        page(23, 195, 175, 293, 23) + text(96, 219, "Inventory", 18)
        + tube(60, 233, 285, 8) + bar(92, 156, 245, BLUE) + bar(92, 156, 261, BLUE))
    g["routes"] = (
        line([(165, 121), (194, 121), (194, 232), (175, 232)])
        + line([(194, 170), (212, 170)])
        + line([(250, 70), (212, 70), (212, 262), (250, 262)])
        + arrow(212, 70, 250, 70) + arrow(212, 170, 250, 170) + arrow(212, 262, 250, 262))
    g["existing-dna"] = (
        plasmid(290, 65, 30, 22, [(-180, -95, BLUE), (-75, -15, ORANGE)])
        + bar(342, 415, 57, BLUE, 5) + bar(342, 415, 73, ORANGE, 5)
        + text(359, 116, "Existing DNA + oligos", 16, 500))
    g["synthesis"] = (
        bar(263, 328, 152, BLUE, 3) + bar(263, 328, 159, BLUE, 3)
        + bar(315, 400, 164, BLUE, 3) + bar(315, 400, 171, BLUE, 3)
        + bar(390, 458, 175, BLUE, 3) + bar(390, 458, 182, BLUE, 3)
        + text(357, 203, "Gene synthesis", 16, 500))
    g["unavailable"] = (
        tube(287, 236, 298, 9) + text(314, 264, "Unavailable", 17, 600, anchor="start")
        + text(314, 286, "stock", 17, 600, anchor="start"))
    g["verdicts"] = (
        line([(449, 64), (459, 76), (481, 51)], BLUE, 6)
        + line([(449, 262), (469, 282)], ORANGE, 6, "butt") + line([(469, 262), (449, 282)], ORANGE, 6, "butt"))
    return g


# ------------------------------------------------------------------------------ design
def design():
    g = {}
    g["template"] = (
        arrow(38, 23, 74, 23, BLUE, 4, 9) + arrow(175, 23, 139, 23, BLUE, 4, 9)
        + dsbox(37, 38, 176, 65, [])
        + f'<rect x="37" y="38" width="139" height="13" fill="{BLUE}"/>'
        + f'<rect x="76" y="38" width="60" height="13" fill="{ORANGE}" stroke="{INK}" stroke-width="{f(W * 0.8)}"/>'
        + rect(37, 38, 176, 65, "none", INK, W) + line([(37, 51), (176, 51)]))
    g["pcr"] = text(233, 36, "PCR", 19) + arrow(208, 50, 260, 50)
    g["pcr-product"] = dsbox(282, 37, 402, 52, [(311, 374, ORANGE)])
    g["vector"] = plasmid(70, 128, 41, 29, [(-165, -75, BLUE)])
    g["digest"] = text(165, 113, "Digest", 19) + arrow(140, 129, 195, 129)
    g["backbone"] = dsbox(246, 120, 400, 135, [(280, 368, BLUE)])
    g["ligate"] = (
        f'<path d="M410 47 L424 47 Q432 47 432 55 L432 116 Q432 126 420 127 Q432 128 432 138 '
        f'L432 152 Q432 160 424 160 L115 160" fill="none" stroke="{INK}" stroke-width="{f(W)}" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
        + line([(404, 127), (420, 127)])
        + arrow(228, 160, 228, 186) + text(277, 185, "Ligate", 19))
    g["product"] = plasmid(229, 233, 40, 28, [(-160, -90, BLUE), (-90, -20, ORANGE)])
    return g


# ------------------------------------------------------------------------------ simulate
def simulate():
    g = {}
    cf = page(40, 12, 155, 148, 24)
    for (cy, n) in ((61, "1"), (91, "2"), (118, "3")):
        cf += (f'<circle cx="68" cy="{cy}" r="11.5" fill="{BLUE}" stroke="{INK}" stroke-width="1.6"/>'
               + text(68, cy + 6, n, 16, 800, WHITE))
        cf += bar(90, 137, cy - 8, BLUE, 3.5) + bar(90, 120, cy + 3, BLUE, 3.5)
    g["construction-file"] = cf
    g["simulate"] = text(237, 72, "Simulate", 17) + arrow(194, 88, 280, 88)
    g["plasmid"] = plasmid(354, 79, 57, 44, [(-155, -90, BLUE), (-90, -25, ORANGE)])
    g["matches"] = (f'<circle cx="459" cy="67" r="23" fill="{WHITE}" stroke="{INK}" stroke-width="{f(W)}"/>'
                    + line([(448, 67), (456, 75), (470, 59)], BLUE, 5)
                    + text(535, 66, "Sequence", 17) + text(533, 88, "matches", 17))
    ladder = ""
    for x0, x1 in ((118, 172), (470, 525)):
        ladder += line([(x0, 172), (x1, 172)]) + line([(x0, 194), (x1, 194)])
        for k in range(4):
            x = x0 + 7 + k * (x1 - x0 - 14) / 3
            ladder += line([(x, 172), (x, 194)], INK, 2.2)
    g["insert"] = (
        line([(300, 112), (155, 165)], BLUE, 1.6) + line([(386, 107), (494, 165)], BLUE, 1.6)
        + ladder
        + f'<rect x="172" y="166" width="116" height="31" fill="{BLUE}"/>'
        + f'<rect x="288" y="166" width="182" height="31" fill="{ORANGE}"/>'
        + rect(172, 166, 470, 197, "none", INK, W, 2) + line([(288, 166), (288, 197)], INK, 2)
        + text(230, 188, "Promoter", 16, 700, WHITE) + text(379, 188, "amilGFP", 17, 700, WHITE, italic=True))
    wave = "M132 266 " + " ".join(
        f"Q{f(132 + 18.75 * (2 * i + 1) / 2 * 1)} {f(258 if i % 2 == 0 else 274)} {f(132 + 18.75 * (i + 1))} 266"
        for i in range(8))
    g["transcription"] = (
        arrow(192, 208, 192, 250) + text(262, 226, "Transcription", 15, 600)
        + f'<path d="{wave}" fill="none" stroke="{ORANGE}" stroke-width="4" stroke-linecap="round"/>'
        + text(200, 296, "RNA", 15))
    rib = ""
    for (cx, cy, rx, ry, rot) in ((452, 252, 30, 13, -28), (460, 272, 30, 13, 28), (456, 262, 14, 27, 12)):
        e = f'cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" transform="rotate({rot} {cx} {cy})"'
        rib += (f'<ellipse {e} fill="none" stroke="{INK}" stroke-width="11"/>'
                f'<ellipse {e} fill="none" stroke="{ORANGE}" stroke-width="7"/>')
    g["translation"] = (
        text(358, 256, "Translation", 15, 600) + arrow(320, 272, 398, 272)
        + rib + text(544, 258, "Predicted", 15) + text(540, 279, "protein", 15))
    return g


SLIDES = {"parts": (parts, 506, 316), "design": (design, 461, 274), "simulate": (simulate, 625, 311)}


def standalone(name):
    fn, w, h = SLIDES[name]
    body = "".join(f'<g data-part="{name}.{k}">{v}</g>' for k, v in fn().items())
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w * 2}" height="{h * 2}">'
            f'<rect width="{w}" height="{h}" fill="{PAPER}"/>{body}</svg>')


if __name__ == "__main__":
    import sys
    out = sys.argv[1]
    for n in SLIDES:
        open(f"{out}/drawn-{n}.svg", "w").write(standalone(n))
