# The biosafety module: specification

**Status: PROPOSED, nothing built.** Written 2026-12-16 at JCA's instruction (*"we need a big
picture plan for this ... an abstract version of a detailed spec ... spec-anchored design"*).
`docs/BIOSAFETY.md` is the design note that argues for this shape; this file is the thing the
code is built against, and where the two disagree this one wins.

**How to read it.** Every section is a numbered clause. A clause states one decision and names
what enforces it. **`Enforced by: NOTHING` is written out wherever that is the honest answer**,
because a clause that merely sounds enforced is worse than one visibly unenforced. § 14 collects
them.

**What is abstract here on purpose.** Signatures, table columns and the module boundary are
settled. The content of the rule tables, the exact term vocabularies and the wording of agent
briefs are not: they are the work, and they are reviewable only once the shapes they go in exist.

---

## 1. The line

**1.1** The module has exactly two halves and one boundary between them.

    REDUCTION        freeform material to enumerated rows.      model-assisted, not deterministic
    ---------------- the line
    DETERMINATION    rows to conclusions.                        code, total, deterministic, cited

**1.2 Nothing above the line concludes anything.** Reduction emits facts about what the work
involves. It never emits a containment level, an oversight category, a risk group, or a verdict
on whether work is permitted.

Enforced by: `biosafety.fact` having no field that can hold a conclusion (§ 5.3), and a test that
feeds a reducer output containing one and expects rejection.

**1.3 Nothing below the line infers anything.** `determine` takes facts and a ruleset and does a
join. It performs no lookup not present in its inputs, makes no network call, and consults no
model.

Enforced by: `determine` being a pure function of its arguments (§ 7.1), and a test that runs it
twice over the same inputs in separate processes and compares byte for byte.

**1.4 A model may object to a row and may not write one.** The review agent (§ 6.6) emits
objections, which are their own rows. There is no interface by which a model edits a fact, a rule
or a determination.

Enforced by: `biosafety.objection` being a distinct schema that no consumer treats as an input to
`determine`, and the CLI having no verb that sets a determination. This is
`skills/gel-image-analysis`'s rule that the size is the algorithm's, in a second domain.

**1.5 Lookup is not judgement.** Whether a named organism is Risk Group 2, whether a cell line is
human, whether a toxin is a Select Agent: each is a published table row. A model may not supply
one from recollection. A term absent from the tables resolves to not found.

Enforced by: `resolve` (§ 6.3) reading only from `data/biosafety/` and returning
`{found: false}`, never a guess; and a test that asks for a term known to be absent.

## 2. What this module is and is not

**2.1 It covers genetic engineering**, JCA 2026-12-16: human, yeast, bacteria, plant, synthetic
biology. It is not a general biohazard system.

**2.2 It does not decide.** It produces an analysis with its reasoning exposed. The determination
of what work may proceed belongs to an IBC, a BSO and a PI. Every rendering says so.

**2.3 It is not an agent runtime.** C6 holds the schemas, the tables, the deterministic code, the
validators and the agent briefs as data. The model that performs a reduction is supplied by
whatever installation mounts this world, the way `skills/gel-image-analysis` leaves checkpoint
handling to the mounting installation.

Enforced by: no dependency on any model API in `src/`, and `biosafety.reduce` taking an injected
`complete` function (§ 6.2).

**2.4 It does not hold anybody's experiments, BUAs or determinations.** Those are instances and
live in the repository that owns them, as `experiment.schema` already states for experiments.

## 3. The components

Five layers. **A layer may call downward and never upward**, and the sequence layer is at the
bottom because audience 4 (an unknown sequence, no experiment) gets only that layer.

| layer | name | kind | what it produces |
|---|---|---|---|
| L0 | sequence characterization | annotation plus model | facts about a bare DNA |
| L1 | reduction | model | facts about an experiment: agents, hosts, materials, practices |
| L2 | vocabulary | data plus code | terms, identifiers, falls-within edges |
| L3 | determination | code | determinations against a ruleset |
| L4 | presentation | code plus model prose | report, difference, scope answer |

