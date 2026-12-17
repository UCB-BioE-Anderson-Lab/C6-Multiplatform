# Animated line art: asking an image generator for the pictures

C6's explainer comics are line drawings whose objects appear one after
another, hold, and clear. The pictures come from an image generator; the
animation is made from them by
[lineart-trace](https://github.com/UCB-BioE-Anderson-Lab/lineart-trace),
which cuts each sheet, places every object in its scene, traces it to vector
paths, and times the reveal. This page is how to ask the generator for
pictures lineart-trace can use. How lineart-trace builds the animation is in
its own skill, `.claude/skills/stage-a-comic`.

## The terms

- **Scene**: one finished picture of the comic, a single slide.
- **Element**: one thing in a scene that appears on its own (a scientist, a
  shelf, a speech bubble). Parts that appear together, such as the circles of
  a thought bubble, are one element.
- **Reveal order**: the order the elements appear in. It can differ from the
  order they are stacked in: a pipette appears after the scientist and is
  drawn in front of the hand that holds it.
- **Atlas sheet**: one generated image per scene, a grid of equal cells. Cell
  00 is the finished scene; each later cell holds one element alone.
- **Crop marks**: the four short L shaped marks at the corners of each cell,
  which lineart-trace cuts along.

## 1. The style guide

Give the generator the same style guide with every scene, and once one scene
is approved, attach it as the reference for the rest.

- **Art style**: simple line art, recognisable silhouettes, smooth closed
  shapes, one consistent character design. Simplify real objects to their
  outline; leave out surface detail.
- **Palette**: exact values, the same in every scene. C6 uses ivory paper
  `#F7F6F1`, near black ink `#17232C`, deep blue `#064B75` and burnt orange
  `#C44C23`. Keep any further colour for information (green and white
  colonies on a plate).
- **Lines and fills**: medium contour lines of one weight, flat solid fills,
  clean joins, few interior lines. No gradients, shadows, hatching, texture,
  grain or photographic rendering.

## 2. The scene size

Fix one canvas for every scene and keep it: the C6 comic is 960 by 600
(8 to 5). This is the size of one scene, not of the sheet. Every cell on the
sheet has that same shape.

## 3. The scene and its reveal order

Write the scene as a description and a numbered list of its elements in
reveal order. Set the context first, then the action, and keep the element
that carries the point of the scene for last: the eye goes to what appears
last. The C6 comic's seven scenes and their orders are in its storyboard
(see 6 below).

## 4. The prompt

Fill in the bracketed fields and attach the approved reference scene.

> Create an animation asset sheet for this scene: [scene description]. Use
> this style guide: [palette with hex values, line weight, illustration style].
> Attached is an approved scene in this style; match it.
>
> The scene canvas is [960 × 600]. Arrange the frames in a regular grid of
> equal cells, every cell exactly that shape, with gutters between them. Mark
> the four corners of each cell with short L shaped crop marks; draw no box
> around a cell. Number the cells 00, 01, 02, and so on in reading order,
> with each number in the gutter outside its cell.
>
> Cell 00 is the complete finished scene. Each later cell shows exactly one
> element of that scene, alone, in reveal order, with everything else absent.
> Fill every cell with the same solid [background colour].
>
> Draw each element in its cell at the same size and in the same place it has
> in the complete scene, as if everything else had been erased from cell 00.
> Do not centre it, enlarge it, shrink it or redesign it. Keep the parts of an
> element in the same arrangement as in the scene. Where another element hides
> part of it in the scene, draw the hidden part. Keep every element wholly
> inside its cell.
>
> Use one near black for every outline and every black fill, the same value
> everywhere; do not shade the black. Use flat fills with no grain or texture.
>
> Reveal order: [01 element; 02 element; 03 element; ...]. Put no captions,
> numbers or crop marks inside the artwork.

### Why each instruction is there

Each line answers a fault seen in the sheets made for the C6 comic.

- **Same size and place as in the scene.** Generators tend to enlarge or
  centre a lone element; the C6 sheets drew elements at between half and 1.3
  times their size in the scene. lineart-trace recovers the placement, but
  the less it has to, the better the fit.
- **Same arrangement of parts.** A sheet drew a tick and a cross further apart
  than in its scene. Such an element has to be taken from the scene itself
  instead of from its cell.
- **Wholly inside its cell; numbers in the gutter.** An element cut by its
  cell edge, or a number drawn over the artwork, is traced as part of the
  drawing.
- **One near black, no grain.** A generator's black drifts and carries grain.
  Two blacks a few shades apart are traced as two inks, and their border
  shows as a seam; grain also splits a flat grey between grey and black.
  lineart-trace merges near identical inks, but a sheet drawn with one black
  avoids the problem.
- **Elements large enough.** Hair, hands and small text drawn small come out
  rough. If an element traces rough, ask for that element larger.

## 5. Check the sheet before using it

Look at the sheet against the scene list:

- Count the cells: the scene plus one per element. Generators sometimes merge
  two cells or leave one out.
- Cell 00 is the intended composition, and the numbers match the reveal
  order.
- Each element sits where it sits in cell 00, at the same size.
- No element is cut by its cell edge or overlapped by a number.

Ask the generator for a targeted correction of anything wrong ("redraw cell
05 at the size it has in cell 00") rather than a new sheet.

## 6. Hand it to lineart-trace

Save each accepted sheet as a full resolution PNG, one per scene. The
animation is described by a storyboard: one slide per sheet, its expected
number of cells, its elements in cell order, and the timing in words
(`high` 250 ms between elements, `medium` 750 ms before the element the eye
should go to, `low` 5000 ms holding the built scene). lineart-trace's
`stage-a-comic` skill gives the storyboard format, the corrections for an
element placed wrongly, and the checks to look at. Where a trace still
differs from its sheet, lineart-trace draws the difference (`diff`), and a
correction of its traced pieces (`correct`) is kept beside the storyboard.

The C6 comic's sheets, storyboard and corrections are not in this repository
yet.

## The homepage comic

The comic on the homepage is built by `art/comic/build.py` into
`docs/site/explainer.svg`, and `docs/site/explainer.js` puts it on the page.
Its four scenes with a person in them are the generator's sheets, cut and
animated by lineart-trace, each object traced by agents with lineart-trace's
`trace-by-agent` skill. Its three diagram scenes (parts, design, simulate) are
drawn directly in `art/comic/diagrams.py`: a block diagram is simpler to draw
than to trace, and its words stay text. The sheets themselves (8.5 MB) are kept
out of git; a rebuild needs them in `art/comic/sheets/`.
