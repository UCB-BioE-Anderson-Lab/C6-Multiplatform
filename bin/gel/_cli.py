"""What every bin/gel/ tool's command line shares: --out, --params, --set, --json, and settings.json."""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import gelkit as gk  # noqa: E402


def parser(doc):
    ap = argparse.ArgumentParser(description=doc.split("\n")[0])
    ap.add_argument("photo")
    ap.add_argument("--out", required=True, help="folder for the NEW files (never the photo's folder)")
    ap.add_argument("--params", help="preset or settings.json")
    ap.add_argument("--set", action="append", default=[], metavar="NAME=VALUE", help="override one dial: " + ", ".join(gk.PARAMS))
    ap.add_argument("--json", action="store_true")
    return ap


def stem(p):
    return os.path.splitext(os.path.basename(p))[0]


def stage_tool(doc, tool, stage, argv=None, extra=None):
    """Parse, refuse bad dials and a bad --out before anything runs, run the chain to `stage`, write
    <stage>_<photo>.json and settings.json; `extra(a, r, P, result)` adds files (overlays)."""
    a = parser(doc).parse_args(argv)
    name = "gel." + stage
    P, preset = gk.resolve(a.params, a.set, name)
    if not os.path.isfile(a.photo):
        raise SystemExit("%s: no such file: %s" % (name, a.photo))
    gk.guard_out(a.out, [a.photo], name)
    r = gk.run(gk.load(a.photo, P), P, stage)
    pub = gk.public(r)
    pub["photo"] = os.path.abspath(a.photo)
    o = os.path.join(a.out, "%s_%s.json" % (stage, stem(a.photo)))
    with open(o, "w") as f:
        json.dump(pub, f, indent=1, default=float)
    result = {"file": o}
    if extra:
        extra(a, r, P, result, pub)
    with open(os.path.join(a.out, "settings.json"), "w") as f:
        json.dump(gk.settings(tool, stage, P, preset, [a.photo], a.params), f, indent=1)
    result["settings"] = os.path.join(a.out, "settings.json")
    if a.json:
        print(json.dumps(result, indent=1, default=float))
    else:
        for k, v in result.items():
            print("%s: %s" % (k, v if not isinstance(v, (dict, list)) else json.dumps(v, default=float)))
    return 0