**3.1 L0 knows nothing about experiments.** Its input is a sequence and optional annotation. Its
output is facts of kind `nucleic-acid` and `function-class`.

Enforced by: `src/biosafety/sequence/` importing nothing from `src/biosafety/experiment/`, and a
test asserting the import graph.

**3.2 L1 consumes an Experiment and the files it points at** and calls L0 for every sequence it
finds. It does not re-implement sequence reasoning.

**3.3 L2 is consulted by L0, L1 and L3 and consults nothing.** It is tables plus the functions
that read them.

**3.4 L3 consumes facts and a ruleset only.** It cannot reach the experiment, the files, or the
network.

**3.5 L4 consumes determinations.** Its model component writes prose over finished rows and may
introduce no fact or conclusion not already in a row.

Enforced by: a test that every noun phrase of a generated summary's claims maps to a cited
determination id. **Partially enforceable only**; see § 14.

## 4. The doors

Four entry points, in build order.

| id | input | output | audience |
|---|---|---|---|
| `biosafety.sequence` | one sequence | assessment, L0 facts only | law enforcement, screening |
| `biosafety.experiment` | an Experiment | assessment | researcher, PI |
| `biosafety.scope` | an Experiment plus an authorization | within, outside, or unknown, per fact | PI, reviewer |
| `biosafety.compare` | an Experiment plus two rulesets | determination differences | anybody facing a policy change |

**4.1 The sequence door is built first**, because it is the only one with no upstream dependency
and because it is the layer every other door uses.

**4.2 Every door returns an `assessment`** (§ 5.7), including the sequence door, so that one
renderer and one provenance mechanism serve all four.

**4.3 A door refuses rather than degrades.** Handed work outside § 2.1, it returns an assessment
whose determinations are empty and whose `out_of_scope` names why.

## 5. The schemas

Each becomes a `sharables/*.schema.json` record with a JSON Schema definition and an `index`
block, as `experiment.schema` and `provenance.schema` already do.

### 5.1 `biosafety.term`

One entry in the module's vocabulary.

    id            stable, permanent, this module's own: "org:ecoli-cft073"
    name          the practitioner's plain word: "E. coli CFT073"
    kind          organism | cell-line | virus | animal | nucleic-acid | function-class
                  | toxin | practice | material
    external      [{authority, id, retrieved}]  NCBI Taxonomy, Cellosaurus, UniProt, ChEBI
    synonyms      [string]
    definition    one line, judgeable from itself
    notes         what it excludes, where it is confused with a neighbour

**5.1.1 `external` is a list and may be empty.** A practice term has no NCBI id and that is not a
defect. An organism term with no external id is a defect and is reported as one.

**5.1.2 Terms are never deleted.** A superseded term gains `superseded_by` and stays, because a
determination written in 2027 must still resolve in 2037.

### 5.2 `biosafety.scope`

**A class of things, which is what rules are written about and what abstract requests name.**
This is the schema that has to carry both *"any fluorescent reporter"* and *"E. coli CFT073"*.

    id            "scope:fluorescent-reporter"
    name          "any fluorescent reporter"
    basis         term | feature | taxon-descendant | explicit | expression
    term          for basis=term: a biosafety.term id. Matches that term only
    features      for basis=feature: feature names, any of which satisfies it
    parent        for basis=taxon-descendant: everything beneath it per § 5.2.2
    members       for basis=explicit: term ids, enumerated by hand
    expression    for basis=expression: all-of / any-of / not over other scope ids
    source        where this class comes from: a citation, or who defined it

**5.2.1 A scope is satisfied by a fact, and the satisfaction is recorded**, never recomputed at
rendering time.

**5.2.2 Falls-within is a stored edge, not a tree walk.** `biosafety.within` rows:

    child         term id
    parent        scope id
    holds         true | false
    source        the citation or authority for this edge
    note          why, when it is not obvious

**This is the clause the whole scope system turns on.** *E. coli* K-12 and *E. coli* CFT073 are
one species and belong to different scopes, because Appendix C exempts K-12 host-vector systems
and CFT073 is a Risk Group 2 uropathogen. A taxonomy walker gets that exactly backwards. So
`holds: false` edges are first-class and are how an exemption is expressed.

