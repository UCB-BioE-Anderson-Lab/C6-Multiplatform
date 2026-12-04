#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""A converged preset lives beside the tool, with the loop that made it. Cortex runtime.md § 2.95.8.3.

    test/plate/test_tlib3_plate_preset.py

Offline for everything but the last check. `bin/plate/presets/tlib3-plate.json` must be a parameter set
`--params` takes, with every key a dial `bin/plate/colonies.py` knows; `bin/plate/presets/
tlib3-plate.tuning.json` must be the matched loop that produced it, and the preset's parameters
must be that loop's final iteration, not a hand-edit. When the s01 checkpoint photos are present
(they live in Pimar, not here), the preset is re-run on them and must give the counts and quality
flags the loop recorded.
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
TOOL = os.path.join(ROOT, "bin", "plate", "colonies.py")
PRESET = os.path.join(ROOT, "bin", "plate", "presets", "tlib3-plate.json")
LOG = os.path.join(ROOT, "bin", "plate", "presets", "tlib3-plate.tuning.json")
def _checkpoint(pattern="tlib3_ptlib3d_s3_transform_2026-12-03_*"):
    """The s01 checkpoint folder in Pimar, found by pattern: its real name carries the student's
    username, which this public repository does not (test/plates/MANIFEST.tsv uses pseudonyms)."""
    import glob
    hits = sorted(glob.glob(os.path.join(os.path.expanduser(
        "~/Documents/GitHub/Pimar/experiments/TPcon6/Tlib3/checkpoints"), pattern)))
    return hits[0] if hits else os.path.expanduser("~/Documents/GitHub/Pimar/(s01 checkpoint not present)")


PHOTOS = _checkpoint()

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except Exception as e:                                  # noqa: BLE001
        ok(False, "%s loads as JSON (%s)" % (os.path.relpath(path, ROOT), e))
        return None


spec = importlib.util.spec_from_file_location("plate_colonies", TOOL)
pc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pc)

ok(os.path.isfile(PRESET), "bin/plate/presets/tlib3-plate.json exists")
ok(os.path.isfile(LOG), "bin/plate/presets/tlib3-plate.tuning.json is beside it")
preset, log = load(PRESET) if os.path.isfile(PRESET) else None, load(LOG) if os.path.isfile(LOG) else None

if preset:
    ok(preset.get("preset") == "tlib3-plate", "the preset names itself tlib3-plate")
    params = preset.get("params")
    ok(isinstance(params, dict) and bool(params), "it is in the shape --params takes: {preset, params}")
    if isinstance(params, dict):
        unknown = [k for k in params if k not in pc.PARAMS]
        ok(not unknown, "every key is a dial plate_colonies knows (unknown: %s)" % (unknown or "none"))
        try:
            resolved, name = pc.resolve(PRESET)
            ok(name == "tlib3-plate", "plate_colonies.resolve reads it and reports its preset name")
            ok(all(resolved[k] == v for k, v in params.items()),
               "resolve applies every one of its values")
        except SystemExit as e:                             # noqa: BLE001
            ok(False, "plate_colonies.resolve accepts it (%s)" % e)

final = None
if log:
    ok(log.get("status") == "matched",
       "the tuning log is a matched loop, not an abandoned or bounded one (%s)" % log.get("status"))
    iters = log.get("iterations") or []
    ok(len(iters) > 1, "it has more than the first iteration (%d)" % len(iters))
    if iters:
        final = iters[-1]
        if preset and isinstance(preset.get("params"), dict):
            # replay the loop: its start, then every recorded change, must BE the preset
            # over the dials the preset names: dials added after it was tuned take their defaults,
            # which reproduce the algorithm it was tuned on
            replay = dict(log.get("start_params") or {k: pc.PARAMS[k] for k in preset["params"] if k in pc.PARAMS})
            for it in iters:
                for dial, mv in (it.get("changed") or {}).items():
                    replay[dial] = mv["to"]
            ok(replay == preset["params"],
               "the preset is what the loop's own changes add up to, not a hand-edit")

if final and preset and os.path.isdir(PHOTOS):
    names = [n for n in sorted(os.listdir(PHOTOS)) if n.lower().endswith(".jpg")]
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run(["python3", TOOL, *[os.path.join(PHOTOS, n) for n in names],
                            "--params", PRESET, "--out", d], capture_output=True, text=True)
        ok(r.returncode == 0, "the preset re-runs on the checkpoint photos (%s)" % r.stderr.strip()[-200:])
        if r.returncode == 0:
            counts = {}
            for c in load(os.path.join(d, "colonies.json")) or []:
                if c["phenotype"] != "unresolved":
                    counts[c["phenotype"]] = counts.get(c["phenotype"], 0) + 1
            counts["green"] = counts.get("green", 0) + counts.pop("fluorescent_only", 0)
            for k in ("green", "white", "intermediate", "other"):
                counts.setdefault(k, 0)
            ok(counts == final.get("counts"),
               "it gives the final iteration's counts (%s vs %s)" % (counts, final.get("counts")))
            q = load(os.path.join(d, "quality.json")) or {}
            ok(q.get("flags") == final.get("flags"),
               "and its quality flags (%s)" % (q.get("flags"),))
else:
    print("skip the re-run: %s not present" % PHOTOS)

print(("\n%d FAILED" % len(fails)) if fails else "\nall ok")
sys.exit(1 if fails else 0)
