# Plate image analysis: how colony counting has been solved before

Survey written 2026-12-03 for plan 20261203T074023-c5d8 S1, on Chris's instruction
(msg 1a23c8ad47303639): "this problem has definitely been solved before and what we do should be
informed by it." The point is to decide what a colony-counting toolkit in this repository should
contain. Its starting point is the single tool written on 2026-12-03, `cortex/bin/plate_colonies.py`
(numpy + PIL, 25 named dials, `settings.json` per run), together with its tuning loop `bin/plate_tune.py`.

**Read means source.** Every claim below comes from code that was read, at the file and function
named, unless it is marked *docs* or *not read*.

| Project | What was read |
|---|---|
| OpenCFU (Geissmann 2013) | github.com/qgeissmann/OpenCFU, shallow clone: `src/processor/src/*.cpp` (Processor, Step_1–4, ContourSpliter, Step_FiltLik, Step_FiltHS, MaskROI, ArgumentParser, Features, ProcessingOptions, Result) |
| CellProfiler | `src/frontend/cellprofiler/modules/{threshold,identifyprimaryobjects,correctilluminationcalculate,correctilluminationapply,crop}.py` on main; `cellprofiler_core/pipeline/_pipeline.py` (pipeline written into measurements) |
| AutoCellSeg (Khan et al. 2018) | github.com/AngeloTorelli/AutoCellSeg `MATLAB/code/{CellSeg,petridishExtractor,feedbackOtsu,fullimageWS,aiwatershed}.m`. The GUI folder was not read. |
| NICE (NIST, Clarke et al. 2010) | **not read.** The NIST software page returns 404, and no source mirror was found (`gh search repos` came back empty). Nothing below describes NICE's algorithm. |
| ColonyCounter (SpencerFrangou) | `colonycounter/cfa_pipeline.py`, `cfa_run.py` |
| ColonyPicker (donora, CyBio Felix picker) | `code/colonycoords96.py` |
| colony-counter (sigmondkukla, Streamlit) | `app.py` |
| scikit-image watershed recipe | the `plot_watershed` gallery example, v0.26 |

The YOLO-based pickers that turned up (`JingEWang123/colony-picker`, `Sufail533/ColonyVision-AI`)
and `Koeng101/colony_picker`, `friendzymes/colonypicker`, `ChrisMBrooks/OpentronColonyPicker` were
found but **not read**.

---

## OpenCFU

A C++/OpenCV GUI and CLI. `Processor` runs a fixed chain of steps, and each step re-runs only if
its own options changed (`needReprocess`).

1. **Denoise** (`Step_1`): median blur, then a Gaussian whose kernel comes from the minimum radius
   (`((min_rad-1)/4)*2+1`).
2. **Illumination flattening** (`Step_2`): each channel is shrunk to 196 px wide, median-blurred
   (11) and resized back up. That is the background. The step then takes `background − image`
   (`reg`, dark-on-light), `image − background` (`inv`) or `|diff|` (`bil`, bilateral). It
   normalises, then subtracts a Laplacian-of-Gaussian whose closed hole-free blobs are removed
   (it sharpens edges). The three channels are averaged to grey.
3. **Multi-threshold contour harvesting** (`Step_3`): thresholds at **every second grey level**
   from min to max, and gathers contours of acceptable size from all of them. A **trained
   classifier** (`Predictor`, loaded from an XML that ships with the program) labels each contour
   from shape features (`Features.cpp`: area, perimeter, hull perimeter/area, width/height, holes)
   as S (single), M (multiple) or N (not a colony). The accepted contours are painted into a
   score image.
4. **Final threshold and splitting** (`Step_4`): one threshold on that score image, either the
   user's `-t` (default 10) or Otsu (`-a`). It classifies again. Contours labelled M are split by
   `ContourSpliter`: distance transform, peaks found by dilate-and-compare, then its own
   **watershed-like region growing** whose area is capped at `1.6 × π × peak²`. A second
   classifier (`predictor_ps`) re-judges the pieces.
