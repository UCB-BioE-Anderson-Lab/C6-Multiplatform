# The guide: a reader's explanation of C6, section by section

The project page shows eight vignettes, one per area of the toolkit, each a running demo. A
vignette proves the thing works. It does not explain what the thing is. A reader who wants to
know what a Polynucleotide represents, why a construction file has the operators it has, or what
the freezer model does when a labsheet is issued has nowhere on the site to go: the reference
pages list 430 functions and 50 capabilities, and `docs/` holds design records that argue
decisions rather than teach the result.

The guide is that missing middle. Every vignette gets a "read more" that lands in it.

## What the guide is not

It is not a reformatting of `docs/`. Those files are decision records, and they read like it:
"where should it be declared?", "considered, and deliberately not adopted", "OPEN". They are
source material for the guide, and in several places the guide will be the first plain statement
of a thing those files only argue about. It is not the function reference either, which already
exists and is generated. The guide is written prose with diagrams, for a person who wants to
understand the system before using it.

## The organizing principle

One page per area of the toolkit, because that is how the software is actually divided and the
division is already machine checked: `bin/c6-siteindex` sorts all 50 capability records and all
430 function records into the areas in `docs/site/tools.json`, and the project page's demos are
one per area. A guide organized any other way would drift from the code within a release.

The namespaces of the capability records are the proof of the division: `cf.*` and `oligo.*` and
`design.*` are one body of work on sequences, `labsheet.*` and `solution.*` and
`thermocycler.*` are the bench, `sample.*` and `provenance.*` are the freezer, `plate.*` and
`gel.*` are photographs, `experiment.*` is the workflow that joins them.

The lifecycle (goal, materials, design, build, characterize, record) is the other axis, and it
is real: it is what the skills in `sharables/skills/` are organized by. It gets one page of its
own, the agent page, rather than being made the spine of the whole guide, because a reader
looking up what Gibson does to overhangs should not have to know which phase it belongs to.

## The pages

### `guide/index.html`: How C6 works

The outline page, and the only one that is not about a single area. A reader who lands here
should be able to see the whole shape in one screen and then choose.

1. The one paragraph version: an experiment described in words becomes a design whose every
   molecular step has been simulated on the actual bases, then a bench plan, then results read
   back off photographs and reads.
2. The lifecycle as a diagram: goal, materials, design, build, characterize, record, with the
   area that serves each phase named on it and linked.
3. The eight areas, each a short paragraph and a link.
4. What C6 does not do, lifted from README and stated plainly: no optimization, no robotics, no
   choosing among valid designs.
5. Where the reference lives: the function pages, the capability pages, the source.

### `guide/dna.html`: DNA

The long one, and the spine of the guide. It is one page rather than four because the argument
is cumulative: the construction file only makes sense once the Polynucleotide does, and the
operators only make sense as functions on it. It carries a sticky table of contents. If it
outgrows that, the seam to split on is between the molecule (1, 2, 6) and the procedures
(3, 4, 5), not between any two adjacent sections.

1. **The polynucleotide.** The object, with diagrams. A plain string of bases cannot say whether
   a molecule is double stranded or single, circular or linear, blunt or has a four base 5'
   overhang, phosphorylated or not; every one of those decides whether the next enzyme works.
   The fields, what each means at the bench, and the states that are legal. Mark every 3 prime
   end in every diagram with a half barb, never a full arrowhead.
2. **What you can ask of a sequence.** Reverse complement, melting temperature and which model
   computes it, GC content, self complementarity, repeats, translation, open reading frames.
   Short, concrete, one worked example each. This is the section a reader reaches from the
   sequence utilities vignette.
3. **The construction file.** The format and its citation (Anderson et al., 2023). Named
   intermediates and why a step refers to a product by name. The grammar of a step. What a whole
   file looks like for a real two fragment assembly.
4. **Every operator, and what it does to the bases.** PCR, Digest, Ligate, GoldenGate, Gibson,
   Transform, Phosphorylate, Dephosphorylate, Assemble, Pick. One subsection each: what goes in,
   what comes out, which fields of the Polynucleotide it reads and which it changes, and the
   ways it fails with the message the simulator actually prints. This is the densest and most
   useful part of the guide and it does not exist anywhere today.
5. **Designing the oligos.** EIPCR and the assembly standards it serves (BioBrick, MoClo,
   BglBrick, RBSLib). Constraint based specification with the Eugene vocabulary, and enumeration
   of every design that satisfies the rules together with the reason each rejected one failed.
   RBS libraries, both methods, from `docs/RBS-LIBRARIES.md`.
6. **Finding the parts in a bare sequence.** Feature mapping, grouping into transcriptional
   units, inferring which coding sequences are likely expressed, and what that inference is and
   is not evidence of.
7. **Published kits and techniques.** An index, seeded with two or three and designed to grow.
   Each kit is its own page under `guide/techniques/`.

