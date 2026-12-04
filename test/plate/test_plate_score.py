"""plate.score: golden floors, missing plates and the tuning-log fallback (plate round 3, P2)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "plate"))
import score  # noqa: E402

D = os.path.join(os.path.dirname(__file__), "score")


def _rows():
    import json
    with open(os.path.join(D, "answers.json")) as f:
        g = json.load(f)
    rows, total = score.score(g, os.path.join(D, "results"))
    return {r["plate"]: r for r in rows}, total


def test_equality_and_floor():
    rows, _ = _rows()
    assert rows["p01"]["delta"] == {"green": 0, "white": 0}
    assert rows["p02"]["tool"] == {"green": 6, "white": 6}        # last tuning iteration, not the first
    assert rows["p02"]["delta"] == {"green": -1, "white": 0}       # >=3 met by 6
    assert rows["p03"]["delta"] == {"green": -1, "white": -1}      # >0 not met by 0
    assert rows["p05"]["delta"] == {"green": 0, "white": 0}        # >=3 met by exactly 3


def test_missing_is_not_zero():
    rows, total = _rows()
    assert rows["p04"].get("missing") and not rows["p04"]["scored"]
    assert total == {"scored": 4, "read": 4, "missing": [], "abs_delta": 3, "exact": 2}


def test_golden_parsing():
    assert score.parse_golden(">=3") == ("ge", 3)
    assert score.parse_golden(">0, many") == ("gt", 0)
    assert score.parse_golden(13) == ("eq", 13)