Enforced by: `satisfies` (§ 6.3) consulting only stored edges for `taxon-descendant` and
`term` bases, and a test over the K-12 and CFT073 pair.

**5.2.3 A feature-based scope records which feature matched.** *"Any fluorescent reporter"* is
not a clade: it is a set of sequence features, matched the way `c11 find features=bla` already
matches. The fact row names the matching feature, so a reviewer can disagree with the match
rather than with the conclusion.

### 5.3 `biosafety.fact`

**One asserted fact. The unit the whole module is accountable in.**

    id            stable within an assessment
    subject       the thing as named in the source material: "pBET8", "L. lactis", "CFT073"
    kind          as biosafety.term.kind
    term          the resolved biosafety.term id, or null
    resolution    resolved | ambiguous | not-found | not-attempted
    candidates    [{term, why}] when ambiguous
    source        {file, line} or {document, quote}
    by            {agent, brief, brief_version, model, run}   who coded it
    confidence    the agent's own, declared, 0 to 1
    asserted_by   agent | person | derived
    derived_from  [fact ids] when asserted_by = derived

**5.3.1 A fact has no conclusion field** (§ 1.2).

**5.3.2 `resolution` is five-valued and not-found is not harmless.** A fact that could not be
resolved is carried through to the report as an open item and is never rendered beside resolved
facts without its state.

Enforced by: a renderer test over an assessment containing one of each resolution state.

**5.3.3 `confidence` is declared and never filters.** It is reported beside the fact. Dropping
low-confidence facts is deciding on the reviewer's behalf, which `docs/planning/MATERIALS.md`
already settled for materials: *"IT RANKS; IT NEVER EXCLUDES."*

**5.3.4 `source` is mandatory and may not be the assessment itself.** A fact whose provenance is
"the analysis said so" is a defect.

### 5.4 `biosafety.rule`

**One rule, stored as data, written so an expert can check it against the source document.**

    id            "nih-2025:III-D-1"  stable forever, cited by determinations
    ruleset       biosafety.ruleset id
    citation      the exact section: "Section III-D-1", "Appendix C-II-A", "BMBL 6 s VIII-A: E. coli"
    quoted        the source's own words for the condition, verbatim and short
    applies_to    [scope id]      what kind of fact can fire it
    condition     a structured predicate (§ 5.4.2)
    effect        {kind, value}   containment | oversight | practice | exemption | prohibition
    supersedes    [rule id]       within a ruleset, a more specific rule naming what it displaces
    note          the coder's reading, where the source is ambiguous

**5.4.1 `quoted` is mandatory.** A rule row whose condition cannot be checked against the
source's own words is not reviewable, and review is the point.

**5.4.2 The condition language is small, declarative and closed.** Any-of and all-of over scope
satisfaction, presence and absence of a fact kind, and comparison of a named quantity against a
threshold. No arbitrary code in a rule row.

**Why closed:** a rule table containing executable predicates cannot be reviewed by a biosafety
expert, and that reader is the one the format exists for.

**5.4.3 Exemptions are rules.** Appendix C is not an absence of a rule, it is a rule with
`effect.kind = exemption`, and it must appear in the determination output so that a reader can
see the exemption was applied and on what basis.

### 5.5 `biosafety.ruleset`

    id            "nih-2025" | "bmbl-6" | "nih-draft-2026" | "bua:R233"
    name          as published
    kind          policy | reference | authorization
    status        in-force | draft | superseded | local
    published     date
    source        URL plus retrieval date, and a local copy's sha256 where one exists
    note          what it supersedes, what supersedes it

**5.5.1 `nih-draft-2026` is `status: draft`, and a draft determination says so everywhere it
appears.** NOT-OD-26-112 is a Request for Comment on a draft policy that would supersede the NIH
Guidelines entirely, not an amendment to them. A determination under it is a forecast.

Enforced by: a rendering test that a determination from a draft ruleset cannot render without its
status.