### `guide/views.html`: Drawing DNA

Four levels of detail on one molecule, the coordinates the command line and the browser share,
and the rules a figure follows. Separate from the DNA page because it is about pictures rather
than molecules, and because the drawing conventions are being settled as their own piece of
work. The 3 prime half barb rule is stated here and referenced from the DNA page.

### `guide/bench.html`: From the file to the bench

The labsheet pipeline, end to end: compile, sessions and why work is grouped into them,
decisions the compiler refuses to make by rule, the packet, tube labels, controls, media and
solution recipes, thermocycler programs. Then issue and receive: what happens to the freezer
when a sheet goes out and when it comes back. Source: `docs/LABPLANNER.md`,
`docs/LABSHEET-SPEC.md`, `docs/LABPLANNER-API.md`, the seven `labsheet.*` capabilities.

### `guide/inventory.html`: The freezer

The ontology of wetlab samples, walked through: the four tiers from `docs/ONTOLOGY.md`, stated
positively rather than as the argument that document makes. Boxes, plates, wells, and what a
sample record is. Holds: why space is reserved for a construct that does not exist yet, and what
is released when it fails. Provenance. What a reaction is set up from, which is the question the
freezer exists to answer.

### `guide/images.html`: Reading photographs

Two pipelines with the same shape. Colony counting: the thirteen `plate.*` steps in the order
they run, from finding the dish to the overlay, with a real photograph carried through. Band
sizing: the nine `gel.*` steps likewise. Then what they share: named dials rather than magic
numbers, a preset per plate or gel type, the settings recorded beside every run, and the overlay
as the thing a human checks the machine against. Ends with what a count or a size is evidence of
and what it is not.

### `guide/verification.html`: Did it work?

Reads against the intended map, characterization files, phenotype calls on a pick, and what the
word verified is allowed to mean. Carries the honesty rule the whole site is held to: a
photograph of a gel, a prediction made from a designed sequence, and a demonstrated verification
are three different kinds of claim and the page says which is which every time. Source:
`docs/CHARACTERIZATION.md`.

### `guide/agents.html`: Working with an agent

How C6 is actually used. The skills and what a skill is (entry, claims, invariants), the six
phases and the check between each, what the agent reads when it opens the folder, and setting it
up in Claude Code, Codex or a browser chatbot. Links to the existing prompt runs page rather
than repeating it.

### `guide/techniques/`: one page per published technique

Seeded, not finished: a kit page states what the kit is, the paper it comes from, the parts and
sites it depends on, the construction file idiom that implements it, and a worked example that
simulates. Start with MoClo, BioBrick and BglBrick, since the design code already serves all
three.

## File structure

GitHub Pages serves the repository root, where `index.html`, `tools.html` and `prompts.html`
already sit, with every asset under `docs/site/`. The guide follows that:

```
guide/
  index.html              How C6 works: the outline page
  dna.html                the long one
  views.html
  bench.html
  inventory.html
  images.html
  verification.html
  agents.html
  techniques/
    index.html            the kit index
    moclo.html
    biobrick.html
    bglbrick.html
docs/site/
  guide.css               only what site.css does not already carry
  guide.js                the sticky table of contents, nothing else
  guide/                  figures: one SVG per diagram, named for its section
    polynucleotide-fields.svg
    cf-step.svg
    ...
bin/
  c6-siteguide            builds guide/index.html's area list and checks the cross links
test/
  docs-site-guide.test.js
```

A page is hand written HTML using the stylesheet the rest of the site uses, in the register the
homepage already has: plain English, one claim a sentence, no sentence that anticipates an
objection. Diagrams are SVG committed to the repository, not generated at load.

## What the tests will enforce

The site's existing tests are the model: `docs-site-counts.test.js` fails when a number on a
page stops matching the index, and `docs-index.test.js` fails when a document exists that the
README does not name. The guide gets the same treatment, and the tests come with the pages
rather than after them.

1. Every area in `docs/site/tools.json` has a guide page, and every guide page is an area.
2. Every vignette on the project page carries a "read more" link, and every one of those links
   resolves to a file and, where it names a fragment, to an id in that file.
3. Every operator the simulator implements has a subsection on the DNA page, derived from the
   source rather than from a list written by hand. This is the one that will catch drift.
4. Every capability record is named by exactly one guide page, so a capability cannot be added
   without a sentence somewhere saying what it is for.
5. Every page is reachable from `guide/index.html` and from the site navigation.
6. The accessibility rules the project page already passes apply unchanged.

## Order of work

`guide/index.html` and the DNA page's first section fix the register and the diagram style, so
they come first and are reviewed before the rest is written. After that, six of the pages are
independent of each other: views, bench, inventory, images, verification and agents share no
content and touch no common file except the navigation and the test.

The techniques pages come last. They depend on the DNA page's operator sections existing, since
a kit page is mostly a construction file idiom plus the paper it came from.
