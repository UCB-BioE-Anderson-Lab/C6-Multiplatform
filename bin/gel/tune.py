#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Tune the gel toolkit's dials against what the gel shows, keeping every reason (c11 gel.tune).

    bin/gel/tune.py start PHOTO --out DIR [--params F] [--set DIAL=V ...] [--max 8] [--name PRESET]
    bin/gel/tune.py next DIR --note "<discrepancy, naming the DIAL>" ... --set DIAL=VALUE ...
    bin/gel/tune.py stop DIR [--matches] [--note "..."] [--name PRESET]
    bin/gel/tune.py show DIR

The loop of bin/plate/tune.py (Chris, msg 1a23c707c9a13b34), over bin/gel/call.py: run it, open the
overlay PNG beside the photo, write down the SPECIFIC discrepancies (a lane missed, the well row
called a band, a ladder band assigned the wrong size, the product called absent where it is plain),
choose the dial each implicates and by how much, re-run. `start` is iteration 0 (its --set are the
starting dials, EXPECTED_BP among them). Each `next` is one iteration: every --note is a discrepancy
read off the PREVIOUS iteration's overlay, and every dial changed must be named in a note.

DIR/tuning.json keeps every iteration: number, dials changed (from/to), present/absent lane counts and
each lane's call exactly as the tool returned them, the notes. The loop ends by `stop --matches`,
`stop` (given up), or `bounded` at --max iterations; every ending writes DIR/preset.json, the final
parameters in the shape --params takes.

No subcommand takes a count. The number reported is the algorithm's; the model's reading only
moved the dials.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "call.py")
TOOLS = {"call": TOOL, "isolate": os.path.join(HERE, "isolate.py"), "edges": os.path.join(HERE, "edges.py"),
         "wells": os.path.join(HERE, "wells.py")}
sys.path.insert(0, HERE)
from gelkit import PARAMS, resolve  # noqa: E402

DEFAULT_MAX = 8


def now():
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def die(msg):
    raise SystemExit("gel.tune: " + msg)


def load(d):
    p = os.path.join(d, "tuning.json")
    if not os.path.isfile(p):
        die("no tuning log at %s (run `start` first)" % p)
    with open(p) as f:
        return json.load(f)


def save(d, t):
    p = os.path.join(d, "tuning.json")
    with open(p + ".tmp", "w") as f:
        json.dump(t, f, indent=1)
    os.replace(p + ".tmp", p)


def run_tool(t, d, n, params_file, sets):
    """One run of the call tool into DIR/iter_NN; returns the iteration record (counts from the tool)."""
    sub = "iter_%02d" % n
    cmd = [sys.executable, TOOLS[t.get("stage_tool", "call")], *t["photos"], "--out", os.path.join(d, sub), "--json"]
    if params_file:
        cmd += ["--params", params_file]
    for s in sets:
        cmd += ["--set", s]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        die("gel.call failed on iteration %d: %s" % (n, (r.stderr or r.stdout).strip()[-400:]))
    res = json.loads(r.stdout)
    if t.get("stage_tool") == "edges":
        # what the loop reads: every straight edge numbered on the photo; once four are picked, the sides and the crop
        return {"n": n, "at": now(), "out": sub,
                "counts": {"edges": res["n_edges"], "picked": len(res.get("sides", []))},
                "flags": [] if res.get("found") else [res.get("why", "")],
                "edges": {k: res.get(k) for k in ("found", "sides", "corners", "corner_angles_deg")},
                "overlays": [res[k] for k in ("overlay", "gel") if k in res]}
    if t.get("stage_tool") == "wells":
        # what the loop reads: every row of repeated shapes numbered; once picked, the wells and the turn
        return {"n": n, "at": now(), "out": sub,
                "counts": {"rows": res["n_rows"], "shapes": res["n_shapes"], "wells": res.get("n_wells", 0)},
                "flags": [] if res.get("found") else [res.get("why", "")],
                "wells": {k: res.get(k) for k in ("found", "rows_picked", "kind", "turn_cw_deg", "dna_side", "dna_side_ratio",
                                                  "dna_side_sure", "wells")},
                "overlays": [res[k] for k in ("overlay", "oriented") if k in res]}
    if t.get("stage_tool") == "isolate":
        # what the loop reads: the overlay (range tinted, region outlined, four sides), the histogram, the crop
        return {"n": n, "at": now(), "out": sub,
                "counts": {"in_range_pct": round(100 * res["in_range_frac"]), "gel_pct": round(100 * res.get("gel_frac", 0)),
                           "regions": res["regions"]},
                "flags": [] if res.get("found") else ["not found: " + res.get("why", "")],
                "isolate": {k: res.get(k) for k in ("found", "corners", "quad_fill", "hue_peaks")},
                "overlays": [res[k] for k in ("overlay", "histogram", "gel") if k in res]}
    calls = res.get("call", [])
    counts = {"present": sum(1 for c in calls if c["present"]), "absent": sum(1 for c in calls if not c["present"])}
    return {"n": n, "at": now(), "out": sub, "counts": counts, "flags": [],
            "ladder": {k: res["ladder"].get(k) for k in ("ladder_lane", "rms_residual_frac", "error")},
            "calls": calls, "overlays": [res["overlay"]]}


