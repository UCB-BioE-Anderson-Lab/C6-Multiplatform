# Gel image analysis: how band calling has been solved before

Survey written 2026-12-03 for plan 20261203T124220-632e G1, on Chris's instruction (msg
1a23d9e4be15d70f): "build out those skills in C6-Multiplatform based on a survey of open source
algorithms for this and then making your own parameter-adjustable toolkit for this task." This
survey is meant to decide what `bin/gel/` should contain. It is the gel counterpart of
`docs/PLATE-IMAGE-ANALYSIS.md`, and the toolkit is meant to follow that one's pattern: numpy + PIL,
named dials, per-run `settings.json`, presets beside the tool. The first job is the pP6 checkpoint
gel. Every lane there should carry one PCR product (~3.6 kb), so how widely its estimated size
spreads across gels is a direct measure of error (test set: `test/gels/MANIFEST.tsv`, G2).

**Read means source.** Every claim below comes from code that was read, at the file and function
named, unless it is marked *docs* or *not read*. The repositories were cloned shallow on 2026-12-03.

| Project | What was read |
|---|---|
| ImageJ Gel Analyzer | `ij/plugin/GelAnalyzer.java` (imagej/ImageJ master, in full); `ij/plugin/filter/BackgroundSubtracter.java` (rolling ball: options and `RollingBall` shrink rule) |
| GelJ (Heras et al. 2015) | github.com/joheras/gelj `src/ij/workspace/GelJ/`: `PreProcessing`, `LaneSegmentation`, `LaneBackground`, `BandSegmentation`, `LaneManager`, `Standards/{CurveCalibration,ComputeStandards}`, `LaneCompare/Utils`, `Dendogram`, `SaveLoad/Save` |
| PyElph 1.4 (Pavel & Vasile 2012) | github.com/BjornFJohansson/pyelph (mirror) `PyElph1.4/src/`: `analysis/{Lane,Bands,BackgroundSubstraction,PhylTree}.py`, `gui/{GelToolbar,OptionPanel}.py`, `DataStore` |
| GelGenie (Aquilina et al., UCL 2024) | github.com/mattaq31/GelGenie at 23fae2f: QuPath extension `qupath-gelgenie/.../{models/ModelRunner,models/GelGenieModel,tools/BandSorter,ui/TableController,ui/GelGeniePrefs,ui/UIController}.java`; Python `python-gelgenie/gelgenie/{segmentation/networks,segmentation/data_handling,classical_tools,segmentation/evaluation}` |
| photo51 (pratheekpandesha, browser JS) | `js/gelcore.js`, `js/ladders.js`, `app.js` |
| BandWagon (loselessss, PyQt) | `imaging.py`, `lanes.py`, `models.py`, `quantitation.py`, `presets.py`, `fileio.py` |
| EMSA-gel-analysis (PlutaB) | `gelanalyse.py` |
| dna-gel-electrophoresis-band-detector (HadarPur) | `lane_detection.py`, `evaluate.py`, `utils.py` |

Found but **not read**: `lobzinc/pyelph` (empty repository), `weenke/gel-analysis` and
`lyty1997/FluxGel` (both GelGenie derivatives), `benmkugler/Gel-Qualtification-BAD-`,
`gxcast/GEIM`, the gelquant repositories, and the western-blot densitometry tools. Commercial
packages (Image Lab, GelAnalyzer 19, TotalLab) are closed source and are not described here.

---

## ImageJ / Fiji Gel Analyzer

A manual, interactive tool. Several later tools build on its profile and rolling-ball code.

1. **Lanes**: the user draws a rectangle on lane 1 (`selectFirstLane`). If the rectangle is at
   least twice as wide as it is tall, the lanes are taken as horizontal. Each further lane must use
   the same size of rectangle (`selectNextLane` refuses otherwise), and its cross-axis offset is
   locked to lane 1's. The limit is 100 lanes. There is no automatic lane finding.
2. **Profile**: `plotLanes` calls `ProfilePlot` on each rectangle, which gives the **mean across
   the lane width** at each position along it. Optional inversion (`invertPeaks`, default on).
   Optional "uncalibrated OD", per pixel `log10(255/(255−v))` (`od()`).
