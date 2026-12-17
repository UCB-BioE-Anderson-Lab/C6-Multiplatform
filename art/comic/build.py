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
    open(OUT, "w").write(svg)
    print(f"{os.path.relpath(OUT, ROOT)}: {len(svg) // 1024} KB, {len(slides)} scenes")


if __name__ == "__main__":
    main()