def to_read(t, d, it):
    """What the model must open next: this iteration's overlays and the raw photos."""
    lines = ["iteration %d: %s" % (it["n"], ", ".join("%s %d" % kv for kv in it["counts"].items()))]
    lines += ["  flag: " + f for f in it["flags"]] or []
    ov = it["overlays"]
    for o in (ov.values() if isinstance(ov, dict) else ov):
        lines.append("  overlay: " + (o if os.path.isabs(o) else os.path.join(d, it["out"], o)))
    lines += ["  photo:   " + p for p in t["photos"]]
    if t["status"] == "open":
        left = t["max_iterations"] - it["n"] - 1
        lines.append("  read the overlay against the photo; then `next %s --note ... --set DIAL=V` (%d left), or "
                     "`stop %s --matches`" % (d, left, d))
    else:
        lines.append("  loop %s; preset: %s" % (t["status"], os.path.join(d, "preset.json")))
    return "\n".join(lines)


def close(t, d, status, name):
    last = t["iterations"][-1]
    with open(os.path.join(d, last["out"], "settings.json")) as f:
        s = json.load(f)
    t["status"], t["closed"] = status, now()
    preset = {"preset": name or t.get("name") or os.path.basename(os.path.abspath(d)),
              "matched": status == "matched", "status": status, "from_iteration": last["n"],
              "tuning_log": os.path.abspath(os.path.join(d, "tuning.json")),
              "tool_commit": s.get("commit"), "params": s["params"]}
    with open(os.path.join(d, "preset.json"), "w") as f:
        json.dump(preset, f, indent=1)


def cmd_start(a):
    d = a.out
    if os.path.exists(os.path.join(d, "tuning.json")):
        die("%s already holds a tuning log; continue it with `next`, or choose another --out" % d)
    if not os.path.isfile(a.photo):
        die("no such photo: %s" % a.photo)
    resolve(a.params, a.set, "gel.tune")  # an unknown dial is refused before anything runs
    if a.max < 1:
        die("--max must be at least 1")
    os.makedirs(d, exist_ok=True)
    t = {"tool": "bin/gel/tune.py", "stage_tool": a.tool, "clause": "Cortex runtime.md 2.95.8.2 (as plate.tune)", "started": now(),
         "photos": [os.path.abspath(a.photo)],
         "start_params": os.path.abspath(a.params) if a.params else None, "name": a.name,
         "max_iterations": a.max, "status": "open", "iterations": []}
    it = run_tool(t, d, 0, a.params, a.set)
    it["changed"], it["notes"] = {}, ["start: %s%s" % (a.params or "the tool's defaults", "".join(" " + x for x in a.set))]
    t["iterations"].append(it)
    save(d, t)
    print(to_read(t, d, it))


