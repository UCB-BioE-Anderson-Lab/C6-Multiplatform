# Gel toolkit benchmark on the pP6 test set

Built by `test/gels/results.py` from a run of `bin/gel/overlay.py --params bin/gel/presets/pp6-gel.json` over `test/gels/set/` (MANIFEST.tsv `test_set` rows). Every pP6 gel carries the same PCR product (~3.6 kb), so the spread of its estimated size across gels is the error (Chris, msg 1a23d9e4be15d70f). No golden fixtures yet. 'reviewed' means the overlay was read against the photo under this preset; lanes visible is that reader's count of sample + ladder lanes. Ladder rms is the fit residual as a fraction of bp.

**Product size spread** over 21 of 24 gels with a call: mean 3520 bp, SD 327 bp (CV 9.3%), range 3080 to 4006.

**Read this first: the spread above is not yet an error measure.** All 3 gels whose overlay was read under pp6-gel (01, 03, 05) are wrong, and wrong the same two ways, so most 'present' calls in the table are on something that is not the product:
1. **The slab is not found** (05, 21, and 01's side walls): `slab_box` takes a label, tape or the imager frame as slab, lanes land on it, and bands are called above the wells. This is the miss to fix next, in code (`gelkit.slab_box`), with one of these photos as the red test.
2. **The ladder lane is picked as the best-fitting strip** (`LADDER_LANE=auto`) and on every read gel it was a sample lane or a wall, never the marker. A label-strip or 'leftmost loaded lane' rule, or a per-gel LADDER_LANE, is needed before sizes mean anything.
3. **Photos turned a quarter** (11, 21): fixed in code this step with the ROTATE dial (`test/gel/test_gel_rotate.py`, seen red first); the preset cannot know a photo's turn, so it is set per photo.

Preset `bin/gel/presets/pp6-gel.json` (tuned with gel.tune on 03, log `pp6-gel.tuning-03.json`) changes DESKEW_MAX_DEG 5 to 20 and LANE_PITCH_MAX_FRAC 0.35 to 0.2, which fixed 03's tilt and lane count. With defaults: 17 gels called, SD 252 bp; with pp6-gel: 21 called, SD 327 bp. Neither is trustworthy until 1 and 2 are fixed.

| gel | product bp (median) | lanes called present (bp) | ladder fit | lanes found | lanes visible | overlay | note |
|---|---|---|---|---|---|---|---|
| 01_clean-blue-many-lanes | 3775 | 3775, 3695, 4017 | lane 3, 9 bands, rms 4.7% | 5 | 5 loaded of 7 wells (ladder in well 2) | reviewed | WRONG: slab crop takes the gel's side walls as lanes 1 and 5; ladder put on sample well 4 (lane 3); 'present' on lane 1 is the wall above the wells. Product sizes not usable. |
| 02_clean-blue-labelled-note | 3948 | 3943, 3954 | lane 4, 6 bands, rms 0.9% | 5 | ? | not reviewed |  |
| 03_clean-blue-tilted-slab | 3605 | 3403, 3808 | lane 4, 6 bands, rms 5.2% | 4 | 4 (ladder lane 1) | reviewed | WRONG: deskew right (15.5 deg) but lane 1 is off the slab and the ladder is put on sample lane 4; the real ladder is blurred to 2 bands and cannot be fitted. Not sizable from this photo. |
| 04_imager-gray-ladder-arrowed | 3129 | 3129 | lane 4, 9 bands, rms 5.6% | 9 | ? | not reviewed |  |
| 05_imager-gray-tape-label | 3823 | 3359, 3960, 3998, 3939, 3777, 3334, 3869, 3341 | lane 7, 6 bands, rms 1.5% | 11 | 3 loaded of 5 wells (ladder well 1) | reviewed | WRONG: slab not found (whole screenshot used, 11 lanes on the frame); every 'present' is on the tape label above the wells; the two real product bands are not called. |
| 06_faint-blurred | none | - | no ladder fit | 3 | ? | not reviewed |  |
| 07_faint-single-band | none | - | no ladder fit | 1 | ? | not reviewed |  |
| 08_very-faint | 3563 | 3563 | lane 2, 8 bands, rms 2.2% | 7 | ? | not reviewed |  |
| 09_smeared-lanes | 3119 | 3119 | lane 1, 8 bands, rms 3.5% | 6 | ? | not reviewed |  |
| 10_smeared-ladder-rows | none | - | no ladder fit | 9 | ? | not reviewed |  |
| 11_rotated-90-paper-key | 3935 | 3935 | lane 3, 11 bands, rms 10.5% | 5 | ? | not reviewed |  |
| 12_skewed-perspective | 3484 | 3833, 3136 | lane 3, 7 bands, rms 6.1% | 4 | ? | not reviewed |  |
| 13_skewed-dim-corner | 3118 | 3118 | lane 3, 7 bands, rms 2.9% | 5 | ? | not reviewed |  |
| 14_saturated-green | 3765 | 4015, 3515 | lane 3, 10 bands, rms 9.2% | 4 | ? | not reviewed |  |
| 15_saturated-yellow-bg | 3856 | 4041, 3857, 3856, 3399 | lane 2, 5 bands, rms 1.2% | 7 | ? | not reviewed |  |
| 16_glare-hotspot | 3934 | 3934 | lane 4, 8 bands, rms 6.5% | 6 | ? | not reviewed |  |
| 17_glare-white-light | 3116 | 3702, 3084, 3116 | lane 4, 6 bands, rms 2.6% | 5 | ? | not reviewed |  |
| 18_photo-of-screen | 3448 | 4042, 3340, 3448, 3862, 3363 | lane 6, 10 bands, rms 6.0% | 10 | ? | not reviewed |  |
| 19_green-cast | 3544 | 3306, 3836, 3544, 3656, 3498 | lane 3, 8 bands, rms 4.7% | 8 | ? | not reviewed |  |
| 20_ladder-named-on-slab | 4006 | 3454, 4006, 4095 | lane 3, 7 bands, rms 4.8% | 10 | ? | not reviewed |  |
| 21_many-lanes-ruler-label | 3423 | 4083, 3093, 3725, 3423, 3306 | lane 7, 9 bands, rms 3.5% | 11 | 6 (MW + 5), wells on the left | not reviewed | WRONG under default: photo turned a quarter (wells on the left), label strip taken as the slab; needs ROTATE=270 (new dial) and a crop. Not read under pp6-gel. |
| 22_zip-dim-two-lanes-mw-label | 3080 | 3080 | lane 4, 8 bands, rms 3.3% | 5 | ? | not reviewed |  |
| 23_zip-very-dark-marker-label | 3110 | 3104, 3091, 3255, 3117 | lane 4, 8 bands, rms 5.3% | 7 | ? | not reviewed |  |
| 24_zip-uv-glare-many-lanes | 3159 | 3103, 3233, 3159 | lane 6, 9 bands, rms 6.3% | 7 | ? | not reviewed |  |
