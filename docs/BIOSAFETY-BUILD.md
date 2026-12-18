# Building it, and getting it reviewed

Companion to `docs/BIOSAFETY-SPEC.md` (what it is) and `docs/BIOSAFETY-ONTOLOGY.md` (the
vocabulary). This document is about the thing that will actually decide whether the module is
any good: the rows, who checks them, and how that is kept to an amount of JCA's time that exists.

Written 2026-12-18. Nothing in the module is built, and no row of vocabulary has been written.

---

## 1. The constraint, before the plan

The module's quality is the quality of its rows. A row needs a person behind it. The person is
JCA, with a BSO available for some of it and nobody else. So the build rate is bounded by his
review minutes, and there are only two ways to go faster: ask for more minutes, or need fewer
of them per row.

This plan is entirely the second one. Everything below is a way of spending fewer human minutes
per row while spending them on the rows that matter.

**1.1 The number to keep in view.** The vocabulary is dozens to low hundreds of rows, not
thousands. The freezer inventory is about 65 strain rows across two files. There are 33 protocol
modules, which is roughly 25 practice terms. The first rule subset is a handful of Appendix C
sections. This is a finite, mostly one-time job, and the plan should not be designed as though it
were an infinite stream.

---

## 2. Three ways to need fewer minutes

**2.1 He never reviews a determination.** Below the line is code. Code is reviewed once as code,
with a test that goes red. A determination is a join: if the rule row and the fact are right, the
join is right, and when it is not, that is a bug with a failing test, not a judgment call. So
determinations never enter the review queue at all. This bounds review to the vocabulary, which
is finite, while assessments are unbounded. It is the whole reason the line exists.

**2.2 Review is rationed by what a row can do, not by how many rows there are.** Three tiers, and
a row's tier is computed from which rules can use it. Code, not judgment:

| tier | what it can do | review |
|---|---|---|
| **raising** | add containment, add oversight, add a concern | runs unreviewed, marked so. Reviewed only when it fires on real work |
| **exempting** | make an obligation go away: a membership edge into an exemption scope, a select agent exclusion | **cannot produce a determination until signed.** No sampling, ever |
| **universal** | a scope-to-scope `every` edge, which decides a whole class at once (ONTOLOGY § 7.4) | signed, and first, because it is the highest leverage per minute in the system |

A wrong raising row makes somebody do more work than they had to. A wrong exempting row makes
somebody skip a control. Those are not the same error and they should not cost the same review.

**2.3 He reviews consequences, not rows.** *"Is `scope:ecoli-k12-derived every scope:risk-group-1`
correct?"* is an abstract question that makes him rebuild the context first. *"Here are the 11 of
your 62 experiments whose answer changes if this row is wrong"* is a question he answers in
seconds, from the thing he already knows.

So every review item carries its blast radius, computed over the real corpus. And a row whose
blast radius is zero is **never shown at all**: it costs nothing until something uses it, and
when something does, it arrives in the queue with the use attached.

**Zero and cannot-tell are different answers**, and only the first holds a row back. A row whose
reach cannot be computed is shown, because holding it back would be the module deciding not to
ask about the thing it least understands. `satisfies` is three-valued for the same reason (spec
§ 7.3.1), and `src/biosafety/review/blast.js` returns `null` rather than `0` where it cannot
tell.

---

## 3. The QC method: the gel pattern, which already ran here

Two weeks ago, in this repository, `test/gels/`: 277 gel photographs in a MANIFEST, the toolkit
run over 24 of them, and **4 read by a human**. Those 4 found two systematic failures (the slab
was not being found, the ladder lane was auto-picked and was wrong every time) and the written
conclusion was that none of the other 21 numbers meant anything yet.

Four, not 277, and it was enough, because **failures are correlated**. A reducer that misreads
one host misreads a class of hosts the same way. That is the single most useful property of this
kind of QC and the plan is built on it.

**3.1 The same three files, for rows instead of gels.**

