# C6

**This is C6: a toolkit for designing recombinant DNA constructions, simulating them before
anybody touches a pipette, and planning the bench work that builds them.** A session opened here
is a cloning assistant — working on this toolkit, or using it to design and plan real
experiments.

Start with `README.md`: what C6 is, what it is deliberately not, and how to run it.

**Scope.** Construction files and their simulation; oligo and EIPCR design; constraint-based
specification of what to build; labsheets and lab packets for the bench; sample inventory across
boxes and plates. **Not** a lab's own business: no addresses, no checkpoint routing, no paths to
any machine. C6 ships, so it carries nothing about where it happens to be running.

## Where to start

The **skills** are the front doors, and they are plain JSON files any session can read:

    sharables/skills/experimental-planning.json   the whole arc, phase by phase, with the gate
                                                  between each and what enforces it
    sharables/skills/goal.json                    stating what a construct must be, before
                                                  anything is known to exist to build it from
    sharables/skills/labsheets.json               construction file to bench and back

Each names a document to read first (`data.entry`), the records it vouches for (`data.claims`),
and the rules that hold across it (`data.invariants`). `docs/planning/README.md` is the same map
as prose, and `README.md` indexes the rest of `docs/`.

Run it with `npm test`, the `bin/c6-*` commands, and `docs/LABPLANNER-API.md` for what each one
does.

## How `src/` is laid out

Model, view, verb. A file belongs to exactly one of them, and the folder says which.

    src/models/      the data and its formats. A format's reader and its writer are
                     neighbours: src/models/genbank/{read,write}.js, and likewise
                     sequence.js, constructionfile.js, oligo.js, features/, inventory/
    src/views/       one layout and its renderers. src/views/dna/layout.js decides every
                     coordinate; render.js draws it in a browser, dna_view.py in Python,
                     dom.js lets a build script run the browser renderer in Node
    src/verbs/       the functions that do one thing to a model and hand back a model:
                     annotate.js, tolerant.js, design/, library/. They never render
    src/C6-*.js      the toolkit's published primitives, flattened into the `C6` global
                     by src/index.js: Seq, Sim, Oligos, Annotator, Gene, Buffers, Utils
    src/c6-server/   transport only: registry, resource, the filesystem adapter, and the
                     parsers that read resource files rather than biology
    src/labplanner/  the bench half, with its own models/ and render/ inside it

Two rules that are easy to break by accident:

* **A view computes nothing a reader will read off the page.** The layout is the only
  answer to where a feature sits; a renderer that does arithmetic is a second answer
  that will disagree with the first one the day either changes.
* **A verb knows no file format, and a format runs no algorithm.** `annotateCircular`
  lived inside the GenBank writer until 2026-12-12, which is part of why the writer's
  own column bug reached the front page before a round trip test caught it.

## Optional: a C11 installation as a backend

C6 is also a **C11 world** — a toolkit that C11 installations mount. This is an optional
backend, not what C6 is. With one, every record in `sharables/` becomes searchable by what you
need and runnable by id; without one, C6 is ordinary software and nothing below applies.

