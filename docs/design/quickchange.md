# QuickChange in C6: the proposed shape

**SUPERSEDED 2026-12-11 by `docs/QUICKCHANGE-SPEC.md`.** Chris, msg `1a267598286e3a20`: *"so, we
should have quickchange in there. Make it"*. It is built. Questions 2 to 8 below were answered in
that spec, each taking the conservative reading, and each is a sentence the Dec 16 session can
overturn. This file is kept for the audit it records and for what the questions were before they
were answered.

**NOT BUILT, AND NOT TO BE BUILT FROM THIS NOTE** (true until 2026-12-11).** This is stage 5 of the PCR port
(plan `20261210T101833-4c0b`, from Chris's message `1a2612aa84e0258e`), and the stage-4 audit
put it behind a design conversation rather than behind code: QuickChange is **not in CFS**
either (zero hits in its `src/` and `test/`), so there is nothing to port and every decision
below is new. `docs/PCR-MULTITEMPLATE-SPEC.md` § *What this does not cover* is where that was
recorded; this file is the proposal it points at.

Today `simCF` throws `Unsupported operation: QuickChange`, and
`test/C6-Sim.test.js:177` asserts it. That test stands until the conversation happens.

**Question 1 below is DECIDED, by Chris, 2026-12-10, msg `1a261654d71da5d7`:** *"Klenow, SOE,
PCA, PCR, QuickChange are all distinct operation terms. In terms of implementation they all can
be executed with the same PCR function, but at the level of the construction file they are all
separate things that can have their own separate rules about them."* (Transcribed from a
dictated message; the first words arrived as "glenel so so PCR quick change".) So QuickChange
gets its own row in `src/C6-Operations.js` and its own CF-level rules, and the KLD spelling is
not a substitute for it. That is the shape stage 4 already built for SOE, PCA and Klenow:
distinct operation terms over one shared `PCR` implementation. Questions 2 to 8 stand.

## The shape

```
QuickChange(forward_oligo, reverse_oligo, template) -> circular product
```

One row in `src/C6-Operations.js`: `inputFields` and `oligoInputs` as `PCR` has them,
`dnaInputs: ['template']`, `verb: 'quickchange'`.

The biology it is modelling, and why it is not `PCR`:

- The two primers are **mutually complementary** — the same locus, opposite strands, both
  carrying the mutation. They are not a pair flanking an amplicon.
- The template is a **circular plasmid**, and each primer extends all the way around it. So
  the reaction is **linear amplification**, not exponential: no primer-binding site is ever
  created on a product strand.
- The product is a **circular** plasmid (nicked, in the tube), identical to the template except
  that the mutation is written in. In the lab, Dpn I then digests the methylated parental
  template.

That makes the simulation small and unlike `PCR`'s: no rotation, no extension loop, no strand
pool. The answer is the template with the primers' bases substituted at the annealing locus,
circularity preserved. `findAnnealSite` already returns the `tail`/`anneal` split that locating
that locus needs (`docs/PCR-ANNEAL-SPEC.md`), and a mismatch inside the annealing region is
exactly what stage 3 was built to tolerate.

## The alternative CF spelling: KLD

The same bench result is reachable with operations C6 already has, and some of this lab's
protocols are written that way:

```
pcr        forward_oligo reverse_oligo template   ->  linear product
phosphorylate                                     ->  5'-phosphorylated ends
ligate                                            ->  circular product
```

Here the primers are **back-to-back on the circle** (3' ends pointing away from each other),
not complementary, so the existing `PCR` path handles the amplification and
`Phosphorylate` / `Ligate` close the circle. Both rows already exist in
`src/C6-Operations.js` (added 2026-11-10 on Chris's instruction, for exactly this).

So a real question below is whether `QuickChange` earns its own operation at all, or is sugar
for three steps that already simulate correctly.

## Open questions, for the session with Chris

1. ~~**One operation, or sugar for the KLD route?**~~ **DECIDED: its own operation term**
   (Chris, 2026-12-10, msg `1a261654d71da5d7`; see the head of this file). The CF vocabulary and
   the implementation are separate questions: sharing the `PCR` function underneath does not make
   two operations one name.
2. **Which primer geometries are accepted?** Classic QuickChange is fully complementary primers.
   The common modern variants are partially overlapping, and KLD's are back-to-back. Does
   `QuickChange` accept all three and dispatch, or accept one geometry and refuse the others by
   name ("these primers are back-to-back; write this as pcr / phosphorylate / ligate")?
3. **What mutation kinds?** Substitution is the easy case. Insertions and deletions live in the
   primers' 5' ends and change the product's length, which changes every downstream slot
   coordinate. Pick the set now; a simulator that silently mishandles an insertion is worse than
   one that refuses it.
4. **Whose bases win at the locus — primer or template?** The primer's, presumably, since the
   mutation is the point; but the rule has to be written, including what happens when the two
   primers disagree with each other.
5. **Does annotation survive?** The template is an annotated plasmid. Substitutions keep every
   slot in place; indels shift them. Say whether the product carries slots through, and what
   happens to a feature the mutation lands inside.
6. **Thresholds.** The annealing floor and the ambiguity threshold were re-derived at stage 3
   against a conservative thumb. A mismatched QuickChange duplex is the case most likely to sit
   under the floor, and both primers anneal at the same locus, so the "more than one hot site
   throws" rule needs checking against this reaction before it is reused here.
7. **Is Dpn I in scope?** Modelling parental-template removal is lab reality, not DNA structure.
   The default answer is no (the simulator returns the mutant plasmid), but it should be a
   decision, not an omission.
8. **What are the acceptance tests?** There is no CFS corpus to port. The proposal is a handful
   of real QuickChange constructions from this lab, with the expected product sequence, supplied
   in the session.
