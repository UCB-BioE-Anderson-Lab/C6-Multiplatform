# PCR over more than one template: SOE, PCA and Klenow

**The governing document for the multi-template half of `PCR` in `src/C6-Sim.js`.** Written at
stage 4 of the PCR port (plan `20261210T101833-4c0b`, from Chris's message `1a2612aa84e0258e`),
because the behaviour is new and nothing else decided it. `docs/PCR-ANNEAL-SPEC.md` governs where
an oligo anneals; this one governs what a reaction containing several templates produces.

## The claim being made

**SOE, PCA and Klenow are not three algorithms. They are PCR with a different template list.**

That is not a simplification invented here: it is what `ConstructionFileSimulator` does. There is
no `SOESimulator` and no `PCASimulator` in CFS; its shorthand parser turns all three into one PCR
object with a different `List<Polynucleotide>` (`CFShorthandParser.java:194-227`), and its real
`pca` construction-file operation is `case pca: break;` — a no-op.

| operation | templates |
|---|---|
| PCR | one |
| SOE | N double-stranded fragments with overlapping ends |
| PCA | an oligo pool (C6 already designs these: `C6-Oligos.js:156-214`) |
| Klenow | none at all; the two oligos prime each other |

So one simulator, and the verbs are the template list.

## The thermocycling loop, which is NOT ported from CFS

CFS's own loop is the part of CFS the audit said not to copy (reported to Chris on 2026-12-03):
it **drops the strand pool each round**, it has **no convergence check**, and two of its PCR tests
carry `needs fixing` comments in the file. Each of those three is a decision here, taken the other
way.

### The state is a pool of single strands

A round is one thermal cycle:

1. **Denature.** Everything is single-stranded. The pool is a set of strands, 5'→3'.
2. **Anneal and extend.** For every ordered pair (primer `P`, strand `S`) in the pool, ask
   `findAnnealSite` whether `P`'s 3' end anneals to `S`. It does not: `P` base-pairs with `S`, and
   `findAnnealSite` takes the strand the oligo **matches**, so the question is asked on
   `M = revcomp(S)`. If `P`'s 3'-terminal base sits at index `i` on `M`, the extension product is

       P + M.slice(i + 1)

   — the whole primer including any 5' tail that does not pair, then everything downstream on the
   matching strand. This is the same rule the one-template path has always used; the loop just
   applies it to every pair.
3. **Keep everything.** The new strands are added to the pool; nothing is removed.

**Why keep the pool.** Dropping it is CFS's bug, and it is not a performance choice: an SOE needs
round 1's chimeric strand *and* the original fragments present together in round 2, because the
full-length product is made by a primer extending along a strand that was itself made in round 1.
A loop that keeps only the newest generation can reach the answer for a two-fragment SOE and not
for a four-fragment one, which is exactly the shape of CFS's failing cases.

### Convergence is checked, not assumed

The loop stops when **a round adds no strand the pool did not already have**. That is a real fixed
point: strands are compared by sequence, so a round that only re-derives what is already there
terminates. A fixed cycle count would be a guess that is too small for a long PCA and wasted work
for a Klenow.

Two guards, because a fixed point is not guaranteed by the chemistry:

- `MAX_CYCLES` = 30 rounds. Not reaching a fixed point **throws**; it does not return whatever was
  in the pool at round 30. A reaction still producing new species after 30 cycles is a reaction
  nobody should be told the product of.
- `MAX_POOL` = 4000 strands, for the same reason.

### More than one distinct product is an error

A strand is **the product** when it begins with the whole forward oligo and ends with the reverse
complement of the whole reverse oligo — both primers incorporated, which is what an exponentially
amplified species is.

- none: throw, naming how many strands the pool reached and that no strand carries both primers.
- exactly one: that is the answer, returned as `dsDNA`.
- **more than one distinct sequence: throw**, with the lengths of each.

The last is the point. Two different full-length species is a reaction that gives two bands on a
gel, and returning the first one found reports half the truth with no sign anything was wrong.
It is the same decision `findAnnealSite` makes about two hot sites and `goldengate` makes about
two restriction sites.

## What goes down the one-template path

**A circular template keeps the existing rotation path**, and the loop is never entered for one.
Extension along a circle does not terminate — it is rolling-circle replication — so a circle has
to be cut into a linear window by the primers' positions before any extension rule applies, which
is what the rotation does. The loop's strands are linear by construction.

So: a single template, circular or linear, is the path that existed before stage 4 and is
unchanged. Two or more templates, or none, enter the loop. One linear template also enters the
loop, and must agree with the one-template path; a test asserts that on C6's canonical PCR case.

## Case

The pool is upper-cased on entry. Strand identity is a set membership test, and `acgt` and `ACGT`
are the same strand; a pool that does not know that never converges.

## What this does not cover

QuickChange is stage 5 and is a design conversation, not a port: it is not in CFS either (zero
hits in its `src/` and `test/`). Its template is circular and its primers are back-to-back on
opposite strands, so neither path here is it.