5. **Post-filters**:
   - `Step_FiltIPosition2D`: ROI membership.
   - `Step_FiltHS`: hue centre/tolerance and saturation range, computed on each object's mean colour.
   - `Step_FiltLik`: **outlier exclusion**. It fits a Gaussian to the BGR mean and sd of the single
     colonies and drops objects whose −log-likelihood exceeds `-l`. This is its contamination and
     junk handling, and it only works with 6 or more colonies.
   - `Step_ColourCluster`: DBSCAN-like colour grouping (`-D` coarseness, `-N` neighbours).
6. **Dish**: `MaskROI::makeAutoMask` runs `cv::HoughCircles(HOUGH_GRADIENT, dp 2, minDist 100,
   150, 10, r 75–350)` on a downscaled grey image and keeps the first circle. The alternatives are
   a mask file, or a 3-point circle or polygon drawn in the GUI.

**Exposed parameters** (CLI, `ArgumentParser.cpp`): `-a` auto threshold, `-t` threshold, `-d
{reg,inv,bil}` threshold mode, `-m FILE|auto` mask, `-r/-R` min/max radius, `-c/-C` hue
centre/tolerance, `-l` outlier likelihood, `-D/-N` colour clustering. Things that are
hard-coded: the 196 px background scale, median 11, LoG blur, the Hough constants, the 1.6
watershed area cap, and the classifiers themselves.

**Settings recorded**: nothing. The output is a CSV row per object (IsValid, X, Y, ROI, Colour_group,
N_in_clust, Area, Radius, Hue, …). No options, version or input hash are written beside it.

**Note**: splitting is decided by a *learned* single/multiple classifier, not by a geometric rule.
That is why it is hard to tune: you cannot turn the classifier's opinion as a dial.

## CellProfiler

This is a general pipeline engine, not a colony counter. Its yeast-colony example (*docs*:
cellprofiler.org/examples, "Yeast colony classification") chains: align to template → crop →
illumination correction → IdentifyPrimaryObjects → classify. The example's `.cppipe` was not read.

- **Dish**: no automatic detection. `Crop` with shape `Ellipse` takes "Coordinates of ellipse
  center" and X/Y radii, or a mouse click. Other shapes are Rectangle, Image (binary mask),
  Objects and Previous cropping. It records `AreaRetainedAfterCropping`.
