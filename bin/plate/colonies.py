#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Count and classify colonies on photos of one agar plate: the whole chain in one run (c11 plate.colonies).

    bin/plate/colonies.py IMG_A.JPG IMG_B.JPG --out <dir> [--blue X] [--white Y] [--json]
                          [--params preset.json] [--set NAME=VALUE ...]

The stages of bin/plate/ in order (lighting, find, flatten, detect, register, classify, quality,
overlay), with the same code the single-stage tools run. Input: the photos of ONE plate, usually a
blue-light (fluorescence) shot and a white-light shot; which is which is decided from the pixels
unless --blue/--white say so.

Output, all NEW files under --out (default: an `analysis/` folder beside the first photo):
  colonies.json        every detection, its position in each photo, fluorescence score, phenotype
  phenotype_table.tsv  phenotype <TAB> count
  quality.json         sharpness, coverage, satellites, contamination flags, the quality line
  overlay_<photo>.png  a downsized, upright COPY with a ring per colony and the key drawn on it:
                       one bullet per class, led by its ring in its own colour (platekit.KEY)
  overlay_key.html     the same key as an HTML bulleted list, for a review page
  overlay_sources.json which photo each overlay was drawn from
  settings.json        resolved dials, preset, toolkit commit, each photo's sha256; passing it back
                       as --params reproduces the run

The photos are opened read-only and never written.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import platekit as pk  # noqa: E402
from platekit import PARAMS, resolve  # noqa: E402,F401  (plate_tune and the tests import these from here)


def analyse(paths, out, blue=None, white=None, P=None, preset=None, params_file=None):
    P = P or dict(PARAMS)
    imgs = {p: pk.load(p, P) for p in paths}
    light = pk.assign_lighting(imgs, P, blue, white)
    bpath = next((p for p in paths if light[p] == "blue"), None)
    wpath = next((p for p in paths if light[p] == "white"), None)

    per, flags, metrics = {}, [], {}
    for p in paths:
        r = pk.per_photo(imgs[p][0], light[p], P)
        if r["plate"] is None:
            flags.append("no plate found in %s" % os.path.basename(p))
            per[p] = r
            continue
        metrics[os.path.basename(p)] = {"lighting": light[p],
                                        "edge_sharpness": pk.sharpness(r["signal"], r["blobs"], r["k"], P),
                                        "plate_radius_px": round(r["plate"][2], 1), "noise": round(r["noise"], 2)}
        per[p] = r

    wname = os.path.basename(wpath) if wpath else None
    bname = os.path.basename(bpath) if bpath else None
    colonies, reg, rnd, cflags = pk.classify(per.get(wpath), per.get(bpath), P, wname, bname)
    cnt = pk.counts(colonies)
    wp = per[wpath]["plate"] if wpath else None
    nb = len(per[bpath]["blobs"]) if bpath else 0
    quality = pk.quality(colonies, cnt, metrics, P, wname, wp, reg, nb, len(rnd), flags + cflags)

    pk.guard_out(out, paths, "plate.colonies")
    overlays, sources = [], {}
    for p in paths:
        im = pk.draw(imgs[p][1], colonies, os.path.basename(p), light[p] == "blue")
        name = "overlay_%s.png" % os.path.splitext(os.path.basename(p))[0]
        o = os.path.join(out, name)
        im.save(o)
        overlays.append(o)
        sources[name] = os.path.basename(p)
    for c in colonies:
        for k in ("x", "y", "blue_x", "blue_y"):
            if k in c:
                c[k] = round(float(c[k]), 1)
    with open(os.path.join(out, "colonies.json"), "w") as f:
        json.dump(colonies, f, indent=1)
    with open(os.path.join(out, "phenotype_table.tsv"), "w") as f:
        f.write("phenotype\tcount\n" + "".join("%s\t%d\n" % kv for kv in cnt.items()))
    with open(os.path.join(out, "quality.json"), "w") as f:
        json.dump(quality, f, indent=1)
    with open(os.path.join(out, "overlay_sources.json"), "w") as f:
        json.dump(sources, f, indent=1)
    with open(os.path.join(out, "overlay_key.html"), "w") as f:
        f.write(pk.key_html())
    s = pk.settings("colonies.py", "colonies", P, preset, paths, params_file)
    s["chain"] = ["lighting", "find", "flatten", "detect", "register", "classify", "quality", "overlay"]
    pk.write_settings(out, s)
    return {"lighting": light, "counts": cnt, "green_blue_only": sum(1 for c in colonies if c.get("blue_only")), "quality": quality, "overlays": overlays,
            "colonies": len(colonies), "out": out, "settings": os.path.join(out, "settings.json")}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("photos", nargs="+")
    ap.add_argument("--out")
    ap.add_argument("--blue")
    ap.add_argument("--white")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--params", help="JSON file of parameters (a preset, or a settings.json to reproduce a run)")
    ap.add_argument("--set", action="append", default=[], metavar="NAME=VALUE", help="override one parameter")
    a = ap.parse_args(argv)
    P, preset = resolve(a.params, a.set, "plate.colonies")
    for p in a.photos:
        if not os.path.isfile(p):
            raise SystemExit("plate.colonies: no such photo: %s" % p)
    out = a.out or os.path.join(os.path.dirname(os.path.abspath(a.photos[0])), "analysis")
    res = analyse(a.photos, out, a.blue, a.white, P, preset, a.params)
    if a.json:
        print(json.dumps(res, indent=1))
        return 0
    print("lighting: " + ", ".join("%s=%s" % (os.path.basename(k), v) for k, v in res["lighting"].items()))
    print("phenotype\tcount")
    for k, v in res["counts"].items():
        print("%s\t%d" % (k, v))
    if res["green_blue_only"]:
        print("(%d of the green seen only under blue light: no colony there in the white-light photo)"
              % res["green_blue_only"])
    print(res["quality"]["line"])
    print("files: " + res["out"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
