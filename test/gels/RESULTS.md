# Gel toolkit benchmark on the pP6 test set

Built by `test/gels/results.py` from a run of `bin/gel/overlay.py --params bin/gel/presets/default.json` over `test/gels/set/` (MANIFEST.tsv `test_set` rows). Every pP6 gel carries the same PCR product (~3.6 kb), so the spread of its estimated size across gels is the error (Chris, msg 1a23d9e4be15d70f). No golden fixtures yet. 'reviewed' means the overlay was read against the photo under this preset; lanes visible is that reader's count of sample + ladder lanes. Ladder rms is the fit residual as a fraction of bp.

**Product size spread** over 17 of 24 gels with a call: mean 3643 bp, SD 252 bp (CV 6.9%), range 3193 to 4052.

| gel | product bp (median) | lanes called present (bp) | ladder fit | lanes found | lanes visible | overlay | note |
|---|---|---|---|---|---|---|---|
| 01_clean-blue-many-lanes | 3723 | 3164, 3771, 3723 | lane 1, 6 bands, rms 2.0% | 4 | ? | not reviewed |  |
| 02_clean-blue-labelled-note | 3781 | 3814, 3749 | lane 1, 10 bands, rms 9.0% | 3 | ? | not reviewed |  |
| 03_clean-blue-tilted-slab | none | - | lane 3, 5 bands, rms 0.7% | 3 | ? | not reviewed |  |
| 04_imager-gray-ladder-arrowed | 4052 | 4064, 4041 | lane 2, 11 bands, rms 9.3% | 7 | ? | not reviewed |  |
| 05_imager-gray-tape-label | 3823 | 3359, 3960, 3998, 3939, 3777, 3334, 3869, 3341 | lane 7, 6 bands, rms 1.5% | 11 | ? | not reviewed |  |
| 06_faint-blurred | none | - | lane 2, 5 bands, rms 3.6% | 3 | ? | not reviewed |  |
| 07_faint-single-band | none | - | no ladder fit | 1 | ? | not reviewed |  |
| 08_very-faint | 3378 | 3255, 3502 | lane 2, 8 bands, rms 6.1% | 3 | ? | not reviewed |  |
| 09_smeared-lanes | 3543 | 3417, 3670 | lane 3, 7 bands, rms 5.1% | 4 | ? | not reviewed |  |
| 10_smeared-ladder-rows | none | - | no ladder fit | 3 | ? | not reviewed |  |
| 11_rotated-90-paper-key | 3411 | 3759, 3063 | lane 4, 7 bands, rms 2.6% | 4 | ? | not reviewed |  |
| 12_skewed-perspective | 3585 | 3585, 3212, 3627 | lane 2, 7 bands, rms 6.6% | 4 | ? | not reviewed |  |
| 13_skewed-dim-corner | none | - | lane 1, 7 bands, rms 4.1% | 2 | ? | not reviewed |  |
| 14_saturated-green | 4030 | 4030 | lane 2, 7 bands, rms 4.5% | 2 | ? | not reviewed |  |
| 15_saturated-yellow-bg | none | - | lane 2, 7 bands, rms 7.0% | 2 | ? | not reviewed |  |
| 16_glare-hotspot | 3934 | 3934 | lane 4, 8 bands, rms 6.5% | 6 | ? | not reviewed |  |
| 17_glare-white-light | none | - | no ladder fit | 2 | ? | not reviewed |  |
| 18_photo-of-screen | 3240 | 3250, 3230 | lane 2, 9 bands, rms 6.5% | 3 | ? | not reviewed |  |
| 19_green-cast | 3905 | 3905 | lane 4, 9 bands, rms 3.6% | 4 | ? | not reviewed |  |
| 20_ladder-named-on-slab | 3565 | 3254, 3877 | lane 2, 8 bands, rms 6.2% | 6 | ? | not reviewed |  |
| 21_many-lanes-ruler-label | 3513 | 3462, 3564 | lane 3, 7 bands, rms 3.0% | 3 | ? | not reviewed |  |
| 22_zip-dim-two-lanes-mw-label | 3515 | 3439, 3107, 3592, 3676 | lane 5, 8 bands, rms 2.8% | 6 | ? | not reviewed |  |
| 23_zip-very-dark-marker-label | 3193 | 3193 | lane 2, 8 bands, rms 7.4% | 2 | ? | not reviewed |  |
| 24_zip-uv-glare-many-lanes | 3745 | 3894, 3597 | lane 5, 9 bands, rms 5.2% | 5 | ? | not reviewed |  |