**5.5.2 A BUA is a ruleset of kind `authorization`.** This is what makes § 4's scope door the
same machinery rather than a second system: "within the scope of this BUA" is a determination
against a locally held ruleset whose rules are the authorization's own scope statements.

**5.5.3 The BMBL is kind `reference`, not `policy`.** Its agent summary statements are facts
about agents and its practice sections are the content of practice terms. Storing it as a rule
table would flatten that difference and lose its most useful half.

### 5.6 `biosafety.determination`

**The join, and nothing but the join.**

    id
    conclusion    {kind, value}   as the rule's effect
    rule          rule id
    ruleset       ruleset id
    facts         [fact id]       every fact that fired it, none omitted
    satisfied     [{scope, fact, how}]  which scope each fact satisfied and by what
    status        in-force | draft, copied from the ruleset

**5.6.1 A determination with an empty `facts` or no `rule` is refused at construction.** Not
logged, not rendered with a warning: refused.

Enforced by: a constructor test. This is the clause that makes "everything has provenance"
enforced rather than aspirational.

**5.6.2 Conclusions do not merge.** Three rules giving BSL-2 produce three determinations. The
report may present the maximum containment, and the rows behind it stay separate.

### 5.7 `biosafety.assessment`

The bundle every door returns.

    subject       {kind: experiment | sequence, ref}
    facts         [biosafety.fact]
    determinations[biosafety.determination]
    objections    [biosafety.objection]
    open          [{what, why_needed, who_can_answer}]   what it could not determine
    out_of_scope  [{what, why}]
    manifest      § 8

**5.7.1 `open` is mandatory and an empty `open` is a claim.** An assessment that determined
everything says so explicitly, and that is a strong statement a reviewer will want to test.

### 5.8 `biosafety.objection`

    determination | fact     what is objected to
    objection                what is wrong with it
    by                       the review agent and its run
    severity                 blocking | question

It is an output, never an input to anything (§ 1.4).

### 5.9 `biosafety.brief`

**An agent brief is data, versioned and citable**, because `fact.by.brief_version` has to mean
something. It holds the brief text, its input and output contracts, its model-independent
examples, and its test corpus reference.

## 6. The functions

Signatures are JavaScript, since this is library work and `src/` is JavaScript. Each becomes a
`sharables/biosafety.*.json` function record with examples, and each gets a `c6-biosafety`
subcommand.

### 6.1 L0

    characterizeSequence(sequence, {annotation, complete, tables}) -> {facts, open}

Takes a bare sequence. `annotation` is C6's own feature annotation where it has been run.
`complete` is the injected model function (§ 2.3); omitted, the function runs annotation-only and
returns everything it could not do as `open` rather than failing.

**6.1.1 Annotation-only is a supported mode and must be honest.** With no model, a sequence of
unknown provenance yields features and a large `open` list. That answer is correct and useful to
audience 4, and it must not resemble a clean result.

### 6.2 L1

    reduce(experiment, {load, complete, tables, briefs}) -> {facts, open, out_of_scope}

`load` reads files the experiment points at and is injected so that the reducer is testable
against fixtures. The reduction runs the briefs of § 6.6 in a fixed order and merges their facts.

    derivePractices(experiment, {load, tables}) -> {facts}

**6.2.1 Practice derivation takes no model.** Every operation already names a protocol, and the
33 modules in `src/labplanner/protocols/modules/` are classified once into practice terms and
reviewed once. Per-experiment inference over a finite, written library would be a model doing a
table's job.

    deriveHosts(experiment, {load}) -> {facts}

**6.2.2 Host derivation takes no model either.** `Transform` carries `strain`, `antibiotic` and
`temperature` and `Retransform` adds `method` and `host` (`src/C6-Operations.js`). The host is
stated, not inferred. What a model is needed for is the host that is named nowhere.

### 6.3 L2

    resolve(name, {kind, tables}) -> {found, term, candidates}
    satisfies(fact, scopeId, {tables}) -> {holds, how} | {unknown, why}
    within(termId, scopeId, {tables}) -> {holds, source} | {unknown}