3. **Background and peaks**: done by hand. The user draws a straight line across the base of each
   peak on the plot (`mouseReleased` burns the line in). A wand click then measures the closed area
   (`mousePressed`): `pixelCount + perimeter/2`, flagged "(error?)" if circularity is below 0.025.
   There is no automatic peak calling and no baseline model; the baseline is wherever the user drew
   the line.
4. **Output**: Area and Percent of the total of the clicked peaks (`displayPercentages`), and a
   "Lanes of …" image with numbered rectangles (`outlineLanes`).
5. **Rolling ball** is a separate command, `BackgroundSubtracter`. Settings: radius (default 50
   px), light background, separate colours, create background, **sliding paraboloid**, and disable
   3×3 presmoothing. The image is shrunk before the ball rolls: factor 1, 2, 4 or 8 for radius up
   to 10, 30, 100 or above, with the ball trimmed by 24 to 40% (`RollingBall`).

**Exposed**: vertical/horizontal plot scale, uncalibrated OD, label with percentages, invert peaks.
**Hard-coded**: everything else. **Not present**: ladder calibration, size estimation, smile,
saturation. **Settings recorded**: only global `Prefs` (`gel.options`, `gel.vscale`,
`gel.hscale`). Nothing goes with the results table.

## GelJ

An ImageJ fork for DNA fingerprinting: it compares band patterns between lanes and builds a
dendrogram.

- **Crop, rotate, invert, contrast**: manual, using ImageJ commands (`PreProcessing`).
  `Assistant` runs `Enhance Contrast saturated=0.35`. No automatic deskew.
- **Lanes** (`LaneSegmentation.run`): a whole-image column `ProfilePlot`, trimmed to its first and
  last value above 1, then an 11-point moving average and `MaximumFinder.findMinima(prominence 1)`.
  Lanes are full-height polygons between neighbouring valleys, inset 2 px. They can be edited by
  hand (`LaneManager`).
- **Background** (`LaneBackground`): ImageJ rolling ball on the lane ROI. Slider 0–100, default 50.
- **Bands** (`BandSegmentation.run`): the lane profile is the mean across the width.
  `MaximumFinder.findMaxima(prominence 2)`, keeping a peak only if its grey value is above
  `tolerance` (slider 25–255, default **150 absolute**). The profile is not smoothed:
  `movingaveragefilter` exists but is never called.
- **Ladder** (`Standards/CurveCalibration`, `ComputeStandards`): fits **bp, not log bp, against
  position** with ImageJ `CurveFitter`. The default is fit 12, which is Gaussian. The user can
  choose among 24 fits (linear, polynomial of degree 2–8, log, Rodbard, power, …). Ladders are
  stored as `standardfiles/*.marker` (bp), `*.pos` (ideal positions) and `*.info` (width, height,
  fit type).
- **Smile** (`computerflines`, `normaliselane`): **the only tool read that corrects lane-to-lane
  distortion from the ladders.** For each ladder band, its position is fitted against lane x
  across all ladder lanes (polynomial degree = number of ladder lanes − 2), then evaluated at each
  sample lane's centre. Each lane is then warped by a `SmoothingCubicSpline` so its ladder
  positions land on the ideal ones. With a single ladder lane, its positions are copied to every
  lane.
- **Intensity**: no per-band quantity. Whole-lane profiles are used only for profile similarity
  (Pearson, cosine, …).
- **Matching**: bands match within ± tolerance% (default 3) of the ladder's bp range. Similarity
  by Dice (default), Jaccard and others; Weka hierarchical clustering, UPGMA by default.
- **Settings recorded**: a `.zip` of serialized lanes and bands plus `.roi` files, and an embedded
  Derby database. A comparison stores its method, linkage and tolerance. **Detection settings
  (band threshold, ball radius) are not saved.**

## PyElph

Python 2 / wx. It assumes bright bands on a dark background and never inverts the image.

- **Crop and rotate**: manual (90/180/270 or a 1–359 slider). Transforms are logged to
  `dataStore.transform`.
- **Lanes** (`Lane.extractLanes`): profile = **column max**. Mean lane width comes from runs above
  min + 0.70·range, keeping runs within 0.75–1.25× of the mean. The threshold is then swept down
  to min + 0.15·range, accepting runs whose width is within `proc` (default 25%) of the mean. Only
  `proc` is exposed; 0.70 and 0.15 are hard-coded.