def cmd_next(a):
    d = a.dir
    t = load(d)
    if t["status"] != "open":
        die("this loop is closed (%s); start a new one to tune further" % t["status"])
    if not a.set:
        die("next needs at least one --set DIAL=VALUE (nothing to change means `stop --matches`)")
    if not a.note:
        die("a change needs a --note: the discrepancy seen on the overlay that justifies it")
    prev = t["iterations"][-1]
    prev_settings = os.path.join(d, prev["out"], "settings.json")
    with open(prev_settings) as f:
        before = json.load(f)["params"]
    new, _ = resolve(prev_settings, a.set)  # refuses an unknown dial by name
    text = " ".join(a.note)
    changed = {}
    for kv in a.set:
        k = kv.split("=", 1)[0]
        if not re.search(r"(?<![A-Z_])%s(?![A-Z_])" % re.escape(k), text):
            die("dial %s is changed but no --note names it; say which discrepancy implicates %s" % (k, k))
        changed[k] = {"from": before[k], "to": new[k]}
    if all(c["from"] == c["to"] for c in changed.values()):
        die("every --set leaves its dial where it was (%s)" % ", ".join(changed))
    n = prev["n"] + 1
    it = run_tool(t, d, n, prev_settings, a.set)
    it["changed"], it["notes"] = changed, list(a.note)
    t["iterations"].append(it)
    if n + 1 >= t["max_iterations"]:
        close(t, d, "bounded", None)
    save(d, t)
    print(to_read(t, d, it))


def cmd_stop(a):
    d = a.dir
    t = load(d)
    if t["status"] != "open":
        die("this loop is already closed (%s)" % t["status"])
    if a.matches and not a.note:
        die("--matches needs a --note saying what was checked on the overlay")
    t["iterations"][-1].setdefault("stop_notes", []).extend(a.note or [])
    close(t, d, "matched" if a.matches else "stopped", a.name)
    save(d, t)
    print(to_read(t, d, t["iterations"][-1]))


def cmd_show(a):
    t = load(a.dir)
    for it in t["iterations"]:
        ch = ", ".join("%s %s->%s" % (k, v["from"], v["to"]) for k, v in it["changed"].items()) or "-"
        print("%2d  %-40s  %s" % (it["n"], ch, ", ".join("%s %d" % kv for kv in it["counts"].items())))
        for n in it["notes"] + it.get("stop_notes", []):
            print("      note: " + n)
    print("status: %s (max %d)" % (t["status"], t["max_iterations"]))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sp = ap.add_subparsers(dest="cmd", required=True)
    s = sp.add_parser("start", help="iteration 0: run the tool with the defaults or --params")
    s.add_argument("photo")
    s.add_argument("--out", required=True)
    s.add_argument("--params", help="starting parameter file (a settings.json or preset.json)")
    s.add_argument("--set", action="append", default=[], metavar="DIAL=VALUE", help="starting dial, e.g. EXPECTED_BP=3600")
    s.add_argument("--max", type=int, default=DEFAULT_MAX, help="iterations allowed, counting iteration 0 (default %d)" % DEFAULT_MAX)
    s.add_argument("--name", help="preset name for the result")
    s.add_argument("--tool", choices=sorted(TOOLS), default="call",
                   help="what is tuned: 'call' (lanes, bands, sizes; the default), 'isolate' (the gel cut out by a colour range) "
                   "or 'edges' (every straight edge numbered; the gel cut along the four picked), or 'wells' (every row of repeated shapes numbered; the gel turned by the row picked)")
    s.set_defaults(fn=cmd_start)
    s = sp.add_parser("next", help="one iteration: discrepancy notes and the dials they implicate")
    s.add_argument("dir")
    s.add_argument("--note", action="append", default=[], help="a specific discrepancy; must name each dial changed")
    s.add_argument("--set", action="append", default=[], metavar="DIAL=VALUE", help="one of: " + ", ".join(PARAMS))
    s.set_defaults(fn=cmd_next)
    s = sp.add_parser("stop", help="close the loop and write preset.json")
    s.add_argument("dir")
    s.add_argument("--matches", action="store_true", help="the overlay matches the photo")
    s.add_argument("--note", action="append", default=[])
    s.add_argument("--name", help="preset name")
    s.set_defaults(fn=cmd_stop)
    s = sp.add_parser("show", help="the tuning log, one line per iteration")
    s.add_argument("dir")
    s.set_defaults(fn=cmd_show)
    a = ap.parse_args(argv)
    a.fn(a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