**6.3.1 `satisfies` has three answers, not two.** Holds, does not hold, and cannot tell. The
third is what feeds `assessment.open`, and collapsing it into "does not hold" is how a module
like this quietly clears work it never examined.

### 6.4 L3

    determine(facts, ruleset, {tables}) -> [biosafety.determination]
    compare(facts, rulesetA, rulesetB, {tables}) -> {onlyA, onlyB, changed, same}
    covers(facts, authorization, {tables}) -> [{fact, state, rule}]   within | outside | unknown

**6.4.1 `determine` is pure** (§ 7.1).

**6.4.2 `compare` runs the same facts through both rulesets** and diffs the determinations. It
never diffs the rule tables themselves, which would be a document comparison and would answer a
different question.

### 6.5 L4

    report(assessment, {format, complete}) -> document
    tables(assessment) -> {facts, determinations, open}   as TSV

**6.5.1 The tabular form is the primary output and the prose is secondary.** `tables` runs with
no model. `report` with no `complete` produces the tables with headings and no narrative, and
that is a complete product.

### 6.6 The agents

Each is a brief plus a contract plus a corpus, and each is invoked through `complete`.

| brief | reads | emits facts of kind |
|---|---|---|
| `agents` | protocols, notes, CF, characterization file | organism, cell-line, virus, animal |
| `nucleic-acids` | sequences, annotation, part names | nucleic-acid, function-class |
| `materials` | protocols, labsheets | material, toxin |
| `practices-gap` | what `derivePractices` could not classify | practice |
| `review` | the finished assessment | objections only (§ 1.4) |

**6.6.1 Each brief's output is validated against its contract before any fact is accepted.** A
reducer returning prose, a conclusion, or a term that does not resolve has its output rejected
with a named error, not repaired.

**6.6.2 Each brief has a fixture corpus with hand-written expected facts**, so that a change to a
brief is measured rather than described.

## 7. Determinism and purity

**7.1 `determine`, `compare`, `covers`, `satisfies`, `within` and `tables` are pure functions of
their arguments.** No clock, no network, no filesystem beyond the tables passed in, no model, no
randomness.

Enforced by: a test running each twice in separate processes over identical inputs and comparing
output bytes.

**7.2 The tables are loaded once, by the caller, and passed in.** A function that reaches for a
table itself cannot be tested against a fixture table and cannot be audited for what it read.

**7.3 Reduction is not reproducible and says so.** Every fact carries the model and run that
produced it. The module never claims a reduction is repeatable; it claims the determination over
a given set of facts is.

## 8. Provenance and the manifest

**8.1 Every assessment writes a manifest**, in the shape `settings.json` already takes in the gel
and plate toolkits.

    tables        each table's path and sha256
    rulesets      each ruleset id with its version and source sha256
    briefs        each brief id and version used
    model         identifier and parameters, per brief
    commit        C6's git commit, and whether src/biosafety was dirty
    inputs        each input file's sha256
    when          timestamps

**8.2 A conclusion reported without its manifest cannot answer "how was this produced", and the
report format has no mode that omits it.**

**8.3 Provenance artifacts use `provenance.schema`**, which already exists here and already
requires origin, author and an accounted-for event per change.

## 9. Absence

**9.1 Four states are distinct everywhere and never render alike:** determined, determined to be
exempt, could not determine, and not examined.

**9.2 A table that could not be read is named, never skipped.** An unreadable ruleset produces a
refusal, not an assessment missing its conclusions.

Enforced by: a test that corrupts a table file and expects a named failure rather than an
assessment.

**9.3 Fail closed.** No answer, a refusal, a corrupt table or an unreachable model all mean no
determination is emitted, never that work is cleared.

## 10. The data tables

Stored under `data/biosafety/`, one file per table, in a format a person can diff and review. TSV
where the rows are flat, JSON where they are not.

