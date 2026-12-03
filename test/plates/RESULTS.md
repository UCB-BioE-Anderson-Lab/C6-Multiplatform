# Plate toolkit on the S2 test set

Plan 20261203T074023-c5d8 step S5 (Chris Anderson msg 1a23c8ad47303639). Run 2026-12-03 by Cortex,
unattended, following `docs/PLATE-IMAGE-ANALYSIS.md` (skill `skills/plate-image-analysis`).

**Toolkit:** `bin/plate/colonies.py` at 28c7336 plus this commit's lighting rule (below).
**Preset:** `bin/plate/presets/tlib3-plate.json` for every row unless the row names another.
**Eye** is Cortex reading the overlay beside the raw photo. It is the check on the count, never a
second count; where it disagrees, the disagreement is written down, not substituted.

Only one test-set plate (02 + 03) has both a blue-light and a white-light photo. Every other row is a
single photo, so its counts are one phenotype only: blue-light photos give **green** (fluorescent
colonies; non-fluorescent ones are invisible), white-light photos give **unclassified** (colonies,
colour unknown). Green/white calls need the pair.

| # | photo | light (tool) | counts | quality line | where algorithm and eye disagree |
|---|---|---|---|---|---|
| 01 | tlib3-rihana-tuned | blue | green 13 | no white-light photo | none: the preset was tuned on this plate |
| 02+03 | tlib3-crowded blue + white, run as a pair (`--blue`) | blue / white, registered (5°, 14 matched) | green 23, intermediate 1 | possible contamination: 18 blobs, all the ink label `pTlib3U-4%` and rim glare | the eye sees ~22 large green colonies: agrees. Satellites (~100 pinpricks) are not counted, by design; the student's 120 included them |
| 02 | tlib3-crowded-blue alone | **was white, now blue** | green 23 (was unclassified 5) | no white-light photo | agrees once lighting is right |
| 03 | tlib3-crowded-white alone | white | unclassified 15 | possible contamination: 18 (ink label) | the ~20 large colonies are found; ink circled as contamination |
| 04 | tlib3-satellites-or-contam | white | unclassified 8 | possible contamination: 5 (blue ink `Amp`, `A`) | eye: a cluster of ~10–12 at the centre, partly merged; one merged clump is one blob (splitting is off in the preset) |
| 05 | tlib3-mold | white | none | no colonies; contamination 2 | not reviewed against the photo in this run (time) |
| 06 | tlib3-sparse | white | none | no colonies; contamination 6 (glare stripes) | **eye: 1 colony + ~5 satellites inside a drawn black circle; tool finds 0.** Phone reflection and two glare bands cross the plate; the colony is tiny under white light |
| 07 | tlib3-many | white | unclassified 3 (preset); **80 with tlib3-plate-white-crowded** | contamination 2 → 47 | **eye: several hundred small colonies.** Tuned once (below); still misses most pinpricks and leaves clumps unresolved. Ink and the Falcon logo are circled as contamination |
| 08 | tlib3-blue | blue | green 6 | no white-light photo | not reviewed against the photo in this run (time); student reported 14 |
| 09 | tlib3-uneven-spread | **was white, now blue** | green 1 (was unclassified 10) | no white-light photo | **eye: ~10 green colonies crowded at the top rim.** With the lighting right the preset keeps 1: the cluster sits inside the rim band and is merged. Student reported 20 |
| 10 | tlib3-multiplate-blue | blue | green 2 | no white-light photo | agrees (2) |
| 11 | tlib3-blue-crowded-contam | blue | green 6 | no white-light photo | agrees on the 6 bright colonies; satellites not counted (student: 80–100, satellites included). A paper label over the plate is ignored correctly |
| 12 | tlib3-white-colonies-2 | blue | green 45 | no white-light photo | **eye: ~90 green, the dimmer smaller ones (lower left, under a shadow) are not circled.** MIN_AREA_FRAC 0.0155 in the preset, set to drop satellites on 01, drops real small colonies here |
| 13 | tlib3-sparse-9 | blue | green 10 | no white-light photo | not reviewed against the photo in this run (time); student reported 9 |
| 14 | tlib3-screenshot-satellites | **was white, now blue** | green 27 (was unclassified 3) | no white-light photo | not reviewed against the photo in this run (time) |
| 15 | other-mulsec-growth-t1 | white | none | no colonies | dark-field imager, not a Tlib3 photo; no preset exists for it |
| 16 | other-biosensor-gfp | white | none | no colonies | **not a plate**: a microscope field of droplets. The tool still "finds" a dish (radius 309 px) and reports "no colonies" rather than "no dish" |
| 17 | other-mulsec-growth | white | none | no colonies | as 15 |

## Gaps found, and what was built

1. **Blue-light photos called white (02, 09, 14): recurring, fixed.** The lighting rule needed a dark
   surround. A lit room seen through the orange filter is purple, not dark (02), a dim one sat just
   over the dark threshold (09), and a screenshot had an amber surround (14). Two named dials were
   added to `platekit.lighting`: `LIGHT_SURROUND_BLUE_OVER_GREEN` (1.3: a purple surround counts like
   a dark one) and `LIGHT_GREEN_ALONE_OVER_BLUE` (3.0: a centre this green is blue light whatever
   the surround; white-light Tlib3 photos in the set reach 1.6). Test: `test/plate/test_plate_lighting.py`,
   seen failing (4 of 7) before the change, passing after. The margin on 02 is thin (centre green/blue
   1.67 against the 1.6 dial; its white twin 03 is 1.60), so it is the purple surround that decides it.
   `--blue`/`--white` still override.
2. **Ink on the plate is circled as contamination on every labelled plate (02, 03, 04, 07): recurring, NOT built.**
   It is never counted, so counts are unaffected, but the contamination flag is now noise on nearly every
   photo. Needs an ink mask (dark, low-saturation strokes, or blue marker) before detection.
3. **Small and dim colonies (07 white crowded, 12 blue, 06 sparse white): recurring.** The tlib3-plate
   preset's minimum size drops them. Tuned on 07 into `bin/plate/presets/tlib3-plate-white-crowded.json`
   (MIN_AREA_FRAC 0.004, BLOB_Z_WHITE 6; status **stopped, not matched**; log beside it). 3 → 80, still
   short of the several hundred the eye sees. Not proven on any other plate.
4. **Colonies crowded at the rim and merged clumps (04, 07, 09).** Splitting is off in the preset
   (`SPLIT_MIN_DIST_RADII` 0) and the rim band cuts the 09 cluster. Untried here; it is the next tuning to do.
5. **Glare stripes and the photographer's phone reflected in the lid (06, 10, 11).** No tool handles a
   reflection; on 06 it hides the colonies. The fix is the photo (lid off or angled), not a dial.
6. **No "this is not a plate" answer (16).** `plate.find` accepts any frame. Not built.
7. **Environment:** `test/plate/test_plate_toolkit.py` has 3 failures on the Mac mini's `python3` (3.11),
   before and after this change: `scipy`/`skimage` are not installed there, so `FLATTEN=median`,
   `EDGE_METHOD=canny` and splitting cannot run on it.

## Presets

- `tlib3-plate` (blue-light Tlib3 transform plates): holds on 01, 02, 10, 11; undercounts small colonies
  on 12 and a rim cluster on 09.
- `tlib3-plate-white-crowded` (new, white-light crowded Tlib3): stopped after one iteration, not matched.
- No preset for the MuLSEC dark-field photos (15, 17): not Tlib3, no colonies of the kind this tool counts.
- **pP6 is not tested**: none of the 359 Drive photos could be opened from an unattended run (see MANIFEST.tsv).