- **Background** (`BackgroundSubstraction.meanGapBackgroundLevels`): the row-wise mean of the gaps
  between lanes, subtracted and clipped at 0. **Bug**: `idx` is never incremented, so lane 0's
  background is used for every lane.
- **Bands** (`Bands.extractBands`): profile = row sum across the lane. A moving average of width
  2w+1 is applied `passes` times, plateaus are collapsed, and local maxima above `threshold ×
  lane width` are kept. Exposed: threshold (default 20), filter width (3), passes (10).
- **Ladder** (`extractWeightsModel`): `polyfit(log(bp), displacement, 1)`, inverted to give size.
  Requires the detected marker band count to equal the standard's. One marker lane only.
- **Matching and trees**: bands cluster within "Distance" % of image height (default 2), with no
  two from one lane. Dice; neighbour joining by default.
- **Settings recorded**: `DataStore.saveData` writes a text dump of transforms, lanes, band filter
  settings, weight model, marker and matches. This is the right idea, but the call that would write
  it is commented out and `loadData` is a stub.

## GelGenie

A U-Net segmentation model, run as a QuPath extension (Java). The Python package holds training
and research code.

- **Model**: `smp_UNet`, resnet18 encoder, 1 input channel, 2 classes (Background, Gel Band),
  argmax per pixel. Trained with Dice + cross-entropy, Adam at 1e-4, 600 epochs. Augmentations:
  flips, rotation up to ±30°, brightness or gamma, blur, noise, downscale, JPEG. Trained on
  dark-background gels only.
- **Preprocessing** (`ModelRunner`): 8-bit images are divided by 255. Others are rescaled from the
  0.1–99.9 percentile range. Optional inversion; `checkGelImageInversion` suggests it from Otsu.
  The whole image goes in at once, zero-padded to a multiple of 32. On the OpenCV path it is tiled
  at 1024 px with 64 px overlap.
- **Bands** (`findSplitROIs`): connected components of the mask, 8-connectivity. No minimum area
  and no splitting of merged bands.
- **Lanes** (`BandSorter.LabelBands`): a heuristic that groups bands by overlapping x-range from
  the left, labelled `L{lane}-{band}`. Its own TODO says it sometimes misses bands. There are no
  lane profiles.
- **Background** (`TableController.computeTableColumns`), three options, all off by default:
  global (the mean of user-drawn background patches; **bug**: several patches are summed rather
  than averaged), local (a ring 5 px wide around the bounding box, which does not exclude
  neighbouring bands), and rolling ball (ImageJ, radius 50, no paraboloid, presmoothing or corner
  correction).
- **Quantification**: raw volume (pixel sum in the mask) and each background-corrected volume,
  normalised to the image max, the lane max, or a chosen band.
- **Not present**: ladder calibration, size estimation, crop or deskew, smile, saturation.
- **Classical baselines** (Python only): multi-Otsu, and a Sobel watershed with Otsu-seeded
  thresholds lowered stepwise (`background_jump` 0.08). The older `band_measure.py` calls
  `find_peaks` on lane profiles (prominence 50).
- **Settings recorded**: the CSV holds the chosen columns only, with no model or settings. QuPath's
  history workflow records the calls and their flags. The model is pinned by HuggingFace revision
  and sha256 at download (`GelGenieModel`), **but that revision is never written into results**.

## photo51 (browser)

The most complete automatic DNA-gel pipeline found.

- **Deskew without rotating**: the slope of the well line is measured from the left and right
  thirds (ignored if |slope| > 0.05). Lanes are then sampled along the sheared line (`laneProfile`).
- **Wells and lanes**: wells are found from a well-score profile, and multiple rows of combs are
  supported (`pickRowGrid`). **Lane pitch comes from autocorrelation** of the column signal, with
  a harmonic check (`lanePitch`). Then a phase search (`placeLanes`) and snapping to the well
  imprint (`refineLanes`). Lane width is 60% of pitch (exposed).
- **Background**: a rolling-ball-like baseline per lane profile: moving min, then max (an opening),
  then a moving mean. The window is max(pitch·`bgWindowFrac`, 2.5 × well FWHM).