- `MANIFEST.tsv`: every candidate row, machine generated, with its source, its tier and its
  blast radius.
- `REVIEW.tsv`: the rows a human actually read, with the verdict in their own words.
- `RESULTS.md`: what the review found, written to be read, and carrying the sentence that says
  the numbers do not mean anything yet, for as long as that is true.

**3.2 A review that finds a wrong row does not fix the row.** It asks what class of rows is
wrong the same way, and fixes the generator, the brief or the source. One answer, N rows
corrected. A reviewer who is quietly repairing rows one at a time is being used as a data entry
clerk and will stop within a month, correctly.

**3.3 The sampling rule, which is the part worth arguing with.** Not a percentage:

- **Every exempting row. All of them.** The rows that remove obligations are not sampled.
- **Every universal row.** There will be few, and each is worth more than a hundred others.
- **Raising rows: a sample sized to find a correlated failure, not to estimate a rate.** Ten per
  batch per source. Stop sampling a source after two clean batches, and resume if anything
  downstream of it is ever found wrong.

The honest caveat, which goes in the output and not only here: a sample bounds the error rate we
have *detected*, not the real one, and it stays that way until the ground truth corpus of spec
§ 17.2 exists.

---

## 4. The review session, which is what he asked about

**4.1 One screen, ten items, hard stop.** Not a queue with a backlog number on it. A backlog
count is itself the overwhelm: it converts a finite job into a visible debt. The session ends
when the screen ends.

**4.2 Every item has a safe default, and silence is a valid answer.** Saying nothing leaves the
row unreviewed, which means it may raise an obligation and may never remove one. He is confirming,
not authoring. **Silence never promotes a row.**

**4.3 Every item is one question with its consequence visible.** The row, its source, the real
experiments it changes, and three answers: right, wrong, not my call.

**4.4 "Not my call" is a first class answer** and routes to the BSO rather than back to him.
Without it he will guess, and a guess with his name on it is worse than no row, because the next
reader cannot tell the two apart.

**4.5 Batches are cut by subject, not by table.** Ten E. coli strain edges in one sitting, not
three strains, two toxins and five practices. The cost is the context switch, not the row.

**4.6 A batch is generated only when it is worth the trip.** If the week produced three exempting
rows, the batch is three. Padding a batch to ten teaches him that the queue is make-work.

**4.7 Every batch opens with what the last one did.** *"Your ten answers last fortnight corrected
240 rows and retired one brief."* Without that, the work has no visible end and feels infinite
even while it is finishing.

**4.8 The queue is front loaded and then nearly empty**, and he should be told so at the start.
Phases 2 and 3 carry most of the total review he will ever do. After that it grows only when a
new strain, a new protocol or a new regulation arrives: a few rows a month, most of them raising.

---

## 5. What gets built, in what order

The spec's § 17 build order stands. The change is that **the QC rig is built inside phase 2
rather than after phase 7**, because a review process bolted on at the end is one that never
starts.

| step | what | why it is here |
|---|---|---|
| 2a | `biosafety.review`, the fourteenth record: what was reviewed, which version of the row, by whom, when, the verdict, their words | without it, "reviewed" is a boolean nobody can audit, and QC is the one part of the module with no provenance |
| 2b | the triage function: a row in, a tier out | pure code, tested, and it is what makes § 2.2 real rather than a policy nobody applies |
| 2c | the blast radius function: a row in, the affected real experiments out | needs the corpus wired up, and it is what makes § 2.3 possible |
| 2d | the first rows: the freezer strains and the 33 protocol modules, which is the whole host and practice bridge | the smallest set that produces a real first batch |
| 2e | the first review batch | one row: `Mach1` (§ 5.1) |

**Built 2026-12-18**, which is 2a to 2c:

- `sharables/biosafety.review.schema.json`, the fourteenth record. A review is of a VERSION of a
  row (`row_hash`), it records what the reviewer was told it would change (`blast`), a wrong
  verdict must name the class of rows wrong the same way (`affects_class`), and `not-my-call`
  must route somewhere.
