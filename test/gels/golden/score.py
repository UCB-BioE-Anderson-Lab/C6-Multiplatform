#!/usr/bin/env python3
"""Score one gel.overlay run against Chris's golden answers (test/gels/golden/round1.json).

    python3 test/gels/golden/score.py RUN_DIR [--golden test/gels/golden/round1.json] [--json]

RUN_DIR holds one folder per photo stem, each with overlay_<stem>.json and settings.json
(bin/gel/overlay.py --json --out, as test/gels/results.py reads). A gel with no overlay is
'missing', never a fail or a pass. Each check is pass / fail / 'not scored' (the overlay has no
field for it, or the golden value is null), and carries the golden field's inferred flag, so a
score on his words is kept apart from a score on what Cortex inferred.

Lanes: the overlay's lane numbers are taken as wells counted from the left of its slab crop, so
golden offset k from the marker is overlay lane ladder_lane + k (marker left) or - k (marker right).
"""
import glob, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DESKEW_TOL = 5.0        # degrees
SIZE_TOL = 0.15         # as gelkit CALL_TOL_FRAC


def _row(field, gf, got, result, note=""):
    return {"field": field, "expected": gf.get("value") if isinstance(gf, dict) else gf, "got": got,
            "result": result, "inferred": bool(isinstance(gf, dict) and gf.get("inferred")), "note": note}


def _cmp(field, gf, got, ok=None):
    if not isinstance(gf, dict) or gf.get("value") is None:
        return _row(field, gf or {}, got, "not scored", "no golden value")
    if got is None:
        return _row(field, gf, got, "not scored", "the overlay has no value for this")
    return _row(field, gf, got, "pass" if (ok if ok is not None else got == gf["value"]) else "fail")


def score_gel(g, ov, settings, gels):
    if ov is None:
        return [{"field": "overlay", "expected": "a run", "got": None, "result": "missing", "inferred": False, "note": ""}]
    rows = []
    lad = ov.get("ladder") or {}
    mk = ov.get("marker")
    ll = mk.get("marker_lane") if isinstance(mk, dict) else lad.get("ladder_lane")  # gel.marker's lane when the run has one
    lanes = {l["lane"]: l for l in (ov.get("lanes") or {}).get("lanes", [])}
    calls = {c["lane"]: c for c in ov.get("call") or []}
    side = "none" if ll is None else ("left" if lanes.get(ll, {}).get("x_frac", 0) < 0.5 else "right")
    m = g["marker"]
    rows.append(_cmp("marker_side", m["side"], side))
    if "well_from_left" in m:
        rows.append(_cmp("marker_well", m["well_from_left"], ll))
    # rotation
    rot = g.get("rotation", {})
    rd = rot.get("rotate_dial")
    got_rot = (settings or {}).get("ROTATE")
    if rd is not None:
        want = dict(rd, value=rd["value"] or "0") if rd.get("value") is None and rd.get("basis") == "no rotation named" else rd
        rows.append(_cmp("rotate_dial", want, None if got_rot is None else str(got_rot)))
    if "deskew_ccw_deg" in rot:
        d = (ov.get("find") or {}).get("deskew_deg")
        rows.append(_cmp("deskew_ccw_deg", rot["deskew_ccw_deg"], d,
                         ok=d is not None and abs(d - rot["deskew_ccw_deg"]["value"]) <= DESKEW_TOL))
    # lanes
    gl = g.get("lanes")
    if isinstance(gl, str) and gl.startswith("same_as:"):
        gl = gels[gl.split(":", 1)[1]]["lanes"]
    if isinstance(gl, list):
        sign = -1 if m["side"]["value"] == "right" else 1
        for L in gl:
            p = L["product"]
            want_present = p["value"] in ("yes", "faint")
            if L["offset"] is None:           # no marker: any lane called present
                got = any(c.get("present") for c in calls.values())
                rows.append(_cmp("product (no marker)", dict(p, value=want_present), got))
                continue
            f = "lane%+d product" % L["offset"]
            if ll is None:
                rows.append(_row(f, p, None, "fail", "no ladder lane, so this lane cannot be placed"))
                continue
            lane = ll + sign * L["offset"]
            got = bool(calls.get(lane, {}).get("present")) if lane in lanes else None
            r = _cmp(f, dict(p, value=want_present), got)
            if got is None:
                r.update(result="fail", note="overlay lane %d does not exist" % lane)
            rows.append(r)
            for k in ("primer_dimer", "overloaded", "smeary"):
                if k in L:
                    rows.append(_cmp("lane%+d %s" % (L["offset"], k), L[k], calls.get(lane, {}).get(k)))
    for k in ("primer_dimer", "image_quality"):
        rows.append(_cmp(k, g.get(k), ov.get(k)))
    # sizable: the overlay sized a present lane within tolerance of the expected product
    bps = [c["bp"] for c in calls.values() if c.get("present") and c.get("bp")]
    sized = bool(lad.get("rms_residual_frac") is not None and bps)
    exp = gels.get("_expected_bp", 3600)
    near = any(abs(b - exp) <= SIZE_TOL * exp for b in bps)
    sz = g.get("sizable") or {}
    if sz.get("value") == "yes":
        rows.append(_cmp("sizable", dict(sz, value=True), near, ok=sized and near))
    elif sz.get("value") == "no":
        rows.append(_cmp("sizable", dict(sz, value=False), sized, ok=not sized))
    else:
        rows.append(_cmp("sizable", sz, sized))
    return rows


def score(golden, run):
    gels = dict(golden["gels"], _expected_bp=golden.get("expected_bp", 3600))
    out = {}
    for stem, g in golden["gels"].items():
        j = glob.glob(os.path.join(run, stem, "overlay_*.json"))
        s = os.path.join(run, stem, "settings.json")
        ov = json.load(open(j[0])) if j else None
        st = json.load(open(s)).get("params") if os.path.exists(s) else None
        out[stem] = score_gel(g, ov, st, gels)
    return out


def totals(res):
    t = {}
    for rows in res.values():
        for r in rows:
            k = (r["result"], "inferred" if r["inferred"] else "his words")
            t[k] = t.get(k, 0) + 1
    return t


def main(a):
    gold = os.path.join(HERE, "round1.json")
    if "--golden" in a:
        i = a.index("--golden"); gold = a[i + 1]; del a[i:i + 2]
    as_json = "--json" in a
    a = [x for x in a if x != "--json"]
    if len(a) != 1:
        sys.exit(__doc__)
    res = score(json.load(open(gold)), a[0])
    if as_json:
        print(json.dumps({"gels": res, "totals": {"%s / %s" % k: v for k, v in totals(res).items()}}, indent=1))
        return
    for stem, rows in res.items():
        print(stem)
        for r in rows:
            print("  %-24s %-10s expected %-8s got %-8s %s%s" % (r["field"], r["result"], r["expected"], r["got"],
                  "[inferred] " if r["inferred"] else "", r["note"]))
    print("TOTALS")
    for (res_, src), n in sorted(totals(res).items()):
        print("  %-10s %-10s %d" % (res_, src, n))


if __name__ == "__main__":
    main(sys.argv[1:])