- **Bands**: Gaussian smooth (σ = max(0.8, pitch/50)), then greedy non-maximum suppression with
  minimum distance max(3, pitch/14). The height must exceed SNR × noise, where noise =
  30th percentile |signal| / 0.385. Peak positions are refined by parabolic interpolation.
- **Ladder** (`fitLadder`): **assigns ladder bands to sizes automatically**. It tries pairs of
  seed bands, maps linearly, refines quadratically, and scores matches within 0.035 log10 units
  while rewarding the known bright reference bands. Doublets closer than 6% are merged. The
  calibration is **piecewise-linear log10(bp) against migration**, with R² of a quadratic fit
  reported as QC. 15 built-in ladders (NEB, GeneRuler, Invitrogen, HyperLadder) plus
  `lab-ladders.json`.
- **Smile**: for sample lanes, log size is interpolated by lane x between the flanking ladders
  (`laneLogAt`).
- **Saturation**: **the only tool read that detects it.** It flags clipped extremes, reports the
  saturated fraction per band, and warns above 0.5%.
- **Quantification**: the band integrates outward until the signal stops falling or drops below
  max(5% of height, noise). For an absent band, a fixed window is integrated.
- **Settings recorded**: the XLSX export carries a Settings sheet (every parameter, lane pitch,
  timestamp) and a Ladder-fit sheet. The CSV export does not.

## BandWagon (PyQt; mainly westerns, with DNA presets)

- **Gel crop and geometry**: automatic quadrilateral (`find_gel_quad`: Otsu, close, polygon
  approximation, then `warpPerspective`). Rotate, fine-rotate, shear, trapezoid and crop are
  **recorded as an ordered list of ops** (`PIXEL_OPS`), and intensities are integrated from the
  *source* pixels mapped back through them (`SourceQuantitation`).
- **Smile**: **explicit**. Either a parabolic column shift (`apply_bow_correction`, amount ×
  ((x−w/2)/(w/2))²), or a PCHIP curve through clicked points (`apply_reference_curve`).
- **Lanes**: the user gives a lane count N. A column signal with a Gaussian background removed
  goes to `find_peaks` (prominence 0.12·range, width and distance as fractions of W/N). The
  fallback is a dynamic-programming partition with lane width 70–130% of W/N.
- **Background and bands** (`Lane.analyze`): 255 − row mean, Gaussian σ 0.7, subtract a
  `grey_opening` (window max(15, 12% of length)), then `find_peaks(prominence, distance)`. Band
  bounds are where the signal falls to 40% of the peak, clipped at the valleys.
- **Quantification** (`integrate_peak`): linear, mean or min baseline under each band. Area by sum,
  trapezoid, Simpson, PCHIP, or a Gaussian/Lorentzian/Voigt fit (NaN below R² 0.8).
- **Ladder** (`_compute_mw`): **PCHIP of log10(MW) against Rf**, using the band's top edge as its
  position. No extrapolation unless asked. Presets: NEB 1 kb, NEB 100 bp, λ/HindIII, protein.
- **Settings recorded**: a project zip (image, `project.json` with every analysis parameter,
  geometry ops, quantitation source). Results are **recomputed on load, not stored**. The CSV has
  no parameters.

## Smaller Python tools

- **EMSA-gel-analysis** (PlutaB): numpy + PIL only. Lanes from a smoothed column profile minus
  0.80 × a rolling 18th-percentile background, then a hand-written peak picker with floors set by
  percentiles. A per-lane linear baseline from the 20th percentile at each end. No band calling
  and no ladder. **It copies the script itself into every output folder** as its record of
  settings, which is crude but complete.
- **dna-gel-electrophoresis-band-detector** (HadarPur): CLAHE (2.0, 8×8), then `find_peaks`
  (prominence 0.03) on the column mean for lanes and the row mean for bands. Fixed 20 px strips.
  It is a benchmark harness against the unirioja lane-annotation dataset, scored with a 30 px
  tolerance (`evaluate.py`). Nothing else.

---

## Stage × project