| table | rows | reviewed by |
|---|---|---|
| `terms` | § 5.1 | the module's authors, once per addition |
| `within` | § 5.2.2 edges | the clause this most depends on; expert review |
| `scopes` | § 5.2 | expert review |
| `risk-groups` | organism to risk group, per source | transcription, checkable line by line |
| `agents-bmbl` | BMBL agent summary facts | transcription |
| `rules/nih-2025` | § 5.4 | expert review, the main artifact |
| `rules/nih-draft-2026` | § 5.4, status draft | expert review |
| `practices` | protocol module to practice terms | lab review, 33 rows |
| `function-classes` | feature to function class | expert review |

**10.1 Every table row carries its source.** A row with no citation is a defect that the table's
own test fails on.

**10.2 Whether rules are hand coded or extracted then reviewed is open** (§ 15).

## 11. Views

**11.1 The primary rendering is a table a reviewer reads in order:** facts, then rules fired, then
determinations, then the open list. The narrative, where one is generated, sits above it and
cites into it.

**11.2 Each view is a `view` record** so that `c11 show` draws an assessment without a caller
knowing which view to pick, as `dna.view` already works.

## 12. Build order

Each phase ends in something runnable and reviewable. **No phase begins before its predecessor's
gate is met.**

| phase | what | gate |
|---|---|---|
| 1 | schemas § 5, as sharables with examples | a hand-written assessment validates |
| 2 | L2 tables and `resolve` / `within` / `satisfies` | the K-12 and CFT073 pair is right |
| 3 | `determine` plus a small `nih-2025` rule subset | hand-written facts give hand-checked determinations |
| 4 | L0 `characterizeSequence`, annotation-only | audience 4's door answers with a large open list |
| 5 | the briefs and `reduce` | the fixture corpus |
| 6 | the full `nih-2025` table | the expert review pass |
| 7 | `nih-draft-2026` and `compare` | a real experiment's differences are explicable |
| 8 | `covers` and a BUA as a ruleset | B144's BUA, if it can be read |

**12.1 The ground truth corpus precedes phase 6.** A set of experiments with determinations
written by hand by somebody qualified, held as `test/biosafety/MANIFEST.tsv` holds the gel corpus.
Until it exists nothing here is trustworthy and the module says so in its own output.

## 13. What this does not do

**13.1 It does not screen for dual use or select agent compliance as such.** Audience 4's door
reports what a sequence contains. Export control, the Select Agent Program and DURC policy are
separate regimes with their own obligations, and a module that appeared to cover them while
covering the NIH Guidelines would be dangerous.

**13.2 It does not assess chemical, radiological or physical hazard.**

**13.3 It does not track training, authorization currency or personnel.** That is the personnel
world's, and it already does it.

**13.4 It does not replace an IBC** (§ 2.2).

## 14. Clauses with NOTHING under them

Collected so they are visible:

- **§ 3.5**, that a generated summary introduces no claim beyond its citations: partially
  enforceable only. A test can check that every determination id mentioned exists and that the
  containment stated matches the maximum determination. It cannot check a sentence's whole
  meaning. **Mitigation: the tables are primary and the prose is optional (§ 6.5.1).**
- **That the coded rules are a correct reading of their sources.** Nothing can enforce this. It
  is what `quoted` and expert review are for, and it is why the rule table is written to be read
  rather than executed.
- **That the term vocabulary is adequate.** Measured by how often `resolution` comes back
  `not-found` over the corpus, which is a metric and not an enforcer.
- **That a reviewer actually reads the tables.** Out of scope for code.

## 15. Open, for JCA

1. **Hand coding versus extraction of the rule tables.** Extraction with a reviewed diff is the
   only approach that scales to the BMBL, and it needs its own review pass to be trustworthy.
2. **External identifiers: carry them or not.** `docs/ONTOLOGY.md` rejected SBOL's ontology URIs
   as too expensive per record. The argument for carrying them here is that the reader is an
   auditor who must confirm that CFT073 means what they think it means.
3. **Where the rule tables live:** in C6 beside the code, or in a world of their own that C6 and
   others mount. They are data, they are large, and other labs would want them.
4. **Who writes the ground truth corpus**, and over which experiments.
5. **Whether the draft policy ruleset is built at all before the policy is final.** It is a draft
   whose comment period has closed and whose final form may differ.
