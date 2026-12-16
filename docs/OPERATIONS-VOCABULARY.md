# The operation vocabulary, and why there is one of it

**The governing document for `src/C6-Operations.js`.** Written at stage 4 of the PCR port (plan
`20261210T101833-4c0b`, from Chris's message `1a2612aa84e0258e`), because adding three verbs was
about to mean thirteen edits in five files.

Not to be confused with `docs/OPERATIONS.md`, which is about the **labsheet** tier — Zymo, Gel,
Miniprep, the things a person does at a bench. This one is about the **construction file** tier:
the words that may stand at the start of a line in a CF, and what each one's fields mean.

## The clause

> **An operation is described in exactly one place, `src/C6-Operations.js`, and every part of C6
> that needs a fact about operations reads it from there.** Adding an operation is adding one row.
> A module that needs a fact the table does not carry adds a column; it does not add a copy.

## What it was before

Five copies, four of them carrying a comment asking the next reader to keep them in step:

| where | what it held |
|---|---|
| `normalizeOperation`, a local inside `parseCF` (C6-Sim.js) | as-typed → canonical name |
| `KNOWN_OPERATIONS` + `INPUT_FIELDS` (labplanner/validate/constructionFile.js) | the vocabulary; which fields name DNA |
| `DNA_INPUTS` + `OLIGO_INPUTS` + `NON_DNA` (labplanner/planning/job.js) | dependency edges; oligos; conditions |
| the `Sim` block of `src/c6-server/registry.js` | which operations a caller can run |
| a regular expression in `bin/c6-sim` | which lines make a product and which fields name one |

**One of the five had an enforcer, and it worked by scraping source text.**
`unknownOperationsAgreeWithTheParser` read the characters of `parseCF` with a regular expression,
because the parser's table was a local inside a function and not exported. A test that compares two
copies of a fact by reading one of them as text is the second copy admitting it should not exist —
and it covered one pair out of ten.

**The other four had drifted, in both directions, silently:**

- `bin/c6-sim` matched `Assemble`, which the parser has never accepted, and did **not** match
  `Phosphorylate` or `Dephosphorylate`, which the parser has accepted since 2026-11-10. So every
  KLD's product was reported as a name nothing in the file produces — a false finding in the tool
  whose whole job is to report real ones.
- The server registry had no `transform` verb though the parser and the validator both know one.

Neither was reachable by a test. Both were found by reading the five copies side by side, which is
what this stage had to do anyway before it could add a sixth row to each.

## What the table carries

One row per operation, keyed by what a person types. The columns, and who reads each:

| column | read by |
|---|---|
| `name` | the parser — the canonical form `step.operation` holds |
| `inCF` | the validator — whether a construction file may name it at all |
| `inputFields` | the validator (DNA that must already exist), `bin/c6-sim` (how many fields to read) |
| `dnaInputs` | the planner — these and only these become dependency edges |
| `oligoInputs` | the planner — inputs that are ordered, never produced |
| `nonDna` | the planner — strains, antibiotics, enzyme names: conditions, not materials |
| `enzymeField` | `bin/c6-sim` — `'list'` (Digest, field 2, comma-separated) or `'penultimate'` (GoldenGate) |
| `verb` | the server registry — the snake_case name a sheet or API caller uses |

Two rows say something the old copies could not:

- **`retransform` has `inCF: false`.** Nothing about a DNA's structure changes when it moves into
  another organism, so a construction file naming a retransformation is making a claim outside its
  subject, and the validator is right to call it unknown. The planner still needs its shape. Before,
  that was a comment in `job.js` pointing at an absence in `constructionFile.js`; now it is a field.
- **`pca`'s registry verb is `sim_pca`.** `pca` was already taken by the oligo **designer**
  (`C6-Oligos.js`), which takes a sequence and returns the oligos to order. The simulator takes
  those oligos and returns what they assemble into. Two questions, two verbs; one name would have
  silently replaced the designer.

## What enforces it

`test/labplanner/validate.test.js`, `agrees with the parser about which operations exist`:

1. the validator's vocabulary **is** the table's (identity, not an equal-looking copy);
2. every operation in the table parses to the name the table gives it;
3. a verb that exists only in the table (`soe`) is accepted by the parser with no edit to
   `C6-Sim.js` — which is the claim "one table" actually makes;
4. `parseCF` has not grown a literal `normalizeOperation = {` again.

Point 4 is the one that would catch the regression this document exists to prevent, and it is
the only check here that reads source text — that is appropriate for "has a copy reappeared",
and was not appropriate for "do the two copies agree".