- `src/biosafety/review/triage.js`. The tier is the XOR of what a row asserts and how the rule
  reads the scope, not the rule's effect kind: a `false` edge into a scope a containment rule
  tests removes that containment exactly as an exemption would, and `not` or `absent` in the
  condition flips it again. Unknown reach fails closed to `exempting`.
- `src/biosafety/review/corpus.js` and `blast.js`. Zero and cannot-tell are kept apart, and only
  zero holds a row back.
- `test/biosafety-review.test.js`, 25 assertions, five of them seen red under a deliberate break,
  including the one that matters: tiering from the effect kind alone.
- `test/biosafety/CORPUS.md`, the measured corpus, which changed § 5.1.

Then phase 3 onward as written, with every phase's new rows flowing through the same rig.

**5.1 The first batch is one row, and the corpus scan is what changed it.** This section used to
say ten K-12 membership edges taken from the freezer inventory. Then step 2c ran
(`test/biosafety/CORPUS.md`): across 62 experiment folders, 179 construction files and 178
Transform steps, **the corpus names exactly one host token, `Mach1`**.

So the freezer has about 65 strains and the recorded work uses one of them. The first batch is
that one row and the single edge under it:

    Mach1  ->  org:ecoli-mach1  ->  is it in scope:ecoli-k12-derived?

One signature, and it carries every Appendix C question in the lab's recorded work. Ten rows
sampled from the freezer would have been ten rows about strains that no construction file
mentions, every one of them held back by § 2.3 for a blast radius of zero. The plan would have
spent his first sitting on rows that change nothing.

Open decision 2 is still the decision being made, and it is now being made about one citation
rather than ten.

---

## 6. What this plan does not solve

- **It does not make the rule tables correct.** Spec § 19 already says nothing can enforce that a
  coded rule is a correct reading of its source. Review is what there is, and review is sampled
  for raising rows.
- **It does not create ground truth.** Until experiments with hand written determinations exist
  (§ 17.2), every error number here is a detected error rate and the module says so.
- **It does not cover the three FSAP items that need a human to open a page** (§ 14.2). Those are
  not review items, they are transcription, and they need a person with the page open.
- **The corpus is thinner than this plan assumed, and the measured numbers are in
  `test/biosafety/CORPUS.md`.** 19 of 62 experiment folders hold a construction file at all, and
  only 13 hold one that this repository's own parser reads whole: 113 of 179 files are refused,
  on a legacy syntax (`PCR a/b on template (out)`) that predates the parser. That is a
  pre-existing disagreement between C6 and its own history, not something biosafety introduced,
  and it bounds any corpus driven QC until somebody decides whether to widen the parser.

  **§ 2.3 survives, but concentrated rather than spread.** With one host token across the whole
  corpus, a blast radius is not a way of ranking many rows against each other. It is a way of
  finding the very small number of rows that carry everything, and holding back the rest until
  something uses them. That is the same lever doing more work than expected, and it is why § 5.1
  changed.

  **What it does not do is tell us about inserts and practices.** Construction files record a
  host and say nothing about protocols, so `biosafety.practice-of` rows return a blast radius of
  cannot-tell, which means they are shown rather than held. Until the protocol corpus is wired
  in, the 25 or so practice rows will arrive in the queue with no consequence attached, and they
  will be the least useful minutes in the plan.

---

## 7. Open, for JCA

1. **Is the BSO a reviewer in this system, or only a destination for "not my call"?** The second
   is cheaper to build and leaves every signed exempting row with his name on it.
2. **Ten items, how often?** The plan works at any cadence; it does not work if a batch sits for
   a month, because the build stalls behind the exempting rows.
3. **Does an unreviewed raising row get to appear in a BUA draft?** It is marked either way. The
   question is whether marked is enough to put in front of a committee.
