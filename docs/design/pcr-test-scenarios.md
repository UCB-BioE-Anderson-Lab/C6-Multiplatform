# PCR simulation: the scenario inventory

**Written before any test code, deliberately.** This is stage S1 of plan `20261210T134556-55c3`,
authorized by Chris, 2026-12-10, msg `1a261e795008f7d8`: *"Yeah, think broadly about scenarios.
We want a rich test suite. I also have tons of historic experiments in the repos, as well as
older ones from grad school and postdoc we could potentially dig up and test."*

It enumerates the axes along which a PCR/annealing simulation can be wrong, reasoned from the
**biology** rather than from what `src/C6-Sim.js` and `src/C6-Anneal.js` happen to do today. For
each axis it states an **invariant** a generator can check, says whether a **golden** output is
knowable without trusting the implementation, and names which of the **46 existing cases** cover
it. The axes with no case are the gap list, and they are the point of the document.

**62 dimensions. 25 covered, 6 partially covered, 31 with no case at all.**

## How the coverage column was filled

By reading the test files and measuring the fixtures, not from memory. The 46 cases are:

| file | cases | what they are |
|---|---|---|
| `test/pcr-corpus.test.js` | 15 | CFS `PCRSimulatorTest1`, ported verbatim (1 `it.fails`) |
| `test/pcr-corpus2.test.js` | 12 | CFS `PCRSimulatorTest2` and `Test3` (2 `it.fails`) |
| `test/pcr-extension.test.js` | 6 | the anneal-index contract, written from `ExtensionSimulator`'s javadoc |
| `test/pcr-multitemplate.test.js` | 5 | the multi-template pool's own claims |
| `test/tm-nn.test.js` | 8 | the nearest-neighbour model against its paper and against Biopython |

`test/tm.test.js` (the 26 UPenn Tm ranges) is **not** in the 46: it was dropped as an acceptance
test on 2026-12-10 (commit `ac126a82`) because it measures agreement with CFS, which fails 11 of
its own ranges. It survives as a record of the disagreement, and 23 of its 26 cases are `it.fails`.

Three fixture properties were **measured** rather than eyeballed, because the eyeball answer and
the true answer differ:

- **GC content** of every template in the corpus lies between **39% and 57%**. There is no
  GC-rich and no AT-rich fixture anywhere in the suite.
- **The longest homopolymer run** in any fixture is **8 nt**. Nothing stresses polymerase slippage.
- **Every primer's 3'-terminal 18 nt occurs exactly once** across both strands of its template
  (except in the cases that are *meant* to find no site). The suite has no fixture where a primer
  site is genuinely repeated, so the repeat-ambiguity path is reached only by the hand-built
  two-band case in `pcr-multitemplate`.

Four circular cases were measured to **span the origin** (`testCRISPRExample`,
`testDegenerateOligos1`, `testDegenerateOligos2`, `testCircular`): the forward site sits
downstream of the reverse site on the given strand, so the product wraps through index 0. That
axis is covered, which reading the test names would not have told you.

---

## A. Template topology

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D1 | linear template, both sites interior | the product equals fwd 5' tail + the template substring from the fwd 3' site to the rev 3' site + revcomp of the rev primer, verbatim | yes, by construction | `corpus1 testSimplePCR`; `corpus2 testSimplePCR`, `testOrdinaryPCR`, `testRespectsSixBases`, `testIndependent` |
| D2 | circular template, product not crossing the origin | the product is identical to the product from the same sequence linearised at any point outside the amplicon | yes | `test5PrimeTails`, `testLong5PrimeTails`, `testCRISPRExample2` |
| D3 | circular template, product spans the origin | the product is a substring of `seq + seq` (not of `seq`), and its length is `(revIdx - fwdIdx mod len) + 1` plus the tails | yes | `testCRISPRExample`, `testCircular`, `testDegenerateOligos1`, `testDegenerateOligos2` (measured) |
| D4 | circular, a primer **site** itself straddles the origin | rotating the template so the site is split across index 0 must give the identical product to any other rotation | yes | **none** |
| D5 | linear template, site runs off the end (truncated site at a terminus) | a site that would need bases beyond the end must not anneal: a linear template is not a circle | yes (it is a refusal) | **none** |
| D6 | rotation invariance of a plasmid | for all rotations r of a circular template, `PCR(f, r, rotate(t, r))` is the same polynucleotide | yes | **none** |
| D7 | strand-input invariance | giving the template as its reverse complement, with the primers unchanged, must give the same product | yes | **none** |

