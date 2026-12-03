#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The plate tuning loop moves dials, never counts, and keeps its reasons. Cortex runtime.md § 2.95.8.2.

    test/plate/test_plate_tune.py

Offline, on the synthetic plate of test/plate/test_plate_colonies.py. A change with no note, or a dial no
note names, is refused; each iteration's counts are the tool's own for its settings.json; the
iteration limit closes the loop and a closed loop refuses `next`; preset.json re-run through the
tool gives the final iteration's counts; no subcommand accepts a count.
"""
import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from test_plate_colonies import TOOL, _plate  # noqa: E402

TUNE = os.path.join(os.path.dirname(TOOL), "tune.py")
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def tune(*args):
    r = subprocess.run([sys.executable, TUNE, *args], capture_output=True, text=True)
    return r, r.stdout + r.stderr


def counts_of(settings, photos):
    r = subprocess.run([sys.executable, TOOL, *photos, "--out", tempfile.mkdtemp(), "--params", settings, "--json"],
                       capture_output=True, text=True)
    try:
        return json.loads(r.stdout).get("counts")
    except ValueError:
        return None


def log(d):
    p = os.path.join(d, "tuning.json")
    return json.load(open(p)) if os.path.isfile(p) else {}


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "checkpoint")
        os.makedirs(src)
        a, b = os.path.join(src, "IMG_1.JPG"), os.path.join(src, "IMG_2.JPG")
        _plate(a, blue=False, rot_deg=6, shift=(40, -30))
        _plate(b, blue=True)
        d = os.path.join(tmp, "tune")

        r, out = tune("start", a, b, "--out", d, "--max", "3")
        ok(r.returncode == 0, "start exits 0: %s" % out.strip()[-300:])
        t = log(d)
        it = (t.get("iterations") or [{}])[0]
        ok(it.get("n") == 0 and it.get("counts"), "iteration 0 recorded with counts: %s" % it.get("counts"))
        ok("overlay" in out and "IMG_1.JPG" in out, "start names the overlay and the photo to read")

        r, out = tune("next", d, "--set", "HI=7")
        ok(r.returncode != 0 and "note" in out, "a change with no note is refused: %s" % out.strip()[-200:])
        r, out = tune("next", d, "--note", "a dim colony at 2 o'clock called intermediate", "--set", "HI=7")
        ok(r.returncode != 0 and "HI" in out, "a dial no note names is refused: %s" % out.strip()[-200:])
        r, out = tune("next", d, "--note", "glare speck counted", "--set", "NOT_A_DIAL=3")
        ok(r.returncode != 0 and "NOT_A_DIAL" in out, "an unknown dial is refused by name")
        ok(len(log(d).get("iterations", [])) == 1, "refusals add no iteration")

        r, out = tune("next", d, "--note", "dim colony at 2 o'clock is green on the blue photo but intermediate: HI too high",
                      "--set", "HI=7")
        ok(r.returncode == 0, "a noted change runs: %s" % out.strip()[-300:])
        t = log(d)
        it = (t.get("iterations") or [{}, {}])[-1]
        ok(it.get("n") == 1 and it.get("changed", {}).get("HI") == {"from": 8.0, "to": 7.0},
           "iteration 1 records HI 8 -> 7: %s" % it.get("changed"))
        ok(it.get("notes") and "2 o'clock" in it["notes"][0], "iteration 1 keeps its note")
        ok("flags" in it, "iteration 1 records the quality flags")
        ok(it.get("counts") and it["counts"] == counts_of(os.path.join(d, it["out"], "settings.json"), [a, b]),
           "iteration 1's counts are the tool's own for its settings.json")

        r, out = tune("next", d, "--note", "speck near the rim counted white: raise BLOB_Z_WHITE", "--set", "BLOB_Z_WHITE=7")
        t = log(d)
        ok(r.returncode == 0 and t.get("status") == "bounded", "reaching --max 3 closes the loop as bounded: %s"
           % t.get("status"))
        r, out = tune("next", d, "--note", "LO again", "--set", "LO=2")
        ok(r.returncode != 0 and len(log(d).get("iterations", [])) == 3, "a closed loop refuses next")

        pre = os.path.join(d, "preset.json")
        p = json.load(open(pre)) if os.path.isfile(pre) else {}
        ok(p.get("matched") is False and p.get("params", {}).get("BLOB_Z_WHITE") == 7.0,
           "preset.json holds the final parameters, marked not matched")
        ok("counts" not in json.dumps(p), "preset.json carries no counts")
        ok(counts_of(pre, [a, b]) == (t.get("iterations") or [{}])[-1].get("counts", "none"), "preset.json reproduces the final counts")

        d2 = os.path.join(tmp, "tune2")
        tune("start", a, b, "--out", d2)
        r, out = tune("stop", d2, "--matches", "--note", "every circle sits on a colony; no glare circled", "--name", "synthetic")
        t2 = log(d2)
        ok(r.returncode == 0 and t2.get("status") == "matched", "stop --matches closes as matched: %s" % out.strip()[-200:])
        p2 = json.load(open(os.path.join(d2, "preset.json"))) if os.path.isfile(os.path.join(d2, "preset.json")) else {}
        ok(p2.get("preset") == "synthetic" and p2.get("matched") is True, "preset.json is named and marked matched")
        r, out = tune("stop", d2, "--matches")
        ok(r.returncode != 0, "a closed loop refuses a second stop")

        for sub in ("start", "next", "stop"):
            r, out = tune(sub, "--help")
            ok(r.returncode == 0 and not any(o in out for o in ("--count", "--green", "--intermediate", "--phenotype")),
               "%s --help lists no count-setting option" % sub)
    print("\n%d failed" % len(fails) if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
