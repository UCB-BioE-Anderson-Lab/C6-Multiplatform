"""C6 mark: a plasmid ring with one fragment cut out at staggered (sticky end) cuts,
displaced outward. Writes sheet.svg and mark-*.svg next to this file."""
import math, os, sys

BLUE, RED, BLACK, GREY = "#004373", "#ba3a13", "#111111", "#767676"
OUT = os.path.dirname(os.path.abspath(__file__))


def pt(theta_deg, r, cx, cy):
    a = math.radians(theta_deg)          # clockwise from 12 o'clock
    return (cx + r * math.sin(a), cy - r * math.cos(a))


def bound(theta, r, g, side):
    """angle of a cut boundary at radius r, so the gap has parallel sides of width g.
    side=+1 for the piece clockwise of the cut, -1 for the piece before it."""
    return theta + side * math.degrees(math.asin((g / 2) / r))


def piece(ca, cb, R, t, g, step, cx=0, cy=0):
    """filled ring piece running clockwise from cut ca to cut cb (degrees, cb > ca).
    step: arc length of the sticky-end stagger at mid radius (0 = straight radial cut)."""
    Ro, Ri, Rm = R + t / 2, R - t / 2, R
    s = math.degrees(step / Rm) / 2 if step else 0.0
    f = lambda th, r: "%.2f %.2f" % pt(th, r, cx, cy)
    span = (cb - ca)
    big = 1 if span > 180 else 0
    a0o, a0i = bound(ca + s, Ro, g, +1), bound(ca - s, Ri, g, +1)
    a1o, a1i = bound(cb + s, Ro, g, -1), bound(cb - s, Ri, g, -1)
    d = ["M", f(a0o, Ro), "A %g %g 0 %d 1" % (Ro, Ro, big), f(a1o, Ro)]
    if s:
        a1m_o, a1m_i = bound(cb + s, Rm, g, -1), bound(cb - s, Rm, g, -1)
        a0m_o, a0m_i = bound(ca + s, Rm, g, +1), bound(ca - s, Rm, g, +1)
        d += ["L", f(a1m_o, Rm), "A %g %g 0 0 0" % (Rm, Rm), f(a1m_i, Rm), "L", f(a1i, Ri)]
        d += ["A %g %g 0 %d 0" % (Ri, Ri, big), f(a0i, Ri)]
        d += ["L", f(a0m_i, Rm), "A %g %g 0 0 1" % (Rm, Rm), f(a0m_o, Rm), "Z"]
    else:
        d += ["L", f(a1i, Ri), "A %g %g 0 %d 0" % (Ri, Ri, big), f(a0i, Ri), "Z"]
    return " ".join(d)


def mark(cx, cy, R=100, t=26, c1=18, c2=58, gap=7, step=0, disp=12,
         ring=BLUE, frag=RED, scale=1.0):
    R, t, gap, step, disp = R * scale, t * scale, gap * scale, step * scale, disp * scale
    mid = (c1 + c2) / 2
    dx, dy = math.sin(math.radians(mid)) * disp, -math.cos(math.radians(mid)) * disp
    return ('<path fill="%s" d="%s"/>' % (ring, piece(c2, c1 + 360, R, t, gap, step, cx, cy)) +
            '<path fill="%s" d="%s"/>' % (frag, piece(c1, c2, R, t, gap, step, cx + dx, cy + dy)))


def word(x, y, size, fill=GREY):
    return ('<text x="%g" y="%g" font-family="Futura, \'Avenir Next\', \'Century Gothic\', sans-serif" '
            'font-weight="300" font-size="%g" fill="%s" letter-spacing="%g">C6</text>' % (x, y, size, fill, size * 0.02))


def label(x, y, s):
    return ('<text x="%g" y="%g" text-anchor="middle" font-family="Avenir Next, Helvetica, sans-serif" '
            'font-size="15" fill="%s">%s</text>' % (x, y, GREY, s))


def sheet():
    W, H = 1500, 1500
    parts = ['<rect width="%d" height="%d" fill="#fff"/>' % (W, H)]
    # row 1 and 2: step depth (columns) x displacement (rows)
    steps = [(0, "straight cuts"), (8, "subtle stagger"), (14, "medium stagger")]
    disps = [(8, "fragment out 0.3 stroke"), (16, "fragment out 0.6 stroke")]
    for j, (dsp, dl) in enumerate(disps):
        for i, (st, sl) in enumerate(steps):
            cx, cy = 260 + i * 490, 190 + j * 330
            parts.append(mark(cx, cy, step=st, disp=dsp))
            parts.append(label(cx, cy + 150, "%s%s" % (chr(65 + j * 3 + i), ". " + sl + ", " + dl)))
    # row 3: the subtle-stagger version (B) as lockup, black, and small sizes
    y = 1000
    parts.append(mark(170, y, step=8, disp=8, scale=0.75))
    parts.append(word(270, y + 42, 120))
    parts.append(mark(720, y, step=8, disp=8, ring=BLACK, frag=BLACK, scale=0.75))
    parts.append(word(820, y + 42, 120, BLACK))
    for k, px in enumerate([64, 32, 16]):
        sc = px / 230.0
        parts.append(mark(1230 + k * 90 - (0 if px > 20 else 10), y, step=8, disp=8, scale=sc))
        parts.append(label(1230 + k * 90 - (0 if px > 20 else 10), y + 70, "%d px" % px))
    parts.append(label(W / 2, 1300, "Row 3 uses B. Blue #004373, red #ba3a13, wordmark grey #767676."))
    return '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">%s</svg>' % (W, H, W, H, "".join(parts))


if __name__ == "__main__":
    open(os.path.join(OUT, "sheet.svg"), "w").write(sheet())
    for name, st in [("straight", 0), ("subtle", 8), ("medium", 14)]:
        open(os.path.join(OUT, "mark-%s.svg" % name), "w").write(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-130 -130 260 260">%s</svg>' % mark(0, 0, step=st, disp=8))
    print("wrote", OUT)