## B. Base composition

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D8 | GC-rich amplicon (>75%) | the product is still exactly the tail+substring+revcomp concatenation; GC content changes the Tm, never the sequence | product: yes. Tm: **directional only** | **none** (max measured 57%) |
| D9 | AT-rich amplicon (<25% GC) | same concatenation invariant; and the predicted Tm must be strictly below the GC-rich counterpart of equal length | product: yes. Tm: directional only | **none** (min measured 39%) |
| D10 | homopolymer run (≥10 nt) inside the amplicon | the run appears in the product with its length unchanged: a simulator must not model slippage it cannot predict | yes | **none** (max measured 8 nt) |
| D11 | homopolymer run at or adjacent to the 3' seed | either the site is found at its one true position, or the call refuses; it must never pick a shifted register inside the run | the refusal is knowable; the chosen register is not | **none** |
| D12 | 3' GC clamp present vs absent | a primer ending in G/C must never be assigned a lower Tm than the same primer ending in A/T at the same site | directional only | **none** |

## C. Repeats

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D13 | exact direct repeat containing the primer site twice | **either throw as ambiguous, or return the one legal product; never silently return one of two bands** | the dichotomy is knowable; which branch is a policy decision | **none** (measured: every 3'-18mer in the suite is unique) |
| D14 | inverted repeat (hairpin) spanning the amplicon | the product sequence is unaffected by secondary structure the model does not claim to predict; the length is unchanged | yes | **none** |
| D15 | tandem repeat array inside the amplicon | the product carries the same copy number as the template, exactly | yes | **partial** — a 19 nt operator repeat sits in the corpus-1 template incidentally, but no case asserts anything about it |
| D16 | near-repeat differing by 1–2 nt from the true site | the full-length match wins over the near-match, and if the two are within the ambiguity threshold it throws rather than choosing | yes for the winner; directional for the threshold | **partial** — `testDistinguishes` and `testRespectsSixBases` cover a repeated *seed* with a unique full site; nothing covers a competitor that differs by only 1–2 nt over the whole site |

## D. Primer architecture

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D17 | short primer (below the seed+minimum, and just above it) | a primer too short to reach the Tm floor must return no site, not a low-confidence one | yes (refusal) | **none** — the shortest legitimate primer in the suite is 20 nt; the only shorter one (`ca998`, 5 nt) is an invalid-input case |
| D18 | very long primer (>60 nt) | the whole 5' region that does not pair appears verbatim in the product as tail | yes | `testKlenowExtension` (74 nt), `testCRISPRExample` (54 nt) |
| D19 | no 5' tail | `tail` is empty and the product starts exactly at the primer's 5' base | yes | `corpus1 testSimplePCR`, `corpus2 testSimplePCR` |
| D20 | short 5' tail (~5 nt) | `tail + anneal === primer`, and the product opens with `tail` verbatim | yes | `test5PrimeTails` |
| D21 | long 5' tail (>20 nt) | same split invariant; tail length must not change the chosen site | yes | `testLong5PrimeTails`, `testCRISPRExample` |
| D22 | **a 5' tail whose own sequence matches the template elsewhere** | the site is chosen by the 3' end only: adding a tail that matches elsewhere must not move, duplicate or ambiguate the site | yes | **none** |
| D23 | tail that makes the product's two ends complementary | the linear product is returned as linear; the simulator must not circularise on its own | yes | **none** |

## E. Mismatch kind and position

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D24 | single mismatch at the 3'-terminal base | no site (a 3'-terminal mismatch is not extendable), and its Tm is strictly below the matched duplex | yes (refusal) + directional | `pcr-extension` "a mismatch inside the 6 bp 3' seed kills the site"; `tm-nn` "a 3'-terminal mismatch lowers Tm" |
| D25 | mismatch 1–3 nt in from the 3' end | same refusal while inside the seed; and Tm falls monotonically as the mismatch moves 3'-ward | directional | **partial** — the seed test fires, but the position is never varied within the seed |
| D26 | mid-duplex mismatch (bubble) | the site is still found, and the **product carries the primer's base, not the template's** | yes | `corpus2 testBubble`, `corpus1 testMutagenicOligo`, `tm-nn` internal mismatch |
| D27 | mismatch at the 5' end of the annealing region | the mismatched 5' bases are reported as tail, not as a mismatch in `anneal`; the product carries the primer | yes | **none** distinctly |
| D28 | two mismatches (adjacent, and separated) | two mismatches never give a higher Tm than either one alone at the same positions | directional only | **none** |
| D29 | insertion loop (primer has a base the template lacks) | the inserted base appears in the product; the template substring between the sites is unchanged | yes | **none** |
| D30 | deletion loop (primer lacks a base the template has) | the deleted base is absent from the product and present nowhere else | yes | **none** |
| D31 | mismatch position sweep across the whole duplex | predicted Tm is non-increasing as a single mismatch moves from the 5' end toward the 3' end | **directional only** | **none** |

