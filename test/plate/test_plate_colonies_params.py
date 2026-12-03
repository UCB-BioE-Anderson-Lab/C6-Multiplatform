#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The plate-image tool's numbers are named dials, and every run records them. Cortex runtime.md § 2.95.8.1.

    test/plate/test_plate_colonies_params.py

Offline, on the synthetic plate of test/plate/test_plate_colonies.py. An unknown --set name is refused
by name; settings.json records a changed value, the commit and each photo's sha256; a second run
from the first run's settings.json gives the same counts.
"""
import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from test_plate_colonies import TOOL, _plate, _sha  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def run(*args):
    r = subprocess.run([sys.executable, TOOL, *args, "--json"], capture_output=True, text=True)
    try:
        return r, json.loads(r.stdout)
    except ValueError:
        return r, {}


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "checkpoint")
        os.makedirs(src)
        a, b = os.path.join(src, "IMG_1.JPG"), os.path.join(src, "IMG_2.JPG")
        _plate(a, blue=False, rot_deg=6, shift=(40, -30))
        _plate(b, blue=True)

        r, _ = run(a, b, "--out", os.path.join(tmp, "bad"), "--set", "NOT_A_DIAL=3")
        ok(r.returncode != 0 and "unknown parameter 'NOT_A_DIAL'" in r.stderr + r.stdout,
           "unknown --set name refused by name: %s" % (r.stderr + r.stdout).strip()[-200:])
        ok(not os.path.exists(os.path.join(tmp, "bad", "colonies.json")), "refused before analysing")

        out1 = os.path.join(tmp, "run1")
        r, res1 = run(a, b, "--out", out1, "--set", "HI=7.5")
        ok(r.returncode == 0, "run with --set HI=7.5 exits 0 (stderr: %s)" % r.stderr.strip()[-300:])
        sp = os.path.join(out1, "settings.json")
        s = json.load(open(sp)) if os.path.isfile(sp) else {}
        ok(s.get("params", {}).get("HI") == 7.5, "settings.json records HI=7.5: %s" % s.get("params", {}).get("HI"))
        ok(s.get("params", {}).get("LO") == 3.0, "settings.json records the unchanged defaults too (LO=3.0)")
        ok(s.get("photos", {}).get(os.path.basename(a), {}).get("sha256") == _sha(a)
           and s.get("photos", {}).get(os.path.basename(b), {}).get("sha256") == _sha(b),
           "settings.json records each photo's sha256")
        ok(bool(s.get("commit")), "settings.json records the tool's commit: %s" % s.get("commit"))
        ok("preset" in s, "settings.json says which preset (or null)")

        out2 = os.path.join(tmp, "run2")
        r, res2 = run(a, b, "--out", out2, "--params", sp)
        ok(r.returncode == 0, "re-run from settings.json exits 0 (stderr: %s)" % r.stderr.strip()[-300:])
        ok(res1.get("counts") and res1.get("counts") == res2.get("counts"),
           "same settings.json, same counts: %s vs %s" % (res1.get("counts"), res2.get("counts")))
        s2 = json.load(open(os.path.join(out2, "settings.json"))) if res2 else {}
        ok(bool(s2.get("params")) and s2.get("params") == s.get("params"), "second run resolved the same parameters")
    print("\n%d failed" % len(fails) if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
