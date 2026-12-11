# Annealing tie below 50 C: two ways to amend docs/PCR-ANNEAL-SPEC.md

**Not adopted. Chris's decision, for the Dec 16 session.** Nothing here is applied to `src/` or the spec.

**The case.** Two annealing sites tie at the best Tm, below `TM_AMBIGUOUS` (50 C). Today the
first-found copy wins silently. On a plasmid "first" is wherever the circle was cut in the
sequence string, so the band depends on the file, not the reaction. Found by
`test/pcr-permuted.test.js` (15 seeds in `KNOWN_TIE_DEFECT`, commit 952df50).

Both diffs are against 7972710 and touch the spec's contract and threshold paragraphs plus the code.
Each was applied in a scratch worktree and the full suite run. Baseline at 7972710: 6 failures,
none PCR (docs counts, README index, skill claims, gate6-tlib3).

## A: throw on a tie (`anneal-tie-A-throw.diff`)

Breaks 6 tests, which would be rewritten to expect the throw:
- `test/pcr-extension.test.js` testPositiveAnneals, testExceptionCases (the earliest-site case also carries a tied copy)
- `test/C6-Sim.test.js` "PCR correctly predicts PCR product", "simCF runs construction steps…"
  (C6's own canonical PCR template carries the 18 nt site twice)
- `test/c6-server/registry.test.js` "accepts Polynucleotides…", "passes forward, reverse and template through…"

Fixes 10 of the 15 permuted tie cases (they now throw; their `it.fails` flips). The other 5
(seeds 21536169, 21647035, 21678711, 21773739, 22153851) still give the other band: the two copies
do not score an exactly equal Tm there, so a tie needs a tolerance, not `===`. Not yet investigated.

## B: keep first-found, record the tie (`anneal-tie-B-record.diff`)

Breaks no test. `findAnnealSite` returns `ties: [other indices]`, and `PCR` puts
`annealTies: {forward, reverse}` on the product. Fixes none of the 15: the band is still
origin-dependent, only now visible. Checked: testPositiveAnneals' template returns `index 29, ties [54]`.

## Cortex's pick

A. A simulator that names a band chosen by the file's origin is wrong in the way the ambiguity
throw exists to prevent, and the 6 broken tests all assert that same coincidence. A needs a Tm
tolerance for the remaining 5, which is a number to derive the way 40 and 50 were.

Either way, the comment at `src/C6-Anneal.js` above `TM_AMBIGUOUS` ("the hotter copy wins") changes with the spec.