## F. Degenerate and IUPAC bases

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D32 | degenerate bases in the primer's 5' tail | every IUPAC code appears in the product verbatim, uncollapsed and in the same positions | yes | `testDegenerateOligos1`, `testDegenerateOligos2` (all 11 codes) |
| D33 | degenerate bases in the primer's **annealing** region | an IUPAC code matches any base in its set and never scores worse than its worst member; it must not be read as a mismatch | directional | **none** — in both existing cases the degenerate block sits in the tail |
| D34 | degenerate bases in the **template** | a template `N` neither creates nor destroys a site relative to the same template with `N` resolved to its best member | directional | **none** |

## G. Primer–primer interaction and orientation

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D35 | primer dimer (the two primers are complementary to each other) | with no template site this must refuse loudly; it must never return the dimer as a product | yes (refusal) | **none** |
| D36 | self-complementary / hairpin primer | the site on the template is still found or refused on its own merits; the primer's self-structure must not silently change the product | yes | **none** |
| D37 | primer anneals on the wrong strand | throws | yes | `corpus2 testRevcomp` |
| D38 | primers point away from each other (divergent) | throws on a linear template; on a circular one it gives the complementary arc, not an error | yes | `corpus2 testReversed` (linear case only) |
| D39 | both primers at the same site | throws, or gives a product no shorter than the primers; never a negative-length amplicon | yes | **none** |
| D40 | oligo modifications (`/5Phos/`, `/5Me-isodC/`) | the modification is parsed off the sequence and carried onto the product end it came from | yes | **partial** — `it.fails testModification`; C6 has no modification parser |

## H. Multi-template geometry

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D41 | SOE, 2 fragments | the product contains each fragment's unique interior exactly once, joined at the shared overlap, which appears once | yes | `testSOEingTwoFragments` |
| D42 | SOE, 4 fragments | all four interiors appear once, in input order, with three joins | yes | `testSOEingFourFragments` |
| D43 | PCA, full overlap coverage | the product's length equals the designed assembly's; every oligo is a substring of the product or of its complement | yes | `testShortPCA`, `testLongPCA` |
| D44 | **PCA with a gap in overlap coverage** | no product, said loudly: a pool that cannot tile must not return the longest thing it managed to build | yes (refusal) | **none** |
| D45 | Klenow, no template at all | the product is the two oligos' overlap-extension; its length is `len(a) + len(b) - overlap` | yes | `testKlenowExtension` |
| D46 | mixed circular + linear pool | refuses: extension along a circle does not terminate | yes (refusal) | `pcr-multitemplate` "a circular template never enters the pool" |
| D47 | pool ordering | shuffling the template list gives the identical product | yes | **none** |
| D48 | duplicate fragments in the pool | a repeated fragment gives the same single product, not two bands | yes | **none** |

## I. Product length extremes

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D49 | product shorter than the primers (sites overlap) | throws, or returns a product at least as long as the longer primer; never a truncated or negative amplicon | yes | **none** |
| D50 | genome-scale template (~4.6 Mb) | the product is the same as from a 2 kb window cut around the two sites; runtime stays bounded | yes, by the window reduction | **partial** — `it.fails testGenomicDNATemplate`; CFS's MG1655 fixture is not vendored |
| D51 | product = the whole plasmid (back-to-back primers on a circle) | the product's length equals the plasmid's plus the tails, and every template base appears exactly once | yes | **none** |

## J. The failures that must be loud

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D52 | no annealing site | returns `null` / throws with a message naming the primer; **never** returns a product | yes | `pcr-extension` "no site above the Tm floor returns null"; `corpus2 testSixBP` |
| D53 | ambiguous site (>1 above the threshold) | throws; returning the first of two reports half the truth with no sign anything was wrong | yes | `pcr-extension` "more than one site above the ambiguity threshold throws" |
| D54 | no product from a pool | throws, with a message distinguishing *no site* from *sites on different fragments that never meet* | yes | `pcr-multitemplate` "two fragments that do not overlap" |
| D55 | more than one distinct product | throws; a real reaction here is two bands on a gel and the simulator must say so | yes | `pcr-multitemplate` "two templates with the same ends and different middles" |
| D56 | non-terminating extension | the cycle count is a finite declared constant and the call returns or throws, never hangs | yes | `pcr-multitemplate` "MAX_CYCLES is finite"; circular templates excluded from the pool |
| D57 | invalid input (non-DNA characters) | throws at validation, naming the offending character | yes | `corpus2 testIllegalArgument` |

## K. The Tm model's own direction