- **Illumination** (`CorrectIlluminationCalculate`): Regular or Background (block minima, "Block
  size" 60). Smoothing is one of None, Convex Hull, **Fit Polynomial** (Ax²+By²+Cxy+Dx+Ey+F),
  Median, Gaussian, Smooth to Average, or **Splines** (spline points 5, iterations 40). The filter
  size is automatic (1/40 of the image), object size, or manual. The function can be per image or
  across all images. Masked pixels are excluded. Apply is **divide or subtract**.
- **Threshold** (`threshold.py`): Global or Adaptive (window 50). Methods are **Minimum
  Cross-Entropy** (default), **Otsu** two- or three-class (middle class assigned to fore- or
  background), **Robust Background** (outlier fractions 0.05/0.05, mean/median/mode, sd or MAD, n
  deviations 2), Sauvola, Measurement and Manual. Further settings: "Threshold correction
  factor", lower/upper bounds, smoothing scale, and log transform. **The threshold actually used
  is stored as a per-image measurement** (FinalThreshold, OrigThreshold, …).
- **Declumping** (`identifyprimaryobjects.py`): "Typical diameter (Min,Max)", discard outside
  range, and discard touching border (including the crop/mask edge). Seeds are found by
  **Intensity** peaks or **Shape** (distance-transform peaks). Dividing lines are drawn by
  Intensity watershed, Shape watershed or **Propagate**. Further settings: "Size of smoothing
  filter", "Suppress local maxima closer than" (auto from the minimum diameter), fill holes, and
  max objects (500).
- **Settings recorded**: every module declares an ordered `settings()` list plus a
  `variable_revision_number`, and `upgrade_settings()` migrates old files. `Pipeline.dump()` writes
  the whole pipeline as text, and `write_pipeline_measurement` stores it **inside the output** as
  the experiment measurement `Pipeline_Pipeline`, together with the CellProfiler version and a
  timestamp (`_pipeline.py`). Of everything surveyed, this is the strongest provenance.

## AutoCellSeg

MATLAB. `CellSeg.m` does the following:

1. Grey or a chosen channel (`chnnlselect`). Invert if the mean is above 0.45. Stretch from the
   1st to the 99th percentile.
2. **Dish** (`petridishExtractor`, `dishextract`): HSV V → CLAHE → fill holes → threshold at the
   histogram mode ±0.01 → largest blob. That blob is accepted only if its area ratio is above 0.25
   and its axis ratio above 0.8. It is then replaced by a fitted circle `r = (major+minor)/4`.
3. Gaussian smoothing (`gausfltsize`). **Top-hat with disk 90** does the background flattening
   (hard-coded). Optional CLAHE (`adapthist`). Optional **LoG edge detection** (`edge`), filled and
   OR'd into the mask.
4. **Threshold sweep** (`feedbackOtsu`, which in fact contains no Otsu): thresholds `otsuvector =
   0.1:0.05:0.97`, each blob filtered by area `[min/2, 2·max]` and eccentricity ≤ 0.98, and the
   masks OR'd together. Like OpenCFU, it thresholds at many levels rather than picking one.
5. **Splitting** (`fullimageWS` → `aiwatershed`): blobs above 0.7× the median area and with
   eccentricity above `0.75·avcellecc` are candidates. It sweeps the extended-maxima h over
   `wsvector = 0.01:0.03:0.49` and runs `imimposemin` + `watershed` for each. It **keeps the h whose
   pieces best fit fuzzy memberships** for area (`areavec`), eccentricity, and the expected count
   `ceil(blobsize/avcellsize)`. The user can supply manual seeds (`seedmask`).
6. Cleanup by area and eccentricity. An optional intensity window learned from colonies the user
   selected (`apriointen`).

**Exposed**: `chnnlselect, dishextract, gausfltsize, adapthist, edge, otsuvector, wsvector,
sImBorder, avcellsize, areavec, avcellecc, apriointen, seedmask, feats`. **Hard-coded**: top-hat
90, clip 0.8, brightness 0.45, dish ratios. **Colour, satellites, contamination**: none.
**Settings recorded**: none were found in the code read (the GUI was not read).

## NICE (NIST Integrated Colony Enumerator)

Not read. The source could not be found, so no claims are made here. If it is wanted, the next
step is the Clarke et al. 2010 paper or a request to NIST.

## ColonyCounter (SpencerFrangou): crystal-violet multi-well scans

- **Wells**: a purple index `(r+b)/2 − g` → Otsu → fill → open gives a stained mask. A lattice is
  laid over its extent. `ring_points` casts 720 rays to find the rim. `fit_circle` is a robust
  least-squares fit (`soft_l1`) with outlier rejection, and every well is then refit to **one
  shared radius**. The pixel scale comes from the DPI, cross-checked against the well pitch.
  Rotation is not corrected.
- **Illumination**: optical density `log10(bg/g)` against a per-well median background (about 7 mm).
- **Threshold**: **hysteresis** `(0.6·t, t)`, with t from per-well Otsu or fixed.
- **Splitting**: `distance_transform_edt` → `peak_local_max(min_distance = 0.4 mm in px)` →
  `watershed(−dist)`.
- **Rim**: count a colony if its centroid is within `RIM` 0.88. In the band 0.80–0.88 it must also
  have circularity ≥ 0.5. Only colonies fully inside are sized.
- **Exposed**: a "Settings" sheet in PlateMap.xlsx (`threshold_od`, `rim_fraction`,
  `min_diam_mm`, …), written onto module globals. Other constants are hard-coded.
- **Settings recorded**: `run_info.json` holds the version, Python, platform and package
  versions, the `platemap_sha256` and the settings. The HTML report prints them. Every well gets a
  QC overlay (blue rim, red analysed disc, green colonies). There is **no git commit and no image
  hash**.

## ColonyPicker (donora): a real picker, CyBio Felix

- **Plate**: closing → inverted → local Otsu (`rank.otsu`, disk 40) + `otsuCorrect1` →
  `minAreaRect` → **rotation corrected** by `warpAffine` → crop by fixed edge ratios. Well discs
  (radius 100 px) come from a calibration CSV. The stab mark at the well centre is painted out with
  the well mean.
- **Threshold**: Otsu per well + `otsuCorrect2`. Asymmetric close.
- **No splitting**: merged colonies get one centroid. The picker avoids touching colonies rather
  than splitting them.
- **Exposed**: none. Everything is a module global (`px2mm`, `otsuCorrect1/2`, `closing1/2`).
- **Recorded**: pick coordinates CSV and a picks PNG. No parameters.

## colony-counter (sigmondkukla): Streamlit

Manual square crop → contrast slider → global threshold range → open (kernel slider) → external
contours → area band. It saves the annotated JPEG only, named by the count. This is the minimal
baseline: every dial is a slider and nothing is recorded.

## The scikit-image recipe

`distance_transform_edt` → `peak_local_max(footprint)` → `label` → `watershed(−distance, markers,
mask)`. ColonyCounter is this recipe with `min_distance` in millimetres, and OpenCFU's splitter is a
hand-written variant of it.

---

## Stage × project

| Stage | OpenCFU | CellProfiler | AutoCellSeg | ColonyCounter | ColonyPicker | sigmondkukla | **ours (plate_colonies)** |
|---|---|---|---|---|---|---|---|
| Dish detection | Hough circle, or drawn/3-pt/file mask | none (manual ellipse Crop) | largest blob → fitted circle, shape-gated | rim ray-cast + robust circle fit, shared radius | minAreaRect | manual square crop | largest above-Otsu component, bbox → circle |
| Rotation / registration | – | template align (example) | – | – | yes, minAreaRect angle | – | rotation+shift search between blue and white photos |
| Illumination flattening | downsampled median background, subtract/divide 3 modes | polynomial / spline / median / Gaussian / convex hull; divide or subtract | top-hat disk 90 | per-well median, OD | – | contrast only | local box mean (`BG_WINDOW_*`), z in robust MAD units |
| Threshold | every 2nd grey level + classifier, then manual/Otsu | MCE, Otsu 2/3, robust bg, adaptive, manual, ×correction, bounds | sweep 0.1–0.97, OR'd | hysteresis, Otsu or fixed | local Otsu + offset | manual range | fixed z (`BLOB_Z_BLUE/WHITE`) |
| Edge detection | LoG subtracted (sharpening) | – | optional LoG OR'd | – | – | – | edge sharpness as a QC metric only |
| Touching colonies | learned S/M classifier → distance peaks → capped region growing | intensity/shape seeds; watershed or propagate | extended-max h sweep, fuzzy-scored watershed | EDT + peak_local_max + watershed | none | none | none: oversize → "unresolved" |
| Size filter | min/max radius | min/max diameter | areavec, eccentricity | min diameter mm | – | area band | min area frac, roundness |
| Colour / fluorescence | hue/sat filter, colour clustering | (downstream modules) | single channel | stain OD | – | – | blue-light z: green/intermediate/white |
| Rim / border | ROI mask | discard touching border/mask | – | RIM 0.88 + circularity band | edge ratios | – | `RIM` 0.92 |
| Satellites / contamination | likelihood outlier on colour | – | intensity window | – | – | – | satellite rule (size × proximity), coverage cap |
| Overlay for QC | GUI | per-module display | `vis` | per-well PNG | picks PNG | annotated JPEG | overlay PNG |
| Settings recorded with output | **no** | **full pipeline text + version + time inside the output** | no (GUI not read) | run_info.json: settings, versions, input sha256 | no | no | settings.json: resolved dials, preset, git commit, photo sha256 |

---

## What to borrow

1. **Dish detection by robust circle fit on the rim, not a bounding box** (ColonyCounter's ray-cast
   + `soft_l1` least squares; OpenCFU's Hough as a fallback). Our bbox-of-largest-component is
   thrown off by a hand, a label or a lid that touches the plate. A fitted rim also gives a
   **pixel scale** (plate diameter in mm), so dials can be stated in mm rather than in fractions of
   radius.
2. **Rotation and crop as separate, inspectable tools** (ColonyPicker's `minAreaRect` +
   `warpAffine`; CellProfiler's Crop shapes). Chris asked for exactly this: crop, reorient and
   edge tools in a kit, with a skill describing how to string them together.
3. **Splitting touching colonies by distance transform + peak spacing + watershed** (the scikit-image
   recipe, with ColonyCounter's spacing in mm). This replaces our "oversize → unresolved". Keep
   "unresolved" as the fallback when the pieces fail a size and roundness check.
   AutoCellSeg's idea of **sweeping the seed parameter and scoring the pieces** against an expected
   size is worth taking too. It turns one hard dial into a range with a stated criterion.
4. **A choice of illumination model** (CellProfiler): our local box mean, a fitted polynomial
   (good for vignetting under the blue lamp), and the median-downsample background (OpenCFU). The
   model becomes a dial with named values.
5. **A choice of threshold method, recording the threshold actually used** (CellProfiler's
   FinalThreshold per image). Our fixed z is one option. Otsu, robust-background and hysteresis
   (ColonyCounter) are cheap to add. The resolved number goes into the results either way.
6. **Rim band rule** (ColonyCounter): inside a band near the rim, require higher circularity
   rather than cutting hard at `RIM`. That handles the condensation and glare we saw on the s01
   plate.
7. **Outlier exclusion by colour likelihood** (OpenCFU `Step_FiltLik`) as a contamination flag.
   This is a model of what the plate's colonies look like, which suits a reflection or an ink mark
   better than a size rule does.
8. **Provenance** at CellProfiler's level: the whole pipeline (which tools, in what order, with which
   dials) written with the output, together with tool version. We already write the dials, git
   commit and photo sha256 per run (more than ColonyCounter, which has no image hash). The gap is the
   **chain**: once there are several tools (crop → rotate → flatten → threshold → split →
   classify), `settings.json` must record the sequence and not just one tool's dials.

## What to do differently, given an LLM reads the overlay and turns the dials

- **No learned classifier at the core.** OpenCFU's S/M/N classifier is the part of it nobody can
  tune: when it is wrong, the only remedy is retraining. Every decision in ours stays a named
  geometric or photometric rule with a dial. That is what lets a reader who has *seen* the
  discrepancy on the overlay say which dial is responsible (`plate.tune` refuses a change no note
  names).
- **Overlays draw the reason, not just the outcome.** The other tools draw what was counted. Ours
  should also draw *why* things were excluded: rim band, too small, not round, unresolved, colour
  outlier, satellite. Each gets its own colour and label, so a mismatch on the overlay points to a
  dial. A seed/watershed overlay is needed once splitting exists.
- **Sweeps become tuning aids, not hidden logic.** OpenCFU and AutoCellSeg sweep thresholds or
  watershed h *inside* the algorithm and keep the best by an internal score. For us, a sweep is a
  tool that renders a contact sheet of overlays across a dial's range. The reader picks, and the
  pick goes into the preset with a note. The count stays the algorithm's.
- **Presets are per plate type and photo setup, stored beside the tool** (`bin/presets/`), as
  ColonyCounter's calibrate script implies and CellProfiler's `.cppipe` achieves. Each preset
  carries its tuning log (`tuning.json`): which plate it was tuned on, the notes, and how it
  converged.
- **Stages are separate commands that share one settings chain**, not one monolithic script. The
  skill (Chris: "a swiss army knife described in a skill") says which order to run them in and
  which overlay to look at after each.
- **Validate on the archive**: the lab's plate-image folders (much of it pp6, on the drive) are the
  test set. A preset counts as done when it holds across plates it was not tuned on, not when it
  matches the one it was tuned on.

## Reading by eye on a grid (plate.grid, plate.read), 2026-12-12

Chris, 2026-12-12: put a grid over the image and label what you see (colony centres, whether they look
like E. coli or contamination, phenotype patterns); on dense plates label a few and calibrate a colour
based algorithm from them. That is the gel chat's method (gel.grid) applied to plates, and it is now two
tools:

1. **plate.grid** draws the photo, or a region of it enlarged, under a faint grid in the photo's own
   pixels, numbers in the margins. A vision model sees colonies well but states positions badly unaided;
   on the grid it reads them off the lines. Overview first at 50 to 100 px; then regions at a step about
   a colony's size (10 to 25 px).
2. The reader writes a **reading**: each colony's centre and class (green, weak, white, satellite,
   contamination), with a note; spots that are not colonies (`exclude`: lid reflections, bubbles);
   regions to leave alone (`ignore`: ink); the dish as read off the grid; and `boxes` in which every
   colony was read. `plate.grid --read` draws it back for a second look.
3. **plate.read** measures each read colony (radius, and green share against the agar around it), finds
   the cut that best separates the reader's greens from the rest, and flags a colony on the wrong side of
   it. With boxes, a difference of blurs at the boxes' colony size finds spots; its threshold is the one
   that best matches the box reads (F1), and the dish outside the boxes is counted at it. Output is the
   counts table, a colony list marking each colony `eye` or `finder`, the calibration, an overlay and
   settings.json carrying the reading's sha256.

First run: Ella's PstI with ligase plate on Kan under blue light (2026-12-07, the iGEM talk's scope
slide). 11 green read by eye; 8 lid reflections excluded (blurred copies of greens, shifted toward the
centre; the tool's default dials had counted some as green, giving 14); 36 white read in two boxes;
finder 30 found, 1 extra, 6 missed on them; 280 white on the dish. Cortex
log/plate-golden/2026-12-12-demo/ella.

### Scored against Chris's labels, and what changed (2026-12-12, later)

On Chris's five fully labelled crowded pP6 plates, his rings inside two boxes (about 8% of each plate) as
the reading, the dish and ink read off the grid, and the count outside the boxes paired with his rings
there (Cortex log/plate-golden/2026-12-12-demo/calibration):

| plate | his | one size | several sizes |
|---|---|---|---|
| 18 crowded pale | 392 | 367 found, 70 extra | 347 found, 76 extra |
| 21 colonies of many sizes | 96 | 44 found, 2 extra | 87 found, 39 extra |
| 238 | 56 | 50 found, 2 extra | 40 found, 1 extra |
| 125 condensation | 64 | 46 found, 54 extra | 49 found, 95 extra |
| 126 | 25 | 12 found, 4 extra | 17 found, 12 extra |

- The finder now looks at several colony sizes, from the boxes' smallest to their largest
  (READ_SCALE_STEP), keeping the strongest spot where sizes overlap. It fixed plate 21 and cost 238.
- A weak band: with weak colonies in the reading, spots between the weak and green cuts are weak. On 125,
  from ONE weak colony in the boxes, all 24 of his weak colonies outside them were called weak, and so
  were 17 of his 25 whites: one example sets the band too wide.
- Phenotype patterns (READ_PATTERNS, off by default). Chris: identify about 5 colonies per phenotype that
  span the plate's diversity, sample their colour and diameter, and look for those patterns. Each
  phenotype's range of size, green and brightness against the agar is taken from its examples, and a spot
  outside every range is not counted. With "find": true and no boxes the examples alone drive the finder,
  and the faintest example sets the threshold (READ_EXAMPLE_Z_FRAC). Tried with five of his rings per
  phenotype, smallest to largest: 238 55 of 63 found with 1 extra; 126 17 of 31 with 9 (40 extra
  without the patterns); but 18 and 125 hundreds extra, because the faintest example says nothing about
  how many fainter spots are noise, and 125's condensation droplets match its white colonies in size,
  colour and brightness.
- Examples of what is not a colony (READ_NOT_COLONY, on). The reading's exclude entries teach the finder:
  a spot nearer (in size, green and brightness against the agar) to one of them than to any colony read
  is not counted. On 238 five of them, two ink arrows and three rim glints, removed all 7 extra rings and
  none of Chris's colonies, the same result as drawing ignore boxes over the ink and the rim. It cannot
  help on 125: in the condensation zone the droplets Chris left and the colonies he ringed look the
  same at the photo's resolution (his note: "condensation on this plate that is obstructing the zone
  from 3 to 6 o'clock"). There the reader marks the zone ignored and the count says so. His note on 18
  says he tagged only some of the colonies, so its extras are partly real colonies.
- Spots beside ink are dropped (READ_INK, on). Students arrow the colonies they pick and write across the
  agar; the bright gaps between pen strokes look like colonies to the finder. A spot with a pixel darker
  than 0.45 of its neighbourhood's median within 3 radii is not counted. On pP6-337 (17 arrows) this
  removed 139 of 307 finder spots; none were inside the boxes read by eye. A colony the reader reads by
  eye beside ink is still counted.
- Each colony's size is measured, not guessed (Chris 2026-12-12: "you are exaggerating the size of green
  colonies"). colony_measure keeps the blob of pixels above half the colony's contrast against the agar
  round it, takes its centroid as the colony's centre and the radius of a disc of its area. It is measured
  in brightness and in green share and the smaller blob is kept: a saturated colony's white core is less
  green than its glow, and a green colony on yellow agar is no brighter than the agar. The old half-height
  radius read pP6-337's bright greens at 23 to 32 px; they measure 7 to 12. The finder's colonies are
  measured the same way, and the key gives each phenotype's mean radius.
- A reading may carry "title" to name the picture when the plate has no writing (pP6-481 has only the
  number moulded into the dish).
- The plate in two panels, as for gels (Chris 2026-12-12): plate.read writes plate_<photo>.png, the photo
  cropped to the dish and marked up on the left, and on the right the plate idealized from the reading
  (the dish a circle, each colony a disc of its measured size in its phenotype's colour, the finder's
  paler, the plate's writing in place), with one example disc of each phenotype beside its count. The
  reading's "text" entries are the plate's writing, read by eye with their boxes; they title the picture.
- The plate as examined (Chris 2026-12-12): the reading's "conditions" are the reader's comments, each a
  kind from a fixed list with a zone (a box, or the whole plate) and a note: fog (lid condensation; plates
  are photographed face up with the lid on), blur, streak (smeared colonies, the zone of streakiness),
  contamination, satellites, overgrown, dried_out, bubbles, other. The finder does not count in a fog,
  streak, contamination, overgrown or bubbles zone unless the condition says so. With "examined": true
  the picture also lists what was looked for and not seen. Zones are outlined on both panels and the
  comments listed under the key. First used on 125: fog from 3 to 6 o'clock and the streak at 11 o'clock,
  both from Chris's own note on that plate.
