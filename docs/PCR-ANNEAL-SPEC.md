# How an oligo is decided to anneal

**The governing document for `src/C6-Anneal.js` and for the annealing half of `PCR` in
`src/C6-Sim.js`.** Written at stage 3 of the PCR port (plan `20261210T101833-4c0b`, from Chris's
message `1a2612aa84e0258e`), because the behaviour it describes is new and nothing else decided it.

Before stage 3 C6 had no clause here at all: `PCR` asked `templateSeq.indexOf(forwardSeq.slice(-18))`
and called anything else "does not exactly anneal". That is not a model of annealing, it is a string
search, and it refuses exactly the primers that mutagenesis, SOE and QuickChange are made of.

## The contract

```
findAnnealSite(oligo, template, opts) -> { index, tm, tail, anneal } | null
```

- `template` is the strand whose sequence the oligo **matches** (the oligo base-pairs with the
  other one). This is the convention `PCR` already used, and CFS's `rcB`.
- `index` is the index on that strand of the oligo's **3'-terminal base, inclusive**. CFS returns
  the exclusive position after it (`bestIndex + 6`); C6 returns the base, because every caller
  wants the last base the oligo covers.
- `tail + anneal === oligo`: `anneal` is the 3' part that pairs, `tail` the 5' part that does not.
  C6 has never materialised that split before, and stages 4 and 5 (PCA, SOE, QuickChange) need it.