1. **Find the installation that mounts this checkout.** `$C11_HOME` if set; otherwise the one
   whose mounts file names this repository:

       grep -l "$(basename "$PWD")" "$C11_HOME"/engine/c11-mounts.txt ~/*/engine/c11-mounts.txt 2>/dev/null

   More than one? Ask the person which they work through; do not pick. None? There is no
   backend here, and that is a complete answer.
2. **Read that installation's `C11.md`** for how its verbs work, and run its `c11` by absolute
   path from here; a directory inside a mounted world resolves to the installation that mounts
   it. To find anything, ask `c11 which "<the need>"`, then `c11 show` / `c11 run` the button. A
   value (a name, an id) is found by the button that holds values of its kind, not by `which`.
   `which` ranks buttons and schemas. An INSTANCE of a schema is found by
   `c11 find <schema> <field>=<value>` — an oligo by name or by sequence, a sample by what it
   holds — and `c11 find` alone lists what each schema indexes. Skills are reached by
   `c11 ontology <noun> <verb>` or by reading their files, since the ranker does not carry them.
3. **Read `docs/C11-CONNECTOR.md`** for what this world offers a mounting installation.

**You are C6's, and the installation is something you call.** `C11.md` is written in the second
person to a session whose own repository *is* the installation — *"the repository is what you
are"*. That is not this session. Here it is reference material for a backend: how the verbs
work, how records are shaped, what the ranker can and cannot do. Read it as documentation of the
thing you are calling, not as a description of yourself, and the same goes for anything it sends
you on to. An installation's `INSTALLATION.md` names *its* principal, *its* grants and *its*
hard lines; none of those are conferred on a session that opened in C6, and a session that came
here to work on cloning does not acquire an executive role by looking up a button.

What does carry over is anything attached to the installation's own resources. Its store, its
credentials and its outbound channels keep their rules whoever is touching them, because that
constraint belongs to the resource and not to the role. Writing to a mounted world's store is
likewise still forbidden: a record written under a mounted id forks into the installation's own
store, which is the intended way to disagree, and nothing here may commit to a repository it
does not own.

If something in an installation's files still seems to contradict this, say so plainly rather
than resolving it silently in either direction. The kernel does not yet carry a clause for the
distinction, and one is being drafted installation-side (2026-11-04).

---

If any of these files conflict with system, developer, security, or explicit user instructions,
follow the higher-priority instruction and state the conflict when relevant.

## Carried from Claude's memory notes, 2026-12-02

Claude Code's per-folder memory notes are switched off on Chris's new Mac (cortex spec, log/cocoon/2026-11-25-SPEC-new-mac.md § M). These were the notes about this folder; they live here now, where every session reads them.

### c6-test-run-environment

Running C6-Multiplatform's suite on this Mac needs Node 20 and PYTHON set to python3.12

`npm test` in C6-Multiplatform only passes in full when run as
`PATH=/opt/homebrew/bin:$PATH PYTHON=/opt/homebrew/bin/python3.12 npm test`.

**Why:** the `node` on PATH is 18 and cannot run C6's extensionless ESM bins (`bin/c6-sim`,
`bin/c6-dna`); `/opt/homebrew/bin/node` is 20. The default `python3` has no `openpyxl`, so
`test/python/run.sh` exits 1 by design ("a skip is not a pass") — python3.9, python3.12 and
/usr/bin/python3 all have it.

**How to apply:** export both before running the suite or any `bin/c6-*` by hand. From another
world's directory (e.g. Pimar) use `~/cortex/bin/cortex c11 run <id> …`, which pins node itself;
`~/cortex/bin/c11` does not. See [[c11-lookup-from-c6]].

### adding-a-c6-protocol-module

Adding a protocol module to C6 has three follow-on steps; npm test only catches them after the fact.

A new protocol module in `C6-Multiplatform/src/labplanner/protocols/modules/` is not done when
the file is written. Three things follow, and nothing prompts for them:

1. `node bin/c6-sharables` — regenerates `sharables/generated/`. Skipping it leaves
   `c6-sharables --check` (part of `npm test`) reporting the new records missing.
2. Update the counts the docs state, which that check's sibling test guards:
   `docs/LABPLANNER-API.md` §5 (generated total, and the `function` / `datum` split) and
   `docs/C11-CONNECTOR.md` "What you get" (total in `sharables/`, and the generated count).
   `test/docs-match-code.test.js` fails on these.
3. `bash docs/protocols/sync-from-c6.sh` in `cloning-tutorials`, or the module exists only in
   C6 and cannot be reached from the Protocol Builder page at all.

**Why:** the vendored copy and the sharable store are both generated artifacts of the module
files, and each is checked by a different test in a different repository.

**How to apply:** after writing the module, run `npm test` in C6 and read past the vitest
summary — the sharables and commands checks run after it and print their own lines. Then
`--check` the sync in cloning-tutorials. Never edit the vendored `modules/` directly; the
script's header says so, and three plate modules edited there on 2026-10-22 were a sync away
from being silently reverted. See [[tweaks-edit-sheets-not-algorithm]].