| Stage | ImageJ | GelJ | PyElph | GelGenie | photo51 | BandWagon |
|---|---|---|---|---|---|---|
| Gel crop | manual | manual | manual | – | – | auto quad + warp |
| Deskew / rotation | manual | manual free angle | manual | – | well-line slope, sheared sampling | rotate, fine-rotate, shear, trapezoid ops |
| Inversion | `invertPeaks` | checkbox | never (bright bands assumed) | toggle + Otsu guess | auto | toggle |
| Lane detection | drawn rectangles, equal size | column profile, smoothed 11, valleys | column max, threshold sweep, width consistency | groups segmented bands by x overlap | wells + autocorrelation pitch + phase | given N, column `find_peaks` + DP fallback |
| Lane profile | mean across width | mean across width | sum across width | none | sampled strip, 60% pitch | mean across width |
| Background | user-drawn baseline; rolling ball separate (r 50, paraboloid option) | rolling ball r 50 | inter-lane gap mean (buggy) | global / local ring / rolling ball | opening + mean, window from pitch | `grey_opening` + per-band linear baseline |
| Band detection | manual wand on plot | `findMaxima` prom 2 + absolute grey 150 | repeated moving average + local max > thr·width | U-Net mask, connected components | Gaussian + NMS + SNR on robust noise, parabolic refine | Gaussian + `find_peaks` |
| Ladder fit | – | bp vs position, 24 fits, default Gaussian | linear log(bp) vs distance | – | auto band assignment; piecewise-linear log10 bp | PCHIP log10 MW vs Rf |
| Size of unknown | – | from warped positions | exp(polyval) | – | interpolate between flanking ladders | PCHIP, no extrapolation default |
| Smile / curvature | – | **ladder-to-ladder fit + spline warp per lane** | – | – | interpolate by lane x | **parabolic bow or clicked PCHIP curve** |
| Intensity | clicked area, % of total | none per band | none | mask volume, raw + 3 corrections | integrate to noise floor | many integrators + baselines |
| Saturation | – | – | – | – | **clipped fraction per band, warns > 0.5%** | – |
| Overlay for QC | lane outline image, plot | GUI | GUI | QuPath annotations, seg map TIFF | annotated PNG | annotated image |
| Settings recorded | global Prefs only | comparison settings only; detection not saved | text dump (call commented out) | QuPath history; no model revision in output | XLSX Settings sheet | project.json, all params + geometry ops |

---

## What to borrow

1. **Lane pitch by autocorrelation, then phase, then snap to wells** (photo51). Lane centres on a
   comb are evenly spaced, so a single periodic estimate is more robust than picking valleys one by
   one (GelJ) or sweeping a threshold (PyElph), especially when a pP6 lane is empty. BandWagon's
   "lane count N" is a useful optional dial: the checkpoint runbook knows how many lanes were
   loaded.
