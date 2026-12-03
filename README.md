# C6-Multiplatform

**A suite of wetlab-centric synthetic biology tools, provided as a bag of pure functions.**

[![npm version](https://img.shields.io/npm/v/c6-sim.svg?style=flat)](https://www.npmjs.com/package/c6-sim)  
[![jsDelivr hits](https://data.jsdelivr.com/v1/package/npm/c6-sim/badge)](https://www.jsdelivr.com/package/npm/c6-sim)

---

## What C6 is

C6 is the computational half of doing molecular biology at the bench: stating what you want to
build, designing it, checking it in silico before anybody touches a pipette, planning the
sessions that build it, and reading back what the bench produced.

Text and data go in, text and data come out. Almost every function in the library is pure: no
hidden state, no database, nothing to configure. That is what makes the same code run in Node, in
a webpage, inside Google Apps Script, and under an LLM that is only allowed to call functions.

**What it covers:**

| | |
|---|---|
| **simulation** | parse a Construction File and simulate PCR, digest, ligation, Gibson, Golden Gate, transformation; get the product or the reason there isn't one |
| **genetic design** | oligos and EIPCR primers for standard schemes (BioBrick, MoClo, BglBrick, RBSLib); degenerate RBS libraries; constraint-based specification of what a construct must be, with every satisfying design enumerated |
| **sequence work** | reverse complement, Tm, GC, self-complementarity, repeats, translation, a `Polynucleotide` model carrying strandedness, topology, overhangs and modifications |
| **annotation** | map known features onto a sequence, group them into transcriptional units, infer which CDSs are likely expressed |
| **sequence verification** | compare a read back to the intended map, parse a characterization file, say which constructs are accounted for and which are not |
| **plate image analysis** | find the dish in a phone photo, register blue light onto white, flatten, detect and split colonies, call each green / intermediate / white, flag quality, draw an overlay you can check by eye |
| **bench planning** | compile construction files into labsheets and lab packets: one tab per work session, what to fetch and from where, what goes in each reaction, what to write on every tube, which controls prove what |
| **inventory** | samples across boxes and plates, with holds placed when a sheet is issued and released when it comes back |

**Honest about purity.** The library (`src/`, what `import C6 from 'c6-sim'` gives you) is pure
functions over plain data. The `bin/c6-*` commands around it read and write files, because that is
what a command does. The plate toolkit (`bin/plate/`) is Python, not JavaScript, because it needs
numpy, PIL, scipy and scikit-image.

**What C6 is not.** It does not optimize. There is no objective function, and it will not tell you
which promoter makes the most protein or which pathway variant to try. It enumerates the designs
that satisfy your rules and gives the reason each rejected one failed; choosing among the
survivors is a person's job. It generates no robotic instructions. Gel electrophoresis is a bench
operation it plans and prints, not an image it reads.

The Construction File format is introduced in
[Anderson et al., 2023](https://pubmed.ncbi.nlm.nih.gov/37956196/). The constraint vocabulary is
derived from [Eugene](https://doi.org/10.1371/journal.pone.0018882) (Bilitchenko et al., 2011).

---

## Using it from an LLM

This is the main way C6 gets used now, so it goes first.

Clone C6 into the repository where your experiment lives, open that repository in Claude Code,
Codex, or a similar harness, and the session can design and check your cloning for you:

```bash
git clone https://github.com/UCB-BioE-Anderson-Lab/C6-Multiplatform.git
npm install --prefix C6-Multiplatform
```

The session reads [`CLAUDE.md`](CLAUDE.md) at the repo root, which points it at the **skills**.
A skill is a plain JSON file naming the document to read first (`data.entry`), the records it
vouches for (`data.claims`), and the rules that hold across it (`data.invariants`). It is how an
LLM finds the right tool without being told its name:

| skill | what it covers |
|---|---|
| [`sharables/skills/experimental-planning.json`](sharables/skills/experimental-planning.json) | the whole arc: goal, materials, design, build, characterization, record, with the gate between each phase and what enforces it |
| [`sharables/skills/goal.json`](sharables/skills/goal.json) | stating what a construct must be, before anything is known to exist to build it from |
| [`sharables/skills/materials.json`](sharables/skills/materials.json) | what already exists that could fill a goal: ranked, never filtered, with the three kinds of "nothing found" kept apart |
| [`sharables/skills/design.json`](sharables/skills/design.json) | turning a goal into construction files and oligo orders, and checking whether a design was derived with the tools or typed by hand |
| [`sharables/skills/labsheets.json`](sharables/skills/labsheets.json) | construction file to bench and back |
| [`sharables/skills/characterization.json`](sharables/skills/characterization.json) | what happens to the plasmid after it is built, and whether every construct is accounted for |
| [`sharables/skills/record.json`](sharables/skills/record.json) | the sheet came back: holds released, samples appended, and what was promised but never made |
| [`sharables/skills/plate-image-analysis.json`](sharables/skills/plate-image-analysis.json) | colonies counted from a plate photo: which plate tools in which order, reading the overlay against the photo, tuning dials into a per-plate-type preset, reporting the count with its preset and commit |

From there the session calls the `bin/c6-*` commands. They are text in, text out, which is exactly
what an LLM can drive:

```bash
./bin/c6-sim my-construction.cf    # simulate it, or say why it fails
./bin/c6-check my-project/         # what is wrong with every CF in a project
./bin/c6-plan  my-project/         # which bench sessions exist, in what order
./bin/c6-labplan my-project/       # those sessions as a workbook to carry
```

There are 28 of them. `./bin/c6-commands` prints the full table with every flag; it is generated
from `bin/`, so it cannot drift from what is actually there, and
[`docs/LABPLANNER-API.md`](docs/LABPLANNER-API.md) § 3.3 says what the flags mean.

This also works in a plain chatbot. The code base has been run in ChatGPT, where the model clones
the repo, reads its instructions and operates the tools directly.

### As a C11 world

C6 is also a **C11 world**: a C11 installation can mount this checkout, and every record in
`sharables/` becomes searchable by what you need and runnable by id, without a byte being copied.
This is an optional backend, not what C6 is.
See [`docs/C11-CONNECTOR.md`](docs/C11-CONNECTOR.md).

---

## Using it by script

```bash
npm install c6-sim
```

```javascript
import C6 from 'c6-sim';

const cf = C6.parseCF(`
PCR Fwd Rev Template Product
oligo Fwd CAAGTGGGAACGCGTAATG
oligo Rev CGGTCACGGCACCACCATC
plasmid Template TTCAAGTGGGAACGCGTAATGAATTTTGAAGATGGTGGTGCCGTGACCG
`);

console.log(C6.simCF(cf));
```

Pure functions mean you can call any of the 128 in isolation: `C6.revcomp`, `C6.translate`,
`C6.gccontent`, `C6.annotateSequence`, `C6.findanneal`, the Eugene rule engine under
`C6.Eugene`, the inventory under `C6.Inventory`.

## Using it in a webpage

```html
<script src="https://cdn.jsdelivr.net/npm/c6-sim/dist/c6-sim.min.js"></script>
```

The same flat `C6` namespace appears as a global. A hosted no-install playground, with CF
simulation, annotation and expression inference, is at
[**the C6 Interactive Demo**](https://ucb-bioe-anderson-lab.github.io/C6-Multiplatform).

## Using it in Apps Script

`apps-script/` holds a Google Apps Script server: `Code.gs`, a Drive adapter, and
`c6-server.min.js`, the bundled library. Pushed to a Script project, it puts C6's functions behind
custom functions and menu items in a Google Sheet, which is how the bench-facing spreadsheets
call the simulator. See [`docs/INSTALLATION.md`](docs/INSTALLATION.md).

---

## The documents

- [`docs/planning/README.md`](docs/planning/README.md) — the end-to-end workflow, phase by phase. Its pages: [GOAL](docs/planning/GOAL.md), [MATERIALS](docs/planning/MATERIALS.md), [DESIGN](docs/planning/DESIGN.md), [RECORD](docs/planning/RECORD.md)
- [`docs/LABPLANNER.md`](docs/LABPLANNER.md) — the labplanner, start to finish; [`LABPLANNER-API.md`](docs/LABPLANNER-API.md) in domain terms; [`LABPLANNER-AUDIT.md`](docs/LABPLANNER-AUDIT.md) on why it did not feel navigable
- [`docs/LABSHEET-SPEC.md`](docs/LABSHEET-SPEC.md) — what a labsheet is; [`LABSHEET-TRANSLATION.md`](docs/LABSHEET-TRANSLATION.md) for reading legacy workbooks in
- [`docs/CHARACTERIZATION.md`](docs/CHARACTERIZATION.md) — what happens to a plasmid after it is verified
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — the bench operations C6 knows; [`ONTOLOGY.md`](docs/ONTOLOGY.md) — the nouns and verbs records are indexed by
- [`docs/PLATE-IMAGE-ANALYSIS.md`](docs/PLATE-IMAGE-ANALYSIS.md) — colony counting on agar plate photos, read from the open-source counters' code; the toolkit it informed is `bin/plate/` (records `plate.*`, tests `test/plate/*.py`, Python 3.12 with numpy, PIL, scipy and scikit-image)
- [`docs/RBS-LIBRARIES.md`](docs/RBS-LIBRARIES.md) — designing an expression-level library: the generic degenerate pattern, and RedLibs-derived reduction against predicted or measured values
- [`docs/OLIGOPOOL-SPEC.md`](docs/OLIGOPOOL-SPEC.md) and [`docs/PACKAGING-SPEC.md`](docs/PACKAGING-SPEC.md) — file formats
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — what was settled and why; [`TOOLKIT-PLAN.md`](docs/TOOLKIT-PLAN.md) — what is still intended
- [`docs/C11-CONNECTOR.md`](docs/C11-CONNECTOR.md) — for a C11 installation mounting this world; [`INSTALLATION.md`](docs/INSTALLATION.md) — installing C6 itself
- [`docs/CLEANING-A-DATA-RESOURCE.md`](docs/CLEANING-A-DATA-RESOURCE.md) and [`FOR-REVIEW.md`](docs/FOR-REVIEW.md)

`test/docs-index.test.js` fails when a document is added and this list is not.

---

## Running tests

```bash
npm test
```

[Vitest](https://vitest.dev) over the JavaScript, plus Python tests for the plate and packet
tools. Node 20 and a `python3` with `openpyxl` are required; the suite reports a skip as a
failure rather than a pass.

---

## Where it came from

C6 began as an effort with ChatGPT to make Apps Script translations of
**ConstructionFileSimulator**, a Java package for simulating and validating cloning schemes. The
Apps Script target is why it is a bag of pure functions with no dependencies, and that constraint
is the reason the same code later ran unchanged in a browser, in Node, and under an LLM. In Fall
2026 the work continued with Claude, which is when the design, planning, inventory and plate
layers were added.

---

## Repository

[GitHub – UCB BioE Anderson Lab](https://github.com/UCB-BioE-Anderson-Lab/C6-Multiplatform)

## License

MIT License © University of California, Berkeley
