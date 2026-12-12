#!/usr/bin/env python3
"""Turn the recorded agent runs into docs/site/prompts.json, the gallery's data.

WHAT THESE RECORDS ARE. Each prompt on the project page was given to a coding agent (Claude,
through Claude Code) with no instruction beyond the prompt itself and this repository as its
working directory. The agent then reported, in its own words, what it did, every tool call it
made in order, the answer it would have given, and anything that went wrong. Nothing was
rehearsed and nothing was retried to get a nicer transcript: a run that found a bug in C6 is
published with the bug in it, because that is what somebody prompting their own model would
have met.

WHAT THIS SCRIPT CHANGES. Only three things, and never the substance:

  1. absolute paths are made repository-relative, since the runs happened in one person's
     checkout and their home directory is nobody's business;
  2. calls that belong to the operator's own assistant rather than to C6 (reading an
     installation's instruction file, for instance) are dropped, and the count of dropped calls
     is recorded in `dropped` so the number of calls shown still adds up honestly;
  3. a command longer than LIMIT characters is cut, with the cut marked.

Usage: python3 docs/site/examples/make-prompt-runs.py <folder of raw run json> [--out FILE]
"""
import argparse
import json
import pathlib
import re
import sys

LIMIT = 700

# The order the gallery shows them in, and which demo each one belongs beside.
ORDER = [
    ("simulate", "run", "Simulate a plan"),
    ("design", "design", "Design oligos"),
    ("annotate", "annotate", "Read a sequence"),
    ("plan", "bench", "Plan the bench work"),
    ("freezer", "freezer", "Ask the freezer"),
    ("plate", "plate", "Count a plate"),
    ("fails", "run", "Diagnose a failure"),
]

# An eighth run, an introspective "what can you do with a sequence?", is deliberately not here.
# It was answered through the operator's own installation layer rather than through C6, so after
# the foreign calls came out there was almost nothing of C6 left in it to publish. The run is not
# wasted: it found that that layer's ranker crashes under Python 3.9, which is being fixed where
# it belongs.

HOME = re.compile(r"/Users/[^/\s\"']+")
REPO = re.compile(r"/Users/[^/\s\"']+/Documents/GitHub/C6-Multiplatform/?")
SCRATCH = re.compile(r"/private/tmp/[^\s\"']*/scratchpad[^\s\"']*")
# Calls that are about the operator's own setup, not about C6.
FOREIGN = re.compile(r"(cortex/C11\.md|/cortex/bin/|cortex c11|\bc11 )")


def clean(text):
    if not isinstance(text, str):
        return text
    text = REPO.sub("", text)
    text = SCRATCH.sub("/tmp/run", text)
    text = HOME.sub("~", text)
    text = re.sub(r"cd  && ", "", text)
    return text


def shorten(text):
    if len(text) <= LIMIT:
        return text, False
    return text[:LIMIT].rstrip() + " …", True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--out", default="docs/site/prompts.json")
    args = ap.parse_args()

    folder = pathlib.Path(args.folder)
    runs = []
    for run_id, demo, title in ORDER:
        path = folder / f"{run_id}.json"
        if not path.exists():
            print(f"missing: {path}", file=sys.stderr)
            continue
        raw = json.loads(path.read_text())

        calls, dropped = [], 0
        for call in raw.get("calls", []):
            command = call.get("command", "")
            if FOREIGN.search(command):
                dropped += 1
                continue
            command, cut = shorten(clean(command))
            calls.append({
                "tool": call.get("tool", "Bash"),
                "command": command,
                "why": clean(call.get("why", "")),
                "cut": cut,
            })

        runs.append({
            "id": run_id,
            "demo": demo,
            "title": title,
            "prompt": clean(raw["prompt"]),
            "strategy": clean(raw["strategy"]),
            "calls": calls,
            "dropped": dropped,
            "answer": clean(raw["answer"]),
            "surprises": clean(raw.get("surprises", "")),
        })

    out = {
        "note": ("Recorded from real agent runs in this repository. Paths are repository-relative; "
                 "see docs/site/examples/make-prompt-runs.py for exactly what was changed."),
        "runs": runs,
    }
    pathlib.Path(args.out).write_text(json.dumps(out, indent=1) + "\n")
    total = sum(len(r["calls"]) for r in runs)
    print(f"{args.out}: {len(runs)} runs, {total} tool calls shown, "
          f"{sum(r['dropped'] for r in runs)} dropped as not about C6")


if __name__ == "__main__":
    main()