2. **Deskew by measuring the well-line slope** (photo51). It costs almost nothing and is
   inspectable. Phone photos of the gel doc are rotated a few degrees. Rotating the image itself (with
   BandWagon's crop quad when the gel edge is visible) is the more general tool. Record it as an op.
3. **Background as a morphological opening of the lane profile** (photo51, BandWagon), with the
   window stated relative to lane pitch or band width rather than in pixels. This is ImageJ's
   rolling ball in one dimension, and needs only numpy. Keep the 2-D rolling ball (radius,
   paraboloid option) as an alternative value of the same dial.
4. **Band calling as smoothed-profile peaks above k × robust noise, with parabolic refinement**
   (photo51). Threshold in noise units, not absolute grey levels (GelJ's 150 and PyElph's 20 do not
   transfer between exposures). The plate tool already thresholds in MAD units.
5. **Ladder fit as monotone interpolation of log10(bp) against migration**: piecewise-linear
   (photo51) or PCHIP (BandWagon). Report the fit residual per ladder band. Refuse to extrapolate
   by default, and flag a size outside the ladder. GelJ's default (Gaussian of bp) and PyElph's
   single straight line are the cautionary examples. A 3.6 kb product sits in the compressed upper
   part of a 1 kb ladder, so one global line is too stiff there.
6. **Automatic ladder band assignment** (photo51 `fitLadder`): the ladder is a known pattern with
   known bright reference bands (3 kb in the NEB 1 kb ladder), so a pattern match with a score
   beats asking for equal band counts (PyElph refuses otherwise). The lab's ladders go in a
   ladders file beside the presets.
7. **Smile correction from the ladders** (GelJ `computerflines`): where there are two or more
   ladder lanes, fit each ladder band's position against lane x and evaluate at each sample lane.
   With one ladder, BandWagon's parabolic bow is a dial. With none, say so on the overlay rather
   than pretend.
8. **Saturation flag per band** (photo51). A clipped band's volume is a floor, not a measurement,
   and gel-doc phone photos clip often.
9. **Geometry as an ordered op list, with quantification back on the source pixels** (BandWagon
   `PIXEL_OPS` and `SourceQuantitation`). This is the "chain" gap identified in the plate survey.
10. **Benchmark harness against annotated lanes** (HadarPur `evaluate.py`): score lane centres
    within a tolerance. For us the ground truth is the pP6 constraint itself: one product size per
    lane.

## What to do differently, given an LLM reads the overlay and turns the dials

- **No segmentation model at the core.** GelGenie's U-Net finds band pixels well, but it gives no
  lanes, sizes or saturation, and when it is wrong the only remedy is retraining. Every decision in
  ours stays a named rule with a dial (as in the plate toolkit), so that a mismatch seen on the
  overlay can be traced to one dial. A model mask could later serve as an *optional* cross-check
  layer, but it would not be the caller.
- **The overlay draws the reasoning at each stage**: the detected well line and slope, lane strips
  with their numbers, each lane's profile with its background curve and called peaks drawn beside
  it, peaks rejected for low SNR in a different colour, ladder bands labelled with their assigned bp
  and residual, the estimated size printed on each sample band, and saturated pixels painted.
  ImageJ's plots-beside-lanes layout is the right picture; ours is generated, not clicked.
- **Manual steps become dials with a default.** ImageJ, GelJ and PyElph rely on a person drawing
  lanes, baselines and crops. Here those become a dial that the reader can override after seeing
  the overlay (e.g. `LANES=12`, `LANE_X0`, `PITCH`), and the override is recorded.
- **Sweeps are contact sheets, not inner loops.** photo51 searches ladder assignments and lane
  phase internally. That is acceptable where the score is objective. For dials like SNR or
  background window, a sweep renders overlays across the range, and the choice goes into the preset
  with a note, as `plate.tune` does.
- **Settings recorded in full, every run.** Of the tools read, only BandWagon (project.json) and
  photo51 (XLSX sheet) save every parameter, and neither records an input hash or code version.
  GelGenie omits the model revision. Ours writes `settings.json` with the resolved dials, preset,
  op chain, ladder definition, git commit and image sha256, as the plate toolkit already does.
- **The pP6 constraint is the benchmark.** One expected product (~3.6 kb) in every sample lane
  turns the archive into a test set without annotation: the error is the spread of estimated sizes
  across gels and lanes, plus the miss rate (lanes with no band called near 3.6 kb). A
  `pp6-gel` preset counts as done when it holds on gels it was not tuned on.
- **Dependencies: numpy + PIL only**, as in `bin/plate/platekit.py`. scipy and scikit-image are not
  installed on the mini, so `find_peaks`, PCHIP and `grey_opening` get small numpy versions
  (EMSA-gel-analysis shows a whole gel pipeline in numpy + PIL is feasible).

## The marker lane, as its own stage (2026-12-04)

Chris, msg 1a241cb9528df8cb: *"an independent skill ... just for detecting the marker lane since
each image has it."* `gel.marker` (bin/gel/marker.py) runs after lanes and background and says which
lane is the ladder, its side and a confidence, or none. A ladder is many bands spread evenly down
one lane; a pP6 sample lane is one or two bands and a primer dimer at the bottom (not counted). Score
per lane = bands x span / (1 + gap CV), each threshold a MARKER_* dial. `gel.ladder` fits the
ladder on that lane by default (LADDER_LANE=marker; 'auto' is the old best-fit search over every
lane, which put the ladder on a sample lane in G5). Round-1 score is in sharables/gel.marker_lane.json.

## Orientation, crop and image quality (2026-12-04)

Chris's round-1 answers (msg 1a241cb9528df8cb): three photos *"turned 90 degrees
counterclockwise"* (his items 4, 7, 9), one to *"rotate 30 deg ccw"* (10), one to *"zoom in and
crop, rotate 15 cw"* (13), and five *"very blurry"*, *"bad image"* or *"horrible image"* (3, 6, 7,
12, 14). `gel.find` now decides these itself, each with a dial, and says what it decided:

- **Quarter turn.** `ROTATE=auto` (pp6-gel default) measures how periodic the column profile and
  the row profile are (lanes are evenly spaced, band rows are not; `ROTATE_PERIOD_MIN` and
  `ROTATE_MARGIN`). When the rows are the periodic axis the gel is turned; `ROTATE_TURNED` (270,
  wells on the left, as on every turned pP6 photo seen) says which way back. 0/90/180/270 still
  fix it by hand. `find.rotate` in the run's JSON is the turn applied.
- **Larger skews.** `DESKEW_MAX_DEG` up to 35 (pp6-gel: 35), searched coarse (`DESKEW_COARSE_DEG`)
  then at `DESKEW_STEP_DEG` around the best.
- **Crop to the slab.** `GEL_CROP=slab` takes the 'auto' box, then keeps the longest run of
  columns, then rows, that are not mostly white (`CROP_WHITE`, `CROP_WHITE_FRAC`), so a white label,
  paper key or screen frame beside the gel falls outside.
- **Image quality.** `gel.find` reports `quality`: a focus measure (`sharpness`, the mean of the
  steepest band edges in the row profile over the band's height, so it does not depend on
  exposure) and `contrast` (lane signal p99 minus median, over robust noise). Below `QUALITY_MIN_SHARP` the photo is
  `blurry`; below `QUALITY_MIN_CONTRAST` it is `bad`; otherwise `good`. A photo not `good` is
  reported as such and **not sized**: `gel.call` returns presence but no bp, and the overlay header
  says why (`QUALITY_GATE=no` sizes it anyway). Scored against round1.json's image_quality.

**Round-1 score (G3).** Quality: 6 of 10 rated gels right; his two 'very blurry' (03, 06) are
called blurry and not sized; his 'bad' 08, 16, 18 and 'blurry' 20 are called good (their contrast,
2.2 to 2.3, is no lower than good gels'; 20's sharp labels hide its blurred bands). Quarter turn:
**not working.** The periodicity measure found 1 of 3 turned photos (11) and turned 06 and 23
falsely; on a synthetic gel it reads band rows as more periodic than lanes. Its two tests are
strict xfail, and pp6-gel keeps ROTATE=0. `GEL_CROP=slab` with `DESKEW_MAX_DEG=35` scored one
inferred check worse than the preset (27+11 pass vs 27+12), so the preset is unchanged.

## Band classes per lane (2026-12-04)

Chris's round-1 reads (msg 1a241cb9528df8cb) name what is in a sample lane: the ~3.6 kb product
(*"faint band of the correct size and good tightness"*, *"smeary though correctly-sized"*, *"very
overloaded and thus smeary"*), *"a heavy smaller band"* (item 1, lane 5), and *"the primer dimer
band at the bottom"*. `gel.call` reports each, per lane, with a dial for every threshold:

- **Product**: `present`, its `bp` from the marker fit (withheld when the image is not good, as
  before), and `product_class`: `overloaded` (saturated, or volume at least `OVERLOAD_X_MEDIAN`
  times the median product of the gel's present lanes), else `faint` (SNR below `FAINT_SNR`, or
  volume at most `FAINT_X_MEDIAN` times that median), else `tight`.
- **Primer dimer**: `primer_dimer` `yes`/`no`: a band in the bottom `DIMER_FRAC` of the slab with
  SNR at least `DIMER_MIN_SNR`. The gel's own `primer_dimer` is `yes` when any non-marker lane has one.
- **Smear**: `smeary` true when the product's width at half height is over `SMEAR_WIDTH_FRAC` of the
  slab height, or the lane's mean raw signal between its product (or the wells) and the dimer zone
  stands above the slab background (`SMEAR_BG_PCT` percentile) by `SMEAR_LEVEL_FRAC` of the lane's
  strongest band. `overloaded` true for an overloaded product.
- **Extra bands**: `extra_bands`, every other band (not the product, not the dimer) with its bp
  (or y when unsized), SNR and volume relative to the product.

`score.py` scores `primer_dimer`, `smeary` and `overloaded` per lane and for the gel against
round1.json.
