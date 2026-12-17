"""Build the homepage's explainer comic: docs/site/explainer.svg.

    python art/comic/build.py          (with lineart-trace importable)

Seven scenes, one job: a request in words, the parts found for it, the construction
designed, simulated, built at the bench, its plates counted, and a biosafety check.

THE SCENES WITH PEOPLE IN THEM are line art from an image generator's atlas sheets
(`sheets/`), cut, placed and animated by lineart-trace's animator from `storyboard.json`.
Each object's own SVG (`objects/`) was traced by agents with lineart-trace's
trace-by-agent skill; the animator places it, clips it to its object, and times the
reveal.

THE THREE DIAGRAM SCENES (parts, design, simulate) are drawn directly, by
`diagrams.py`, in the four colours of the style guide, with live text. Tracing a block
diagram gives wobbly copies of shapes that are simpler to draw than to trace. Each
drawn object takes the reveal timing the animator gave the object of the same name.

The sheets are 8.5 MB of source images and are kept out of git (see .gitignore); a
build needs them in `sheets/`.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "docs", "site", "explainer.svg")
sys.path.insert(0, HERE)

from lineart_trace import animate  # noqa: E402
import diagrams  # noqa: E402


# THE NARRATION, one line a scene, set under the picture as live text by explainer.js.
# Chris's wording (2026-12-17).
NARRATION = {
    "request": "C6 equips an LLM with a suite of tools for responding to a scientist's "
               "requests in plain language.",
    "parts": "C6 organizes and queries inventories of sequences and physical samples to "
             "identify sources of DNA that can satisfy a design.",
    "design": "The construction plan is captured in a Construction File, a formal description "
              "of the molecular biology to be performed and a persistent record of the "
              "experimental design.",
    "simulate": "C6 simulates the molecular transformations described in a Construction File "
                "to identify design errors and predict the sequences of the resulting DNA "
                "products.",
    "bench": "C6 compiles experimental plans into labsheets that guide the experimentalist "
             "through procedures at the bench.",
    "plates": "C6 supports planning for data collection, maintaining experimental records, "
              "and analyzing data from gels, plates, sequencing, and other measurements.",
    "biosafety": "C6 also includes biosafety tools under development to support administrative "
                 "documentation and the assessment of experimental risks.",
}


def narrate(svg, names):
    """Put each scene's line on its slide group, where explainer.js reads it."""
    for i, name in enumerate(names):
        if name not in NARRATION:
            raise SystemExit(f"scene {name} has no narration")
        tag = f'<g class="slide s{i}" data-slide="{name}"'
        line = NARRATION[name].replace("&", "&amp;").replace('"', "&quot;")
        svg = svg.replace(tag, f'{tag} data-narration="{line}"', 1)
    return svg


def splice(svg, slide_index, name, groups):
    """Replace one slide's objects with drawn ones, keeping each object's timing class."""
    start = svg.index(f'<g class="slide s{slide_index}"')
    nxt = svg.find(f'<clipPath id="c{slide_index + 1}">', start)
    end = nxt if nxt >= 0 else svg.rindex("</svg>")
    old = svg[start:end]
    head = re.match(r'<g class="slide[^>]*>', old).group(0)
    timing = dict((m.group(2), m.group(1)) for m in
                  re.finditer(r'<g class="o (k\d+_\d+)" data-part="([^"]+)"', old))
    # an object drawn here but not in the storyboard would never appear: refuse it
    missing = [k for k in groups if f"{name}.{k}" not in timing]
    if missing:
        raise SystemExit(f"{name}: drawn objects with no reveal in the storyboard: {missing}")
    body = "".join(f'<g class="o {timing[f"{name}.{k}"]}" data-part="{name}.{k}">{v}</g>'
                   for k, v in groups.items())
    # keep the slide's trailing closers: the old body ends in the slide's own </g></g>
    return svg[:start] + f'{head}<g clip-path="url(#c{slide_index})">{body}</g></g>' + svg[end:]


# OBJECTS REDRAWN AS PATHS, in place of the animator's trace of them. The bottles on the
# shelf in the plates scene were taken straight from the scene's pixels (`from_scene`), so
# they came out rough. They are redrawn as a few anchors each (connect the dots) with
# lineart-trace's trace-by-agent tool, its curves fitted to the pixels of the scene cut out at
# (160, 8): `drawn/plates-bottles.decisions.json` is the drawing, `drawn/plates-bottles.svg`
# its fitted result. The same object also holds a piece of the bench's edge, drawn here.
REDRAWN = {
    "plates.bench": (
        "drawn/plates-bottles.svg", (160, 8),
        '<path d="M224 243H262.5" fill="none" stroke="#06060a" stroke-width="2" stroke-linecap="round"/>',
    ),
}


def redraw(svg, part, src, offset, extra=""):
    """Replace one object's drawing, keeping its timing class, with paths in scene coordinates."""
    m = re.search(r'<g class="o (k\d+_\d+)" data-part="' + re.escape(part) + r'"[^>]*>', svg)
    if not m:
        raise SystemExit(f"{part}: not in the comic")
    depth, i = 1, m.end()
    while depth:
        nxt = re.search(r"<g[\s>]|</g>", svg[i:])
        depth += -1 if nxt.group(0) == "</g>" else 1
        i += nxt.end()
    body = open(os.path.join(HERE, src)).read()
    body = re.sub(r"^.*?<rect[^>]*/>", "", body, count=1, flags=re.S)  # its paper is the scene's
    body = body[:body.rindex("</svg>")]
    new = (f'<g class="o {m.group(1)}" data-part="{part}">'
           f'<g transform="translate({offset[0]} {offset[1]})">{body}</g>{extra}</g>')
    return svg[:m.start()] + new + svg[i:]


def main():
    board_path = os.path.join(HERE, "storyboard.json")
    raw = json.load(open(board_path))
    board = animate.load_board(board_path)
    slides = animate.build(board)
    svg = animate.to_svg(board, slides)
    for i, s in enumerate(raw["slides"]):
        if s["name"] in diagrams.SLIDES:
            fn, w, h = diagrams.SLIDES[s["name"]]
            svg = splice(svg, i, s["name"], fn())
    for part, (src, offset, extra) in REDRAWN.items():
        svg = redraw(svg, part, src, offset, extra)
    svg = narrate(svg, [s["name"] for s in raw["slides"]])
    open(OUT, "w").write(svg)
    print(f"{os.path.relpath(OUT, ROOT)}: {len(svg) // 1024} KB, {len(slides)} scenes")


if __name__ == "__main__":
    main()
