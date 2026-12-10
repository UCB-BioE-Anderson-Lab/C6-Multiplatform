"""Round 2: one-colour ring mark with straight cuts, and the monoline C with a tucked 6
(the earlier generator option 02, with the 6 drawn as a true numeral)."""
import math, os
from mark import piece, word, label, BLUE, BLACK

OUT = os.path.dirname(os.path.abspath(__file__))


def ring(cx, cy, disp, col=BLUE, scale=1.0, c1=18, c2=58, t=26):
    R, t, g, disp = 100 * scale, t * scale, 7 * scale, disp * scale
    mid = math.radians((c1 + c2) / 2)
    dx, dy = math.sin(mid) * disp, -math.cos(mid) * disp
    return ('<path fill="%s" d="%s"/><path fill="%s" d="%s"/>' %
            (col, piece(c2, c1 + 360, R, t, g, 0, cx, cy), col, piece(c1, c2, R, t, g, 0, cx + dx, cy + dy)))


def arc(cx, cy, r, a0, a1):
    """stroke path along a circle, math angles in degrees (counterclockwise, y up), a0 -> a1 ccw."""
    p = lambda a: (cx + r * math.cos(math.radians(a)), cy - r * math.sin(math.radians(a)))
    x0, y0 = p(a0); x1, y1 = p(a1)
    big = 1 if (a1 - a0) % 360 > 180 else 0
    return "M %.2f %.2f A %g %g 0 %d 0 %.2f %.2f" % (x0, y0, r, r, big, x1, y1)


def c6(cx, cy, col=BLUE, scale=1.0, w=16, opening=65, bx=120, rb=38, top=124):
    """monoline C (centre-line radius 100) with a smaller 6 set low in its opening.
    opening: half-angle of the C's mouth. bx: bowl centre, right of the C's centre.
    top: angle where the 6's top stroke ends on its larger circle."""
    s = scale
    R, w, rb, bx = 100 * s, w * s, rb * s, bx * s
    C = arc(cx, cy, R, opening, 360 - opening)
    by = cy + R - rb                              # bowl sits on the C's baseline
    bowl = arc(cx + bx, by, rb, 0, 180) + " " + arc(cx + bx, by, rb, 180, 360)
    # top stroke: a larger circle tangent to the bowl at its leftmost point
    Rt = rb * 2.6
    tx = cx + bx - rb + Rt                       # centre of the larger circle
    stem = arc(tx, by, Rt, 180, 180 - (180 - top))   # placeholder, replaced below
    # sweep clockwise (in screen terms, upward then right) from 180 deg to `top` deg
    p = lambda a: (tx + Rt * math.cos(math.radians(a)), by - Rt * math.sin(math.radians(a)))
    x0, y0 = p(180); x1, y1 = p(top)
    stem = "M %.2f %.2f A %g %g 0 0 1 %.2f %.2f" % (x0, y0, Rt, Rt, x1, y1)
    st = 'fill="none" stroke="%s" stroke-width="%g" stroke-linecap="butt"' % (col, w)
    return '<path %s d="%s %s %s"/>' % (st, C, bowl, stem)


def sheet():
    W = H = 1500
    P = ['<rect width="%d" height="%d" fill="#fff"/>' % (W, H)]
    for i, (d, l) in enumerate([(0, "A. seated, gaps only"), (8, "B. fragment out 0.3 stroke"), (16, "C. fragment out 0.6 stroke")]):
        x = 260 + i * 490
        P += [ring(x, 200, d), label(x, 350, l)]
    for i, (op, bx, top, l) in enumerate([(62, 114, 120, "D. tighter"), (65, 120, 124, "E. C with tucked 6"), (70, 128, 128, "F. more open")]):
        x = 220 + i * 490
        P += [c6(x, 610, opening=op, bx=bx, top=top), label(x + 50, 780, l)]
    y = 1020
    P += [ring(170, y, 8, scale=0.75), word(270, y + 42, 120)]
    P += [c6(640, y, scale=0.75), word(800, y + 42, 120)]
    for k, px in enumerate([64, 32, 16]):
        x = 1220 + k * 85
        P += [ring(x, y - 40, 8, scale=px / 230.0), c6(x - 8, y + 50, scale=px / 230.0), label(x, y + 110, "%d px" % px)]
    P.append(label(W / 2, 1320, "One colour, straight cuts. Blue #004373; wordmark grey #767676."))
    return '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">%s</svg>' % (W, H, W, H, "".join(P))


if __name__ == "__main__":
    open(os.path.join(OUT, "sheet2.svg"), "w").write(sheet())
    open(os.path.join(OUT, "mark-ring-mono.svg"), "w").write(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-130 -130 260 260">%s</svg>' % ring(0, 0, 8))
    open(os.path.join(OUT, "mark-c6-mono.svg"), "w").write(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-120 -120 300 240">%s</svg>' % c6(0, 0))
