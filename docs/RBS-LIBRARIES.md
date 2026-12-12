# Ribosome binding site libraries

**How much of each protein?** Nothing in a pathway design answers it, and nothing reliably
predicts it: a promoter's strength, the plasmid's copy number, an enzyme's specific activity and
whether an intermediate is toxic are all in play, and most of them are unmeasured. So the level
is found rather than calculated — you build a library of expression levels and screen it.

C6 carries two ways to design one.

→ the phase this belongs to: [planning/DESIGN.md](planning/DESIGN.md)

## The problem with a fully randomized Shine–Dalgarno

Eight randomized bases is 4⁸ = 65,536 sequences. Three genes built that way is
(4⁸)³ = 2.8 × 10¹⁴ combinations — not a thorough experiment, an unscreenable one.

Worse, it is redundant in the direction you care least about. For the mCherry construct Jeschek
*et al.* measured, **over 99.5% of those 65,536 members fall below 10% of the accessible range of
translation initiation rates**. Pick three hundred colonies and you have sampled the weak corner
three hundred times. The intermediate and strong levels — the ones a pathway is usually balanced
at — stay scarce.

A *rationally reduced* library is both smaller and better: 24 members, chosen so their predicted
rates spread evenly across the whole range.

## The two methods

| | `oligo.rbslib` | `redlibs.reducelibrary` |
|---|---|---|
| chooses | one fixed degenerate pattern, `NVWGGRD` | the best pattern for *this* ORF |
| needs | nothing but the ORF and its native 5′ UTR | sequence/value pairs for the window |
| size | 144 members | whatever the screen can handle |
| spread | wherever the pattern happens to land | even across a range you name |

They compose rather than compete: `reduceLibrary` picks a pattern, `rbslib` grafts it into the
UTR and returns the oligo.

```js
const best = reduceLibrary(predictions, { size: 24, mask: '..GG.GG.' }).ranked[0];
const oligo = rbslib(orf, utr, 'F', best.sequence);
```

### `oligo.rbslib` — the generic pattern

A degenerate patch grafted into the native UTR: three bases at −17..−15, then `NVWGGRD`, then the
last seven bases of the UTR unchanged. Holding the bases nearest the start codon constant is
deliberate — the 5′ coding region is the largest source of context-dependence in effective RBS
strength, so what varies is the Shine–Dalgarno and its spacer.

It needs no prediction data and no screening of its own design. That is its whole advantage, and
also its limit: the same pattern is used for every gene, so where its 144 members land in *this*
gene's range is not known.

### `redlibs.*` — a library chosen against values

Derived from **RedLibs**:

> Jeschek M, Gerngross D, Panke S. *Rationally reduced libraries for combinatorial pathway
> optimization minimizing experimental effort.* **Nature Communications 7:11163 (2016).**
> DOI: 10.1038/ncomms11163 · <https://github.com/dgerngross/RedLibs>

`src/verbs/library/redlibs.js` is a reimplementation of the algorithm in JavaScript, not a port — the
original is C++ with MPI and a precomputed sequence database. The authors are not involved in it.

The algorithm, in one paragraph: take sequence/value pairs for a window, enumerate every
degenerate sequence with exactly the member count you want, and rank them by the
Kolmogorov–Smirnov distance between their members' value distribution and a target distribution.
The winner is the degenerate sequence whose members spread most evenly across the range — and
because it is a *single* degenerate sequence, it is one oligo and one pot, not 24 clonings.

**It is exhaustive, not evolved.** The alternative in the literature evolves the sequence with a
genetic algorithm over 50–100 cycles; it is cheaper, it does not find the optimum, and its
exponential binning leaves a skew toward weak members. An exhaustive search also returns the same
answer every time it is run.

**The search is big but countable.** `countCandidates(8, 24)` is 70,189,056 — the 70.2 million the
paper reports — which is a C++ program's job and not this one's. `reduceLibrary` refuses a search
past `maxCandidates` *before running any of it*, and the way through is a mask fixing the
positions you already know. Every library in the paper is shaped that way: `VRGGAGGN`,
`RRGGRGGT`, `AGGGRRGS` all hold the `GG` of the Shine–Dalgarno fixed.

**The target need not be uniform, and need not be the whole range.** `gaussianCdf` concentrates a
library around a value, for fine-tuning near a known optimum. `uniformCdf` over a sub-range is how
the paper's second violacein library was designed: the first round's best clones all had more
VioD than VioC, so the second round targeted the *low* part of VioC's range and the *high* part of
VioD's. Eight members each, 64 combinations, near-exhaustively screened — and violacein purity
went from 81% to 91%.

## What this does not do

**C6 does not predict translation initiation rates, and nothing here should look as though it
does.** `reduceLibrary`'s input comes from somewhere else — the RBS Calculator, in the paper's
case — or from values you measured. The paper is explicit that any sequence/value pairs will do.
A function in C6 that appeared to compute a TIR would be exactly the improvisation
[the design audit](planning/DESIGN.md) exists to catch.

**It does not tell you how many colonies to pick, without being asked which question you mean.**
`picksForCoverage(576)` is 1,726 — the paper's own number for a 24×24 library — and it answers
*"will a given combination be among them, 95% of the time?"*. The paper's surrounding prose says
"covering all possible combinations", which is a different and much larger number:
`picksForCompleteLibrary(576)` is 5,372. Both are returned rather than one being quietly chosen.

**It does not know that two strong RBSs may not co-exist.** The paper found no clones in the
high-high corner of its two-reporter screen, and deep sequencing confirmed the sequences were
*present* in the library — the cell simply could not make both proteins at once. A library is a
prediction about DNA, not about physiology.