| # | dimension | invariant | golden knowable? | covered by |
|---|---|---|---|---|
| D58 | **more mismatches must never raise the predicted Tm** | for any duplex, adding a mismatch gives a Tm strictly less than or equal to the original | **directional only** | `tm-nn` (d), 3'-terminal and internal |
| D59 | nothing pairable never anneals | an all-`N` or all-mismatch duplex gives `-Infinity`, not a number near the floor | yes | `tm-nn` "nothing pairable never anneals" |
| D60 | extending a perfect duplex never lowers its Tm | appending a matched base pair gives a Tm greater than or equal to the shorter duplex | directional only | **none** |
| D61 | salt and concentration direction | raising [Na+] raises the predicted Tm; raising primer concentration raises it | directional only | **none** |
| D62 | anchoring to a published value | the model reproduces a Tm printed in SantaLucia 1998 or SantaLucia & Hicks 2004 within 2 °C | yes, from the paper | **partial** — agreement with Biopython is tested on 7 duplexes; the printed-value anchor is still `it.todo` |

---

## What a simulator can and cannot be right about

Two different kinds of claim are mixed together above, and conflating them is how a test suite
comes to look thorough while checking nothing that could be wrong.

**The sequence arithmetic can be exactly right, and a golden output is legitimate there.** Given
that a primer anneals at a stated position, what the product *is* follows deterministically: the
5' tail verbatim, then the template between the two 3' ends, then the reverse complement of the
other primer. There is one answer, it can be written down by hand from the inputs, and a test may
assert it. Everything in groups A, C (products), D (tails), E (what base the product carries), F
(codes preserved), H (which fragments appear), I and J is of this kind. **A failure here is a
bug, never a disagreement about chemistry.**

**Whether a primer anneals at all is a prediction, and in a band around the Tm floor it is a
prediction in a gray zone.** A real primer near 45 °C sometimes works and sometimes does not; it
depends on the polymerase, the buffer, the cycling program and the operator. No golden value
exists, because the bench itself does not return one. **So the invariant there is directional,
not absolute:** more mismatches must never raise the predicted Tm; a longer perfect duplex must
never lower it; a 3'-terminal mismatch must score below an internal one at the same position
count; higher salt must not lower it. A generator can check every one of those without anyone
knowing the true number, and they will catch a sign error, a reversed table lookup or an
off-by-one in the nearest-neighbour walk, which is most of what actually goes wrong.

**Where a directional invariant is not enough, the stage-2 tie-breaker decides, and it holds
here too: take the lower Tm when unsure.** A simulator that refuses a primer which would have
worked costs a design iteration. One that promises a primer which fails costs a week of bench
time and a wrong conclusion about the construct. The asymmetry is real, so the conservative
branch is the correct one, and a test may assert *that the model chose it* even where it cannot
assert the number. `docs/PCR-ANNEAL-SPEC.md` § thresholds is where that rule was first written
down; nothing in this inventory overrides it.

**One consequence worth stating plainly:** agreement with CFS is not evidence of correctness. CFS
fails 11 of its own 26 published Tm ranges and at least two of its own PCR cases. Where this
suite tests agreement with CFS, it is testing that the port did not change behaviour, which is a
useful but much weaker claim, and it inherits every blind spot in the list above. The 31
uncovered dimensions are uncovered precisely because CFS had no case for them.

## The gap list, ranked

The 31 uncovered dimensions, in the order worth building:

1. **D13, D16** — repeats at the primer site. This is the one where a wrong answer is silent and
   plausible: a single band returned for a template that has two sites.
2. **D8, D9, D10, D11** — composition extremes. Cheap to generate, and the whole Tm model is
   untested outside 39–57% GC.
3. **D29, D30, D31, D28** — insertion/deletion loops and the mismatch-position sweep. These are
   what mutagenic and QuickChange primers actually are.
4. **D22** — a 5' tail that matches the template elsewhere. The site must come from the 3' end
   alone, and nothing checks that today.
5. **D4, D6, D7** — rotation and strand invariance on circles. Pure invariants, no golden needed,
   and they would have caught any origin-handling error.
6. **D44, D47, D48** — pool behaviour under incomplete coverage, reordering and duplicates.
7. **D33, D34** — IUPAC codes inside the annealing region and in the template.
8. **D17, D35, D36, D39, D49, D51** — degenerate geometry and length extremes.
9. **D12, D60, D61, D62** — the remaining directional Tm invariants and the published-value anchor.
10. **D5, D14, D15, D23, D27, D40, D50** — the long tail.

**Historic experiments as a corpus.** Chris's authorizing message offers the lab's own历史
historic constructions, from the repos and from grad school and postdoc, as test material. They are worth
digging up for a different reason than the generator: a real construction file that **worked at
the bench** is the only source of a golden product that does not come from an implementation.
A generated case can only check invariants; a historic case that produced a verified clone can
check an answer. That is a separate step and is not in scope here.
