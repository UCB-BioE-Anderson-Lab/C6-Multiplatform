# QuickChange in C6

**Status: BUILT.** Chris, 2026-12-11 (msg `1a267598286e3a20`): *"so, we should have quickchange
in there. Make it"*, answering the state report that QuickChange was the one operation of
PCR/SOE/PCA/Klenow/QuickChange still throwing `Unsupported operation`.

`docs/design/quickchange.md` is the proposal this replaces. It left eight questions for a design
session on Dec 16; question 1 was decided by Chris on 2026-12-10. **Questions 2 to 8 were decided
HERE, by Cortex, each one taking the conservative reading — refuse rather than guess — so that
the operation exists and every choice is visible and reversible.** They are listed below with
their reasoning, and each one is a sentence Chris can overturn on Dec 16 by saying so; none of
them is buried in the code.

There is nothing to port: QuickChange does not exist in ConstructionFileSimulator either (zero
hits in its `src/` and `test/`).

## 1. It is its own operation term

DECIDED by Chris, 2026-12-10, msg `1a261654d71da5d7`. One row in `src/C6-Operations.js`
(`quickchange`), one parser case, one simulator case. The KLD spelling (`pcr` /
`phosphorylate` / `ligate`) remains a different construction file describing a different
reaction, and is not rewritten into this one or out of it.

```
QuickChange  forward_oligo  reverse_oligo  template  output
```

## 2. Accepted primer geometry: the two footprints must OVERLAP

The two primers must cover overlapping stretches of the template, on opposite strands. Classic
QuickChange (fully complementary primers) and the modern partially-overlapping designs both
satisfy this.

**Back-to-back primers are refused by name**, with the message that the reaction is a KLD and
the construction file should say `pcr / phosphorylate / ligate`. *Why refuse rather than
dispatch:* C6 already simulates that route correctly with operations it has, so accepting it
here would be a second spelling of a reaction already spelled, and the first thing it would cost
is the ability to tell a mis-designed QuickChange from a deliberate KLD.

**Enforced by** `quickchange()`'s overlap test, and `test/quickchange.test.js` (c).

## 3. Mutation kinds: substitution, insertion and deletion

All three, up to `QC_MAX_INDEL` = 60 bases, written anywhere in the primers' overlap.

An indel changes the product's length, so the simulator has to know how many template bases each
primer displaces, and that is the only thing an indel makes ambiguous. The rule: a QuickChange
primer is `[5' homology arm][mutation][3' homology arm]`, so the footprint is the one under which
the 5' arm matches the template **exactly** for as long as possible. A footprint out of register
by the size of the indel puts the arm out of phase and its exact match collapses to chance
length, so the right answer wins by a wide margin rather than by a threshold.

**Two refusals, both fail-closed:** fewer than `QC_MIN_ANCHOR` = 8 bases of exact 5' homology
under every candidate footprint, and a tie between two candidates (a repeat at the locus). The
simulator says which, and does not pick.

**Enforced by** `qcFootprint()`, and `test/quickchange.test.js` (b), (d), (h).

## 4. Whose bases win, and what if the primers disagree

The primers'. The mutation is the point of the reaction, and a template base inside a primer's
footprint is displaced by it.

**The two primers must agree.** Each primer is read independently and each gives a whole product
circle — the forward primer's circle on the top strand, the reverse primer's on the bottom. The
product is returned only when those two circles are the same molecule (compared as circles, so a
rotation counts as the same). If they are not, the reaction throws and names both lengths.

*Why this shape:* the alternative is to believe one primer and use the other only to locate the
locus, which would simulate a pair of primers spelling two different mutations as a clean success.
Agreement is not a check bolted on; it is how the product is computed.

**Enforced by** the circle comparison in `quickchange()`, and `test/quickchange.test.js` (e).

## 5. Annotation: a library template is refused

A template carrying oligo-pool slots (`docs/OLIGOPOOL-SPEC.md` § 5.3) is refused, by name.

*Why:* PCR carries slots through because it knows exactly how the amplicon maps onto the
template's coordinates. A mutagenesis that may insert or delete bases inside the region a slot
occupies has no such mapping written, and carrying the slots through unshifted would be silently
wrong, while dropping them would lose the library without saying so. **Losing the metadata is
worse than losing the bases, because it fails silently.**

An ordinary annotated plasmid keeps its origin: the product is built as
`template[0 .. footprint) + forward_oligo + template[footprint .. end)`, so every coordinate
outside the footprint is unchanged (shifted by the indel, where there is one). Only when the
footprint straddles the template's origin is there no index to keep, and the product then begins
at the forward primer.

**Enforced by** the `hasSlots` refusal in `quickchange()`, and `test/quickchange.test.js` (g).

## 6. Thresholds: PCR's, unchanged

The same `TM_FLOOR` (40 C) and `TM_AMBIGUOUS` (50 C) as PCR, through the same
`findAnnealSite` (`docs/PCR-ANNEAL-SPEC.md`), and the same doubled-template search with `period`
for a primer straddling the origin.

The ambiguity rule needed checking here, because the design note flagged it: both primers anneal
at the same locus, so would each count the other's site as a second hot site? **No** — each primer
is searched on the strand it matches, and the other primer is not on that strand. The two sites
are one site on each of two strands. A mutagenic primer's mismatch is interior by construction,
which is exactly the case stage 3 was built for.

**Enforced by** `test/quickchange.test.js` (a) and (f): (f) is a QuickChange on a plasmid
carrying a second copy of the locus, which throws for multiple annealing sites.

## 7. Dpn I is out of scope

The simulator returns the mutant plasmid. Digesting the methylated parental template is lab
reality, not a property of the DNA, and the construction file does not model methylation state.
A CF that wants the step written down can say `digest`, but C6 will not infer it.

## 8. Acceptance tests

`test/quickchange.test.js`, built cases, since there is no CFS corpus to port:

| | |
| --- | --- |
| (a) | a point substitution with fully complementary primers: product is the template with one base changed, length unchanged, origin kept |
| (b) | a 6 bp insertion: product is 6 bp longer, bases correct on both sides |
| (c) | back-to-back primers: refused, message names pcr / phosphorylate / ligate |
| (d) | a 9 bp deletion: product is 9 bp shorter |
| (e) | primers spelling different mutations: refused |
| (f) | a duplicated locus: refused for multiple annealing sites |
| (g) | a library template: refused |
| (h) | a mutation 3 bases from the primer's 5' end (no 5' arm): refused, not guessed |
| (i) | partially overlapping primers (the modern design), substitution |
| (j) | a linear template: refused |
| (k) | the locus straddling the template's origin |
| (l) | end to end through `simCF`, from construction-file text |

## What this does not cover

- **Primer dimers, template secondary structure, extension efficiency.** Nothing in C6 models
  them for PCR either.
- **The nicked product.** The product is returned as an ordinary circular `Polynucleotide`.
  C6's Polynucleotide has no representation for a nick, and the ligation that seals it happens
  in the cell after transformation.
- **A bulged primer** (an unpaired loop in the duplex, as opposed to an indel written between two
  arms). The nearest-neighbour model has no bulge-loop parameters, so `tm()` refuses to score one
  and the site is rejected: the same limit as PCR, dev W247.
