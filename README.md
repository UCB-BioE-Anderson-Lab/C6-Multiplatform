# C6-Multiplatform

**Design, simulate and manage synthetic biology experiments.**

[![npm version](https://img.shields.io/npm/v/c6-sim.svg?style=flat)](https://www.npmjs.com/package/c6-sim)  
[![jsDelivr hits](https://data.jsdelivr.com/v1/package/npm/c6-sim/badge)](https://www.jsdelivr.com/package/npm/c6-sim)

**[ucb-bioe-anderson-lab.github.io/C6-Multiplatform](https://ucb-bioe-anderson-lab.github.io/C6-Multiplatform/)**
is the project page. It has seven live demos and a gallery of plate and gel examples. Each runs this
repository's own code in your browser, starting itself as you reach it and running again
whenever you press its button, and each comes with a prompt you can copy into an LLM to do the
same thing on your own constructs.

---

## Overview

C6-Multiplatform simulates construction files, designs oligos, draws and annotates sequences,
tracks what is in the freezer, counts colonies on a photo of a plate, compares sequencing reads
to the intended map, and does most of the other computational work a synthetic biology
experiment needs around the bench: specifying a construct, designing it, verifying the design in
silico, planning the bench work to build it, and analyzing the results that come back.

Nearly all of the functions in the library are pure. They take text or data as input and return
text or data, with no hidden state, database, or configuration. This is what allows the same code
to run in Node.js, in a web page, in Google Apps Script, and as a set of tools called by an LLM.
With an LLM on top, an experiment described in ordinary words can be compiled into a bench plan
whose every molecular step has been simulated on the actual bases first.

C6 currently covers the following areas:

| area | functions |
|---|---|
| **simulation** | parse a Construction File and simulate PCR, digestion, ligation, Gibson, Golden Gate, and transformation, returning the product or the reason the step fails |
| **genetic design** | oligo and EIPCR primer design for standard assembly schemes (BioBrick, MoClo, BglBrick, RBSLib); degenerate RBS libraries; constraint-based specification of a construct, with enumeration of all designs that satisfy the constraints |
| **sequence utilities** | reverse complement, GC content, self-complementarity, repeats, translation, and a `Polynucleotide` model that represents strandedness, topology, overhangs, and modifications |
| **annotation** | mapping of known features onto a sequence, grouping into transcriptional units, and inference of which CDSs are likely expressed |
| **sequence verification** | comparison of sequencing reads to the intended map, parsing of characterization files, and reporting of which constructs have been verified |
| **plate image analysis** | colony detection and counting from phone photos of agar plates, including dish detection, registration of blue-light and white-light images, background flattening, colony segmentation, green/intermediate/white calls, quality flags, and an overlay image for visual checking |
| **bench planning** | conversion of construction files into labsheets and lab packets, organized by work session, listing the materials to retrieve and their locations, reaction contents, tube labels, and controls |
| **inventory** | tracking of samples across boxes and plates, with holds placed when a labsheet is issued and released when it is returned |

The core library (`src/`, imported as `import C6 from 'c6-sim'`) is pure functions over plain
data. The command-line tools in `bin/c6-*` read and write files. The plate image analysis tools
(`bin/plate/`) are written in Python, since they depend on numpy, PIL, scipy, and scikit-image.

C6 does not perform optimization. It will not select the promoter that gives the highest
expression or choose among pathway variants. It enumerates the designs that satisfy a set of
rules and reports why each rejected design failed; selecting among the valid designs is left to
the user. C6 does not generate robotic instructions. Gel electrophoresis is both a bench step that C6
plans and prints and, as of December 2026, an image it analyzes (`bin/gel/`).

The Construction File format is described in
[Anderson et al., 2023](https://pubmed.ncbi.nlm.nih.gov/37956196/). The constraint vocabulary is
derived from [Eugene](https://doi.org/10.1371/journal.pone.0018882) (Bilitchenko et al., 2011).

---

## Using C6 with an LLM

This is currently the primary way C6 is used.

Clone C6 into the repository that holds your experiment, then open that repository in Claude
Code, Codex, or a similar tool:

```bash
git clone https://github.com/UCB-BioE-Anderson-Lab/C6-Multiplatform.git
npm install --prefix C6-Multiplatform
```

The LLM reads [`CLAUDE.md`](CLAUDE.md) at the root of the repository, which directs it to a set
of **skills**. Each skill is a JSON file that names a document to read first (`data.entry`), the
records it covers (`data.claims`), and the rules that apply throughout (`data.invariants`). The
skills allow the LLM to locate the appropriate tools for a task without being given their names.

| skill | scope |
|---|---|
| [`sharables/skills/experimental-planning.json`](sharables/skills/experimental-planning.json) | the full workflow (goal, materials, design, build, characterization, record) and the checks between each phase |
| [`sharables/skills/goal.json`](sharables/skills/goal.json) | specifying what a construct must be, before identifying parts to build it from |
| [`sharables/skills/materials.json`](sharables/skills/materials.json) | identifying existing materials that could satisfy a goal, ranked rather than filtered |
| [`sharables/skills/design.json`](sharables/skills/design.json) | converting a goal into construction files and oligo orders, and checking that a design was produced with the tools rather than written by hand |
| [`sharables/skills/labsheets.json`](sharables/skills/labsheets.json) | from construction file to bench and back |
| [`sharables/skills/characterization.json`](sharables/skills/characterization.json) | verification of a plasmid after it is built, and tracking of which constructs are verified |
| [`sharables/skills/record.json`](sharables/skills/record.json) | processing a returned labsheet: releasing holds, adding samples, and identifying planned constructs that were not made |
| [`sharables/skills/plate-image-analysis.json`](sharables/skills/plate-image-analysis.json) | counting colonies from a plate photo: the order in which to run the plate tools, checking the overlay against the photo, saving tuned parameters as a preset for each plate type, and reporting counts with the preset and commit used |

The LLM then runs the `bin/c6-*` commands, which take text input and produce text output:

```bash
./bin/c6-sim my-construction.cf    # simulate a construction file, or report why it fails
./bin/c6-check my-project/         # check every construction file in a project
./bin/c6-plan  my-project/         # list the bench sessions and their order
./bin/c6-labplan my-project/       # write those sessions out as a workbook
```

There are 31 commands. `./bin/c6-commands` prints the full list with all options, generated
directly from `bin/`, and its `--check` fails if either that table or the number in the sentence
you just read has fallen behind. The options are described in
[`docs/LABPLANNER-API.md`](docs/LABPLANNER-API.md) § 3.3.

C6 also works with a general chatbot. It has been run in ChatGPT, where the model clones the
repository, reads its instructions, and runs the tools.

### As a C11 world

C6 can also be mounted as a **C11 world**. A C11 installation can mount this repository, and the
records in `sharables/` then become searchable and runnable from that installation. This is
optional. See [`docs/C11-CONNECTOR.md`](docs/C11-CONNECTOR.md).

---

## Using C6 in a script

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

Each of the 128 names on `C6` can be called on its own, for example `C6.revcomp`,
`C6.translate`, `C6.gccontent`, `C6.annotateSequence`, and `C6.findanneal`. That is the bundle's
own surface; the project page counts 430, which is every exported function in `src/`, most of
them reached through one of the namespaces below rather than off `C6` itself. The Eugene rule engine is under
`C6.Eugene` and the inventory functions are under `C6.Inventory`.

## Using C6 in a web page

```html
<script src="https://cdn.jsdelivr.net/npm/c6-sim/dist/c6-sim.min.js"></script>
```

This provides the same `C6` namespace as a global. The
[**project page**](https://ucb-bioe-anderson-lab.github.io/C6-Multiplatform/) does it the other
way, importing the ES modules in `src/` straight from this repository, so its demos run the same
code the command line does and there is no bundle to fall out of date. Its own source is in
[`docs/site/`](docs/site/).

## Using C6 in Google Apps Script

`apps-script/` contains a Google Apps Script server: `Code.gs`, a Drive adapter, and
`c6-server.min.js`, the bundled library. When pushed to an Apps Script project, it makes C6's
functions available as custom functions and menu items in Google Sheets. This is how our lab
spreadsheets call the simulator. See [`docs/INSTALLATION.md`](docs/INSTALLATION.md).

---

## Documentation

- [`docs/planning/README.md`](docs/planning/README.md): the end-to-end workflow, by phase, with pages for [GOAL](docs/planning/GOAL.md), [MATERIALS](docs/planning/MATERIALS.md), [DESIGN](docs/planning/DESIGN.md), and [RECORD](docs/planning/RECORD.md)
- [`docs/LABPLANNER.md`](docs/LABPLANNER.md): the lab planner; [`docs/LABPLANNER-API.md`](docs/LABPLANNER-API.md): its interface; [`docs/LABPLANNER-AUDIT.md`](docs/LABPLANNER-AUDIT.md): a review of its usability
- [`docs/LABSHEET-SPEC.md`](docs/LABSHEET-SPEC.md): the labsheet format; [`docs/LABSHEET-TRANSLATION.md`](docs/LABSHEET-TRANSLATION.md): importing older workbooks
- [`docs/CHARACTERIZATION.md`](docs/CHARACTERIZATION.md): plasmid verification after construction
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md): the bench operations C6 supports; [`docs/ONTOLOGY.md`](docs/ONTOLOGY.md): the nouns and verbs used to index records
- [`docs/OPERATIONS-VOCABULARY.md`](docs/OPERATIONS-VOCABULARY.md): the construction-file operations, written once in `src/C6-Operations.js` and read everywhere else
- [`docs/PLATE-IMAGE-ANALYSIS.md`](docs/PLATE-IMAGE-ANALYSIS.md): colony counting from agar plate photos, based on a review of existing open-source colony counters. The tools are in `bin/plate/` (records `plate.*`, tests `test/plate/*.py`; Python 3.12 with numpy, PIL, scipy, and scikit-image)
- [`docs/GEL-IMAGE-ANALYSIS.md`](docs/GEL-IMAGE-ANALYSIS.md): sizing bands from a photograph of an agarose gel, with the same shape as the plate tools: named dials, a preset per gel type, and settings recorded beside every run. The tools are in `bin/gel/`
- [`docs/RBS-LIBRARIES.md`](docs/RBS-LIBRARIES.md): design of expression-level libraries, using either a degenerate RBS pattern or a RedLibs-based reduction against predicted or measured values
- [`docs/PCR-ANNEAL-SPEC.md`](docs/PCR-ANNEAL-SPEC.md): how an oligo is decided to anneal, and
  where the Tm floor and the ambiguity threshold come from
- [`docs/PCR-MULTITEMPLATE-SPEC.md`](docs/PCR-MULTITEMPLATE-SPEC.md): SOE, PCA and Klenow as PCR
  with a different template list, and the thermocycling loop that keeps its strand pool
- [`docs/QUICKCHANGE-SPEC.md`](docs/QUICKCHANGE-SPEC.md): site-directed mutagenesis on a circle,
  which geometries and mutations it accepts, and what it refuses rather than guess
- [`docs/OLIGOPOOL-SPEC.md`](docs/OLIGOPOOL-SPEC.md) and [`docs/PACKAGING-SPEC.md`](docs/PACKAGING-SPEC.md): file formats
- [`docs/SITE-GUIDE-PLAN.md`](docs/SITE-GUIDE-PLAN.md): the plan for the guide, the reader-facing explanation of each area of the toolkit that the project page's vignettes link into
- [`docs/SITE-REDESIGN-PLAN.md`](docs/SITE-REDESIGN-PLAN.md): the plan for the project page's restructure, from Chris's approved visual direction: the order of the page, the demo shell, the visual tokens, and what the proposal asked for that was already done
- [`docs/ANIMATED-LINE-ART.md`](docs/ANIMATED-LINE-ART.md): how to ask an image generator for the atlas sheets an explainer comic is built from: the style guide, the scene size, the reveal order, the prompt, and why each instruction is there
- [`docs/BIOSAFETY.md`](docs/BIOSAFETY.md): the design note for the biosafety module, open and argued with rather than decided: who it is for, what it would enumerate, and what it would refuse to decide. Nothing in it is built yet
- [`docs/BIOSAFETY-SPEC.md`](docs/BIOSAFETY-SPEC.md): the specification the biosafety module would be built against, proposed and not built. Where it and the design note disagree, this one wins
- [`docs/BIOSAFETY-ONTOLOGY.md`](docs/BIOSAFETY-ONTOLOGY.md): the vocabulary half of that spec. What a biosafety term is and what it deliberately does not carry, the id grammar, the three facets, and the three bridges that join the regulatory vocabulary to construction and characterization files
- [`docs/BIOSAFETY-BUILD.md`](docs/BIOSAFETY-BUILD.md): how that module would be built and, more to the point, how its rows would be checked by one busy person. Review rationed by what a row can do rather than by how many there are, consequences shown instead of rows, and the gel corpus's own lesson that four reviews out of 277 found the systematic failure
- Two explainer pages for that module, written for a reader rather than a reviewer: [`docs/biosafety-proposal.html`](docs/biosafety-proposal.html), one experiment followed all the way through and the same machine run over a gene drive, and [`docs/biosafety-schemas.html`](docs/biosafety-schemas.html), the records and the vocabulary. Neither is in `guide/`, because the guide is a promise about code that exists and none of this is built
- [`docs/biosafety-review.html`](docs/biosafety-review.html): not an explainer but a tool, generated by `test/biosafety/review-page.mjs` from the real corpus and the 33 protocol modules. The first review batch, with a verdict and a free text box on every row and seven questions that need a person. Answers stay in the browser and are copied out by hand; nothing is submitted anywhere
- [`docs/DECISIONS.md`](docs/DECISIONS.md): design decisions and their rationale; [`docs/TOOLKIT-PLAN.md`](docs/TOOLKIT-PLAN.md): planned work
- [`docs/C11-CONNECTOR.md`](docs/C11-CONNECTOR.md): mounting C6 in a C11 installation; [`docs/INSTALLATION.md`](docs/INSTALLATION.md): installing C6
- [`docs/CLEANING-A-DATA-RESOURCE.md`](docs/CLEANING-A-DATA-RESOURCE.md) and [`docs/FOR-REVIEW.md`](docs/FOR-REVIEW.md)

`test/docs-index.test.js` checks that every document in `docs/` is listed here.

---

## Tests

```bash
npm test
```

The tests use [Vitest](https://vitest.dev) for the JavaScript and Python tests for the plate and
lab packet tools. They require Node 20 and `python3` with `openpyxl`. Skipped tests are reported
as failures.

---

## History

C6 began as a project with ChatGPT to translate **ConstructionFileSimulator**, a Java package for
simulating and validating cloning schemes, into Google Apps Script. Targeting Apps Script required
a bag of pure functions with no dependencies, which is why the same code later ran without
modification in the browser, in Node.js, and with LLMs. Development continued with Claude in Fall
2026, when the design, planning, inventory, and plate image analysis tools were added.

---

## Repository

[GitHub: UCB BioE Anderson Lab](https://github.com/UCB-BioE-Anderson-Lab/C6-Multiplatform)

## License

MIT License © University of California, Berkeley