- `null` means no site reaches the Tm floor (CFS's `-1`).
- **More than one site at or above the ambiguity threshold throws** (CFS's `-2`), as `goldengate`
  already does for restriction sites. Returning the first of two sites reports half the truth with
  no sign anything was wrong.

## The algorithm, ported from CFS

`ConstructionFileSimulator` commit `0e5cbb5`,
`src/org/ucb/c5/constructionfile/simulators/ExtensionSimulator.java:74-141`:

1. **Seed** on the exact 3'-terminal `SEED_LENGTH` = 6 nt, by `indexOf`, no earlier than
   `MIN_SEED_START` = 12 (CFS's scan starts at 11 and searches from `index + 1`; see the threshold section).
2. **U-anchor.** The seed is replaced by `UUUUUU` on both the oligo and the template prefix, and
   the vendored EDNAFULL matrix (`src/jaligner/matrix/matrices/EDNAFULL_1`, Todd Lowe 1992 with
   CFS's own modification) scores `U` against any base −99 and `U` against `U` +5. That forces the
   alignment to put the two 3' ends on each other instead of sliding to a better-scoring but
   biologically impossible register. The seed bases are written back before scoring.
3. **Smith-Waterman with Gotoh affine gaps** over the 3'-most `ALIGN_WINDOW` = 40 nt, gap open 15,
   extend 2, as CFS passes to jaligner. Written out in `C6-Anneal.js` (~150 lines): there is no
   jaligner for JS, and the modified matrix means a stock library would not do it anyway.
   An exactly-matching 3' end skips the alignment: Smith-Waterman over two identical strings
   returns the ungapped identity alignment and nothing else, and that is the ordinary primer, so
   it is computed directly. Without that fast path 2000 PCRs take half again as long.
4. **Score** the aligned duplex with `tm()` from `C6-Tm.js` (SantaLucia 1998 nearest-neighbour;
   stage 2 of this port replaced CFS's empirical formula).
   **The duplex scored is the hotter of two: the whole alignment, and its exactly-matching 3'
   run.** When the exact run wins, it is the site's `tm` and its `anneal`, and everything 5' of it
   is `tail`. The alignment's extent is set by EDNAFULL scores, not by stability: a tail that
   happens to share alternate bases with the template (`TCTC` over `TATT`) scores positive and is
   pulled into the alignment, and scoring that whole stretch made an exact 18-mer at 44.7 °C read
   36.4 °C and fall under the floor. A 5' tail that pairs badly does not destabilise the 3' duplex;
   it simply does not pair, which is what `tail` already means. The exact run is the same perfect
   duplex the fast path in step 3 already scores, so the two paths now agree.
   Only that run, not every 3'-anchored stretch: `tm()` returns nonsense on a fragment that is
   heavily mismatched or cut from inside a gapped region (decoys on T4 and pGhost4 scored 402921 °C
   and 1293 °C when every stretch was tried), so a mismatched stretch is scored only as part of the
   whole alignment, as before; such a segment is now refused rather than scored (see "What
   `tm()` refuses to score" below). (Added 2026-12-11, historic case pLys20#1, test
   `pcr-extension.test.js` "a tail the alignment pulls in…". CFS scores the whole alignment; this is
   a deliberate departure.)
5. **Decide**: highest Tm wins; below the floor there is no site; two sites at or above the
   ambiguity threshold throw.

### What `tm()` refuses to score

The two-state nearest-neighbour model gives `Tm = ΔH / (ΔS + R ln(Ct/4))`, and that is a melting
temperature only when duplex formation is exothermic (`ΔH < 0`) and the denominator is negative.
Single-mismatch stacks (`IMM`) can carry positive ΔH and ΔS, so a segment holding several of them
can sum to a positive ΔH, a denominator near zero, or both. The formula then returns a number
that is not a temperature: 402921 °C, 4595 °C, −385527 °C (measured 2026-12-11; the first is
`TGTAATAACCGACCGGTCATAC` over `TCTGAGTGCAGGGCGGTATTAC`).

So each segment `tm()` scores (a run, split as in `C6-Tm.js`'s conservative rule) is **refused**,
given no Tm at all, unless its 1 M duplex satisfies

- `ΔH < 0` and `ΔS + R ln(Ct/4) < 0`, and
- `Tm(1 M) ≤` the hottest Watson-Crick stack's own `ΔH/ΔS` (SantaLucia 1998 Table 2, GG/CC,
  402.0 K = 128.9 °C): the limit of an infinite polymer of the most stable stack. No duplex the
  model describes is more stable than that.

A refused segment is treated like one with no parameter: it is skipped and the best remaining
segment is reported. When nothing remains, `tm()` returns `-Infinity`, which already means
"never anneals", so a duplex the model cannot represent fails closed instead of winning the
annealer's highest-Tm comparison. It is not clamped: clamping would hand a garbage decoy the
ceiling, the hottest Tm there is. Refusal is per segment, not per duplex, so an ordinary primer
with one mismatch is scored as before. (A single mismatch can read up to ~1 °C above the matched
duplex, through some G·T stacks; that is the published parameters, not a defect.)

Enforced by `test/tm-nn.test.js` "(e) a duplex the model cannot represent is refused".

### A mismatch one pair from the end

Every single-mismatch paper behind `IMM` measured internal mismatches only, and excludes
terminal and penultimate ones; Allawi & SantaLucia 1997 (Biochemistry 36:10581, "Effects of
Terminal and Penultimate G·T Mismatches") says caution is required at the penultimate position,
particularly next to a terminal A-T. So a segment whose second or second-to-last pair is a
mismatch is scored two ways, with the `IMM` stack and with the end pair and the mismatch frayed
off, and the **lower** Tm is kept (repeated while the new end is again penultimate). A reading
that cannot be scored counts as `-Infinity`. (Added 2026-12-11, Chris msg 1a266475516b126c:
"consistent with the publications' measurements".)

Enforced by `test/tm-nn.test.js` "(f) penultimate mismatch", seen red with the rule disabled.

**Mismatch tolerance is not an explicit budget.** It is a consequence of the alignment plus the Tm
floor, in CFS and here.

## The two thresholds, and why they are not CFS's numbers

CFS uses 40 °C and 55 °C. Both were calibrated against **CFS's own** Tm formula, which stage 2
replaced. Carrying them across unchanged would have moved the boundary silently, so both were
re-derived against the nearest-neighbour model over the same corpus.

`test/derive-anneal-thresholds.mjs` is the derivation, and it is runnable. It takes the 15 ported
CFS cases in `test/pcr-corpus.test.js` and splits every exact-seed hit of every oligo on every
template, both strands, into two populations: the **intended** site (the hottest, which is the one
the expected product is built from) and the **decoys** (all the rest).

| population | n | coldest | median | hottest |
|---|---|---|---|---|
| intended sites | 55 | −17.4 | 54.2 | 75.0 |
| decoys | 148 | −36.3 | −12.2 | 16.1 |

**Floor: 40 °C.** The decoys top out at 16.1 °C, so the floor's lower bound is wide open. Its
ceiling comes from a case the CFS corpus does not contain: **a perfect 18 nt duplex is 44.7 °C**
under this model at 50 mM Na⁺ and 0.25 µM, and that is what C6's own long-standing PCR case
(`test/C6-Sim.test.js`) and the ExtensionSimulator convention cases use. 45 °C was tried first, on
the conservative rule, and it refused those primers: refusing an exact 18 nt primer is not
conservatism, it is a wrong answer. So the admissible range is 16.1 < floor < 44.7, and the
conservative rule takes the high end of it, with margin for the salt and concentration a caller may
not have set: **40 °C**. That this is also CFS's number is a coincidence of two derivations, not an
inheritance. **Cases deciding it: 2 set the ceiling** (the 44.7 °C exact-duplex cases, which fail at
45 and pass at 40), 148 decoys set the lower bound, and 0 corpus cases fall in between. The 3 CFS
sites below the floor are the SOE oligos, which anneal to the other fragment rather than to this
template and are correctly refused.

**Ambiguity: 50 °C, down from CFS's 55.** Two measured cases bracket it:

- a template carrying the same **18 nt** site twice (`testPositiveAnneals`, and C6's own PCR case)
  scores 44.7 °C at each copy and **must not** throw — the hotter copy wins, which is the
  documented convention. So the threshold must be above 44.7.
- a template carrying a **26 nt** site twice (`testExceptionCases`) scores 53.2 °C at each and
  **must** throw: that is cross-priming. So the threshold must be at or below 53.2.

CFS's 55 is outside that window. Carried across unchanged it would have stopped the ambiguity check
firing at all on the one case written to make it fire — the check would still have been there, and
would have checked nothing. Inside the window the conservative rule takes the **low** end, because a
lower threshold throws more often and so calls fewer reactions clean. 50 °C keeps a margin either
side. **2 cases decided it, one at each end**; no other corpus case has two sites above 20 °C.

**Seed start: 12, CFS's own number.** 13 was tried, as the conservative reading, and C6's canonical
PCR case says no: its 54 nt template's intended site starts at 0, seed at 12. The stage-1
convention test had asserted the opposite, from a reading of ExtensionSimulator's *javadoc*; the
Java *code* starts its scan at 11 and searches from `index + 1`, so it admits a seed at 12. That
stage-1 case was corrected rather than satisfied, and says so in a comment. It is the one stage-1
expectation this stage changed.

Both are named, exported and overridable per call (`opts.tmFloor`, `opts.tmAmbiguous`).

## Two circularity defects fixed at the same time

- **Rotation now respects `isCircular`.** `PCR` rotated unconditionally, so a *linear* template
  whose reverse site lies 5' of the forward site wrapped around the end and returned a product for
  a reaction that cannot happen. A linear template is not rotated, and that ordering now throws.
- **A circular template is doubled for the search**, so a primer straddling the plasmid's arbitrary
  origin is found. Doubling makes every site appear twice, so `opts.period` tells `findAnnealSite`
  the real length and sites are counted once per position on the circle; without it every plasmid
  primer would be reported as ambiguous.

## What this does not yet cover

`PCR` still takes **one** template. SOE, PCA and Klenow are the multi-template loop, and they are
stage 4 of the port; the corpus cases for them remain expected-fail, as does the MG1655 genomic
case (CFS's 4.5 MB fixture is not vendored here). QuickChange is stage 5 and needs a design
conversation first.
