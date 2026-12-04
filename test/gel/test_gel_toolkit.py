#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The gel tools find lanes, fit the ladder and call the product on a synthetic gel, and keep the dial contract.

    test/gel/test_gel_toolkit.py

Offline. A synthetic agarose gel photo (dark slab, bright bands, tilted 2 degrees inside a grey
surround): lane 1 an NEB 1 kb ladder placed by a known log-linear migration, lanes 2-4 and 6 a
3600 bp product, lane 5 empty. gel.find crops and deskews; gel.lanes finds 6 lanes (and honours a
LANE_X override); gel.background and gel.bands run; gel.ladder picks lane 1 and assigns its bands;
gel.size puts the product within 10% of 3600 with a residual; gel.call says present in 2-4 and 6,
absent in 5; gel.overlay writes a PNG; gel.tune keeps an iteration log and refuses an unnamed dial.
Every tool writes settings.json with params, preset, commit and photo sha256, refuses an unknown
dial by name, and leaves the photo byte-identical.
"""
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
BIN = os.path.join(ROOT, "bin", "gel")
LADDER = [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500]
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def _sha(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def y_of(bp, top=70, bottom=330):
    """Migration: log-linear between 10 kb at `top` and 500 bp at `bottom` (slab pixels)."""
    t = (math.log10(10000) - math.log10(bp)) / (math.log10(10000) - math.log10(500))
    return top + t * (bottom - top)


def synthetic_gel(path):
    W, H, n = 420, 380, 6
    slab = np.full((H, W), 18.0)
    yy, xx = np.mgrid[0:H, 0:W]
    pitch = W / (n + 1)
    for i in range(n):
        cx = pitch * (i + 1)
        slab += 25 * np.exp(-((xx - cx) / 12.0) ** 8) * np.exp(-((yy - 30) / 4.0) ** 2)  # the well
        bands = [(b, 140 if b == 3000 else 90) for b in LADDER] if i == 0 else ([] if i == 4 else [(3600, 170)])
        for bp, amp in bands:
            slab += amp * np.exp(-((xx - cx) / 14.0) ** 8) * np.exp(-((yy - y_of(bp)) / 2.5) ** 2)
    rng = np.random.default_rng(7)
    slab += rng.normal(0, 3, slab.shape)
    im = Image.fromarray(np.clip(slab, 0, 255).astype(np.uint8)).rotate(2.0, resample=Image.BICUBIC, fillcolor=18)
    canvas = Image.new("L", (W + 160, H + 160), 120)
    canvas.paste(im, (80, 80))
    canvas.convert("RGB").save(path)


def run(tool, *args):
    r = subprocess.run([sys.executable, os.path.join(BIN, tool), *args, "--json"], capture_output=True, text=True)
    try:
        return r, json.loads(r.stdout)
    except ValueError:
        return r, {}


def settings_ok(d, what):
    p = os.path.join(d, "settings.json")
    if not os.path.isfile(p):
        ok(False, "%s writes settings.json" % what)
        return
    s = json.load(open(p))
    ok(all(k in s for k in ("params", "preset", "commit", "photos")) and
       all("sha256" in v for v in s["photos"].values()), "%s settings.json: params, preset, commit, photo sha256" % what)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        photo = os.path.join(tmp, "photos", "gel.png")
        os.makedirs(os.path.dirname(photo))
        synthetic_gel(photo)
        before = _sha(photo)
        out = lambda n: os.path.join(tmp, n)  # noqa: E731

        r, res = run("find.py", photo, "--out", out("find"))
        g = res
        ok(r.returncode == 0 and g.get("crop_box"), "gel.find crops (%s)" % (r.stderr.strip()[-200:] or g.get("crop_box")))
        ok(abs(abs(g.get("deskew_deg", 0)) - 2.0) <= 0.75, "gel.find deskews about 2 degrees (%s)" % g.get("deskew_deg"))
        settings_ok(out("find"), "gel.find")

        r, res = run("lanes.py", photo, "--out", out("lanes"))
        ok(len(res.get("lanes", [])) == 6, "gel.lanes finds 6 lanes (%s)" % (r.stderr.strip()[-200:] or len(res.get("lanes", []))))
        r, res = run("lanes.py", photo, "--out", out("lanes_x"), "--set", "LANE_X=0.25,0.5,0.75")
        ok([round(l["x_frac"], 2) for l in res.get("lanes", [])] == [0.25, 0.5, 0.75], "gel.lanes honours LANE_X")
        settings_ok(out("lanes"), "gel.lanes")

        r, res = run("background.py", photo, "--out", out("bg"), "--set", "BACKGROUND=linear")
        ok(r.returncode == 0 and len(res.get("lanes", [])) == 6, "gel.background runs with BACKGROUND=linear")
        r, res = run("bands.py", photo, "--out", out("bands"))
        nb = [len(l["bands"]) for l in res.get("lanes", [])]
        ok(len(nb) == 6 and nb[0] >= 8 and nb[4] == 0 and all(n >= 1 for n in nb[1:4] + nb[5:]),
           "gel.bands: ladder lane >= 8 bands, lane 5 none, product lanes >= 1 (%s)" % nb)

        r, res = run("ladder.py", photo, "--out", out("ladder"))
        ok(res.get("ladder_lane") == 1, "gel.ladder picks lane 1 (%s)" % (r.stderr.strip()[-200:] or res.get("ladder_lane")))
        ok(len(res.get("assigned", [])) >= 8, "gel.ladder assigns >= 8 ladder bands")
        r, res = run("ladder.py", photo, "--out", out("ladder_x"), "--set", "LADDER=no-such-ladder")
        ok(r.returncode != 0 and "no-such-ladder" in (r.stderr + r.stdout), "an unknown ladder is refused by name")

        r, res = run("size.py", photo, "--out", out("size"))
        prod = [b for l in res.get("lanes", []) if l["lane"] in (2, 3, 4, 6) for b in l["bands"]]
        ok(prod and all(abs(b["bp"] - 3600) / 3600 < 0.10 for b in prod) and all("residual_frac" in b for b in prod),
           "gel.size: product bands within 10%% of 3600 with a residual (%s)" % [b.get("bp") for b in prod])

        r, res = run("call.py", photo, "--out", out("call"), "--set", "EXPECTED_BP=3600")
        calls = {c["lane"]: c for c in res.get("call", [])}
        ok([calls.get(i, {}).get("present") for i in (2, 3, 4, 5, 6)] == [True, True, True, False, True],
           "gel.call: present 2,3,4,6; absent 5 (%s)" % {k: v.get("present") for k, v in calls.items()})
        ok(all(0 < calls[i].get("relative_intensity", 0) <= 1 for i in (2, 3, 4, 6) if i in calls), "gel.call gives relative intensity")
        settings_ok(out("call"), "gel.call")

        r, res = run("overlay.py", photo, "--out", out("ov"))
        ok(r.returncode == 0 and os.path.isfile(res.get("overlay", "")), "gel.overlay writes a PNG")

        r, _ = run("bands.py", photo, "--out", out("bad"), "--set", "NO_SUCH_DIAL=1")
        ok(r.returncode != 0 and "NO_SUCH_DIAL" in (r.stderr + r.stdout), "an unknown dial is refused by name")
        r, _ = run("bands.py", photo, "--out", os.path.dirname(photo))
        ok(r.returncode != 0, "--out may not be the photo's folder")

        tune = os.path.join(BIN, "tune.py")
        td = out("tune")
        t0 = subprocess.run([sys.executable, tune, "start", photo, "--out", td, "--set", "EXPECTED_BP=3600"], capture_output=True, text=True)
        ok(t0.returncode == 0, "gel.tune start (%s)" % t0.stderr.strip()[-200:])
        t1 = subprocess.run([sys.executable, tune, "next", td, "--note", "wells read as bands", "--set", "WELL_SKIP_FRAC=0.15"],
                            capture_output=True, text=True)
        ok(t1.returncode != 0, "gel.tune refuses a dial no note names")
        t2 = subprocess.run([sys.executable, tune, "next", td, "--note", "well row read as a band: raise WELL_SKIP_FRAC",
                             "--set", "WELL_SKIP_FRAC=0.15"], capture_output=True, text=True)
        t3 = subprocess.run([sys.executable, tune, "stop", td, "--matches", "--note", "every lane matches"], capture_output=True, text=True)
        log = json.load(open(os.path.join(td, "tuning.json"))) if os.path.isfile(os.path.join(td, "tuning.json")) else {}
        ok(t2.returncode == 0 and t3.returncode == 0 and len(log.get("iterations", [])) == 2 and log.get("status") == "matched"
           and os.path.isfile(os.path.join(td, "preset.json")), "gel.tune logs 2 iterations and writes preset.json")

        ok(_sha(photo) == before, "the photo is byte-identical after every tool")
    print("\n%d failed" % len(fails) if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
