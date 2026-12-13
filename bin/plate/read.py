#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Colonies counted from a reading by eye: every read colony measured, and on a crowded plate the rest
counted by a spot finder calibrated on boxes read in full (c11 plate.read).

    bin/plate/read.py PHOTO READING --out DIR [--light blue|white] [--params P] [--set NAME=VALUE] [--json]

READING is what a reader wrote looking at PHOTO under plate.grid (its format is in bin/plate/grid.py):
each colony's centre in the photo's pixels and its class, spots that are not colonies (exclude), regions
to leave alone (ignore), and boxes read in full. The steps:

  1. each read colony is measured: radius (where its brightness falls halfway to the agar) and green
     against the agar around it (relative colour; absolute colour moves with light and camera);
  2. the colour cuts: the green-against-agar values that best separate the reader's greens, weaks (when
     the reading has any) and whites; a read colony whose value falls in another class's band is
     flagged for a second look, not changed;
  3. with boxes: a spot finder (difference of blurs at each colony size from the boxes' smallest to
     their largest, local maxima, the strongest kept where sizes overlap) is set to the threshold that
     best matches the colonies read in the boxes, and counts the dish outside them, inside READ_RIM of
     the dish, away from exclusions, ignored regions and read colonies; each spot it finds is called
     white or weak by the cuts, or green (flagged: greens are read by eye);
  4. outputs.

Output, all NEW files under --out:
  colonies.json        every colony: x, y (photo pixels), radius, class, phenotype, source (eye or
                       finder), green_vs_agar, and a flag where the reading and the measurement part
  phenotype_table.tsv  phenotype <TAB> count
  read.json            the green cut, the calibration (boxes read, found, extra, missed, threshold, and
                       every threshold tried), and the counts by source
  reading.json         the reading, copied: the run's input, so the count can be redone
  overlay_<photo>.png  a copy of the photo with every colony ringed by class (the finder's thinner, in a
                       light tint) and a key
  plate_<photo>.png    two panels, as for gels: the photo cropped to the dish and marked up, and the plate
                       idealized from the reading (colonies as discs by phenotype, the plate's writing in
                       place); the counts above, the key below
  settings.json        dials, commit, the photo's and the reading's sha256

The photo is opened read-only and never written.
"""
import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import platekit as pk  # noqa: E402

TOOL = "plate.read"


def main(argv=None):
    ap = _cli.parser(__doc__)
    ap.add_argument("photo")
    ap.add_argument("reading")
    _cli.photo_light(ap)
    a = ap.parse_args(argv)
    P, preset = _cli.start(a, TOOL, [a.photo, a.reading])
    reading = pk.read_reading(a.reading, TOOL)
    rgb, im = pk.photo_rgb(a.photo)
    light = a.light or reading.get("light") or pk.lighting(rgb, P)
    cols, rec = pk.read_plate(rgb, reading, light, P)
    cnt = pk.read_counts(cols)
    rec["light"] = light
    rec["by_source"] = {s: sum(1 for c in cols if c["source"] == s) for s in ("eye", "finder")}
    rec["flags"] = [{"x": c["x"], "y": c["y"], "flag": c["flag"]} for c in cols if c.get("flag")]
    rec["counts"] = cnt
    _cli.write_json(a.out, "colonies.json", cols)
    with open(os.path.join(a.out, "phenotype_table.tsv"), "w") as f:
        f.write("phenotype\tcount\n" + "".join("%s\t%d\n" % kv for kv in cnt.items()))
    _cli.write_json(a.out, "read.json", rec)
    shutil.copyfile(a.reading, os.path.join(a.out, "reading.json"))
    ov = os.path.join(a.out, "overlay_%s.png" % _cli.stem(a.photo))
    pk.draw_read(im, cols, reading, rec).save(ov)
    dish = pk.plate_dish(reading, cols, rgb, light, P)
    pair = os.path.join(a.out, "plate_%s.png" % _cli.stem(a.photo))
    pk.draw_plate_pair(im, cols, reading, rec, dish, cnt, title=reading.get("title")).save(pair)
    rec["text"] = reading["text"]
    rec["conditions"] = reading["conditions"]
    cal = rec["calibration"]
    result = {"counts": cnt, "by_source": rec["by_source"], "green_cut": rec["green_cut"], "weak_cut": rec["weak_cut"],
              "calibration": None if cal is None else {k: cal[k] for k in ("boxes_read", "found", "extra", "missed",
                                                                          "spot_threshold_z", "scales_px")},
              "text": [x["text"] for x in reading["text"]], "conditions": pk.condition_lines(reading), "flags": len(rec["flags"]), "overlay": ov, "plate": pair}
    s = pk.settings("read.py", "read", P, preset, [a.photo], a.params)
    s["reading"] = {"path": os.path.abspath(a.reading), "sha256": pk.sha256(a.reading)}
    pk.write_settings(a.out, s)
    result["settings"] = os.path.join(a.out, "settings.json")
    if a.json:
        print(json.dumps(result, indent=1, default=float))
    else:
        for k, v in result.items():
            print("%s: %s" % (k, v if not isinstance(v, (dict, list)) else json.dumps(v, default=float)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
