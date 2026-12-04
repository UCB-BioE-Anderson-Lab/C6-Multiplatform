"""gel golden score: an overlay run's JSON against Chris's round-1 answers (test/gels/golden/round1.json)."""
import json
import os
import sys

HERE = os.path.dirname(__file__)
sys.path.insert(0, HERE)
import score  # noqa: E402

GOLD = json.load(open(os.path.join(HERE, "round1.json")))


def _ov(lanes, ladder_lane, present, deskew=0.0, bp=3600):
    xs = [(i + 0.5) / lanes for i in range(lanes)]
    return {"find": {"deskew_deg": deskew},
            "lanes": {"lanes": [{"lane": i + 1, "x_frac": x} for i, x in enumerate(xs)]},
            "ladder": {"ladder_lane": ladder_lane, "rms_residual_frac": 0.02} if ladder_lane else None,
            "call": [{"lane": l, "present": True, "bp": bp} for l in present]}


def _by(rows):
    return {r["field"]: r for r in rows}


def test_right_answer_passes_wrong_marker_fails():
    g = GOLD["gels"]["01_clean-blue-many-lanes"]
    good = _by(score.score_gel(g, _ov(7, 2, [3, 4, 5, 6]), {"ROTATE": "0"}, GOLD["gels"]))
    assert good["marker_side"]["result"] == "pass"
    assert good["marker_well"]["result"] == "pass"
    assert good["lane+1 product"]["result"] == "pass"
    assert good["rotate_dial"]["result"] == "pass"
    assert good["primer_dimer"]["result"] == "not scored"   # the overlay has no primer-dimer call
    bad = _by(score.score_gel(g, _ov(7, 4, [2]), {"ROTATE": "0"}, GOLD["gels"]))
    assert bad["marker_well"]["result"] == "fail"


def test_inferred_fields_are_tagged():
    g = GOLD["gels"]["01_clean-blue-many-lanes"]
    rows = _by(score.score_gel(g, _ov(7, 2, [3, 4, 5, 6]), {"ROTATE": "0"}, GOLD["gels"]))
    assert rows["marker_side"]["inferred"] is False
    assert rows["sizable"]["inferred"] is True


def test_right_marker_counts_leftwards_and_rotation():
    g = GOLD["gels"]["12_skewed-perspective"]
    rows = _by(score.score_gel(g, _ov(3, 3, [1, 2], deskew=29.0), {"ROTATE": "0"}, GOLD["gels"]))
    assert rows["marker_side"]["result"] == "pass"
    assert rows["lane+1 product"]["result"] == "pass"     # lane 2, left of the marker in lane 3
    assert rows["deskew_ccw_deg"]["result"] == "pass"
    g4 = GOLD["gels"]["04_imager-gray-ladder-arrowed"]
    assert _by(score.score_gel(g4, _ov(3, 1, [3]), {"ROTATE": "0"}, GOLD["gels"]))["rotate_dial"]["result"] == "fail"


def test_no_marker_and_missing_overlay():
    g = GOLD["gels"]["23_zip-very-dark-marker-label"]
    rows = _by(score.score_gel(g, _ov(1, None, [1]), {}, GOLD["gels"]))
    assert rows["marker_side"]["result"] == "pass"
    assert rows["rotate_dial"]["result"] == "not scored"   # no settings: could not look, not a pass
    miss = score.score_gel(g, None, None, GOLD["gels"])
    assert miss[0]["result"] == "missing"


def test_same_gel_lanes_resolve():
    g = GOLD["gels"]["02_clean-blue-labelled-note"]
    rows = _by(score.score_gel(g, _ov(7, 2, [3, 4, 5, 6]), {"ROTATE": "0"}, GOLD["gels"]))
    assert rows["lane+1 product"]["result"] == "pass"
