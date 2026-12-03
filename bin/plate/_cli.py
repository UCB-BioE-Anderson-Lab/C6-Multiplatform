"""What every bin/plate/ tool's command line shares: --out, --params, --set, --json, and settings.json."""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import platekit as pk  # noqa: E402


def parser(doc):
    ap = argparse.ArgumentParser(description=doc.split("\n")[0])
    ap.add_argument("--out", required=True, help="folder for the NEW files (never the photo's folder)")
    ap.add_argument("--params", help="preset or settings.json")
    ap.add_argument("--set", action="append", default=[], metavar="NAME=VALUE", help="override one dial")
    ap.add_argument("--json", action="store_true")
    return ap


def photo_light(ap):
    ap.add_argument("--light", choices=("blue", "white"), help="the photo's lighting (default: decided from pixels)")


def start(a, tool, photos):
    P, preset = pk.resolve(a.params, a.set, tool)
    for p in photos:
        if not os.path.isfile(p):
            raise SystemExit("%s: no such file: %s" % (tool, p))
    pk.guard_out(a.out, photos, tool)
    return P, preset


def stem(p):
    return os.path.splitext(os.path.basename(p))[0]


def open_photo(p, P, light=None):
    rgb, im = pk.load(p, P)
    return rgb, im, light or pk.lighting(rgb, P)


def read_json(p):
    with open(p) as f:
        return json.load(f)


def write_json(out, name, d):
    o = os.path.join(out, name)
    with open(o, "w") as f:
        json.dump(d, f, indent=1)
    return o


def finish(a, tool, stage, P, preset, photos, result, inputs=()):
    s = pk.settings(tool, stage, P, preset, photos, a.params,
                    {os.path.basename(i): pk.input_settings(i) for i in inputs})
    pk.write_settings(a.out, s)
    result["settings"] = os.path.join(a.out, "settings.json")
    if a.json:
        print(json.dumps(result, indent=1, default=float))
    else:
        for k, v in result.items():
            print("%s: %s" % (k, v if not isinstance(v, (dict, list)) else json.dumps(v, default=float)))
    return 0


def save_gray(path, a, lo=None, hi=None):
    """An array as an 8-bit PNG scaled lo..hi (default its own range)."""
    from PIL import Image
    lo = float(np.min(a)) if lo is None else lo
    hi = float(np.max(a)) if hi is None else hi
    v = np.clip((a - lo) / ((hi - lo) or 1.0), 0, 1)
    Image.fromarray((v * 255).astype(np.uint8)).save(path)
    return path
