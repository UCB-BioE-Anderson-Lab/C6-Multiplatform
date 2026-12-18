# The biosafety and biosecurity module: specification

**Status: PROPOSED, nothing built.** Written 2026-12-16 at JCA's instruction (*"we need a big
picture plan for this ... an abstract version of a detailed spec ... spec-anchored design"*).
`docs/BIOSAFETY.md` is the design note that argues for this shape; this file is the thing the
code is built against, and where the two disagree this one wins.

**Revised the same day** on JCA's second instruction: *"We should include dual use and select
agent. Yes, they are different things. But this should be both biosafety and biosecurity. If you
design a gene drive, it should warn you that you did that."* The revision is not a section bolted
on. Biosecurity changes the time model (§ 8), adds a class of output that is a warning rather
than a determination (§ 6.6), and adds the first thing in this design that the module must
refuse to conclude (§ 13).

**How to read it.** Every section is a numbered clause. A clause states one decision and names
what enforces it. **`Enforced by: NOTHING` is written out wherever that is the honest answer**,
because a clause that merely sounds enforced is worse than one visibly unenforced. § 19 collects
them.

---

## 1. The line

**1.1** The module has exactly two halves and one boundary between them.

    REDUCTION        freeform material to enumerated rows.      model-assisted, not deterministic
    ---------------- the line
    DETERMINATION    rows to conclusions.                        code, total, deterministic, cited

**1.2 Nothing above the line concludes anything.** Reduction emits facts about what the work
involves. It never emits a containment level, an oversight category, a risk group, a sequence of
concern hit, or a verdict on whether work is permitted.

Enforced by: `biosafety.fact` having no field that can hold a conclusion (§ 6.3), and a test that
feeds a reducer output containing one and expects rejection.

**1.3 Nothing below the line infers anything.** `determine` takes facts, a ruleset and a date and
does a join. It performs no lookup not present in its inputs, makes no network call, and consults
no model.

Enforced by: `determine` being a pure function of its arguments (§ 9.1), and a test that runs it
twice over the same inputs in separate processes and compares byte for byte.

**1.4 A model may object to a row and may not write one.** The review agent (§ 7.7) emits
objections, which are their own rows. There is no interface by which a model edits a fact, a rule
or a determination.

Enforced by: `biosafety.objection` being a distinct schema that no consumer treats as an input to
`determine`, and the CLI having no verb that sets a determination. This is
`skills/gel-image-analysis`'s rule that the size is the algorithm's, in a second domain.

**1.5 Lookup is not judgement.** Whether a named organism is a select agent, whether a cell line
is human, whether a toxin is above its permissible quantity: each is a published table row. A
model may not supply one from recollection. A term absent from the tables resolves to not found.

Enforced by: `resolve` (§ 7.3) reading only from `data/biosafety/` and returning
`{found: false}`, never a guess; and a test that asks for a term known to be absent.

**1.6 The research that produced § 3 is itself the argument for this line.** Of the three
biosecurity regimes a model would most confidently describe from memory, two had been replaced
within the previous eighteen months and one had never taken effect at all. Recollection about
policy is not evidence, and the tables are what stand between this module and a confident wrong
answer.

## 2. Scope

**2.1 Biosafety and biosecurity, over genetic engineering.** JCA 2026-12-16: human, yeast,
bacteria, plant, synthetic biology; *"this should be both biosafety and biosecurity."* It is not
a general biohazard system and does not cover field ecology, animal husbandry or clinical
practice.

**2.2 It does not decide.** It produces an analysis with its reasoning exposed. What work may
proceed is for an IBC, a BSO, an Institutional Review Entity and a PI. Every rendering says so.

**2.3 It is not an agent runtime.** C6 holds the schemas, the tables, the deterministic code, the
validators and the agent briefs as data. The model that performs a reduction is supplied by
whatever installation mounts this world, the way `skills/gel-image-analysis` leaves checkpoint
handling to the mounting installation.

Enforced by: no dependency on any model API in `src/`, and `biosafety.reduce` taking an injected
`complete` function (§ 7.2).

**2.4 It does not hold anybody's experiments, authorizations or determinations.** Those are
instances and live in the repository that owns them, as `experiment.schema` already states for
experiments.

**2.5 The regimes are independent axes and the module never merges them.** Biosafety containment,
research-risk oversight, select agent regulation and synthesis screening answer different
questions, bind different people, and are administered by different bodies. The draft NIH
Biosafety Policy mentions dual use research, pandemic pathogens, gain of function and EO 14292
exactly zero times, which is a measured fact about its text and not an inference. A module that
rolled them into one risk score would be inventing a relationship the law does not have.

Enforced by: a determination carrying its `ruleset`, and no function anywhere that reduces
determinations across rulesets to a single value.

## 3. The regime register

**Each regime is a `biosafety.ruleset`.** This section is the register as read from primary
sources on 2026-12-16, and it is in the spec because the rulesets the module ships with are a
design decision, not an implementation detail.

| id | document | status on 2026-12-16 |
|---|---|---|
| `nih-2025` | NIH Guidelines for Research Involving Recombinant or Synthetic Nucleic Acid Molecules, gene drive provisions added by 89 FR 24016, effective 2024-09-30 | in force |
| `nih-draft-2026` | Draft NIH Biosafety Policy for Research Involving Biohazards, NOT-OD-26-112, 91 FR 58132 | draft, comments closed 2026-10-19, no final policy published |
| `bmbl-6` | Biosafety in Microbiological and Biomedical Laboratories, 6th edition | reference, not a rule table (§ 6.5.3) |
| `dgof-2026` | USG Policy for Stopping High-Risk Life Sciences Research, dated 2026-07-20, released 2026-07-28 | in force, machinery not yet established |
| `eo-14292` | EO 14292, Improving the Safety and Security of Biological Research, 90 FR 19611 | in force |
| `fsap` | Federal Select Agent Program: 42 CFR 73, 9 CFR 121, 7 CFR 331 | in force, lists unamended since 2025-01-16 |
| `nass-2026` | National Policy for Nucleic Acid Synthesis Screening, NSTM-6, 2026-11-05 | in force, obligations future-dated (§ 8) |

**3.1 `dgof-2026` replaced a policy that never took effect, and this is the clause to read before
trusting any recollection about dual use research.** The 2024 USG Policy for Oversight of DURC
and PEPP was to take effect 2025-05-06. EO 14292 of 2025-05-05 ordered it revised or replaced,
NIH rescinded its implementation notice on 2025-05-07, and the replacement issued 2026-07-20. Its
§ 5 expressly supersedes the 2012 and 2014 DURC policies and the 2017 P3CO guidance.

**So Category 1 and Category 2, the DURC agent list, the ICDUR and the nine or four outcomes are
all dead vocabulary.** They may appear in an institution's own documents, which is why the module
must recognise them as superseded terms rather than fail to resolve them.

**3.2 `dgof-2026` is risk-based and has no agent list.** Its own words: *"This policy represents a
shift from the previous list-based approach to a risk-based approach."* The test is an agent plus
an outcome plus a consequence, not membership of a list. Its four scope rows are DGOF Research
(prohibited), Potential DGOF Research (permissible only after review by a government-wide
Independent Third-Party Review Body), Research Involving Countries or Entities of Concern
(prohibited), and Other Risky International Research (permissible only after risk assessment).

**3.3 The seven outcomes are the vocabulary of the `experimental-effect` fact kind** (§ 6.3.5),
stored verbatim with their citation: enhancing harmful consequences; disrupting immunity or
immunisation; conferring resistance to clinically or agriculturally useful interventions or
facilitating evasion of detection; increasing stability, transmissibility or dissemination;
altering host range or tropism; enhancing host susceptibility; generating or reconstituting an
eradicated or extinct agent.

**3.4 `fsap` is list-based, and its exclusion list is a web page with no change log.** The
regulations delegate excluded attenuated strains to a page maintained by the program, outside the
Federal Register. An exclusion is conditional and revocable: a strain re-enters the regulations
if virulence factors are reintroduced. So the exclusions are modelled as `within` edges with
`holds: false` and a condition, exactly as Appendix C's K-12 exemption is (§ 6.2.2), and the
table carries a retrieval date because nothing announces its change.

**3.5 Toxin thresholds are an exclusion from scope, not a permit.** A toxin is outside the
regulation where the aggregate amount under the control of a principal investigator or facility
does not at any time exceed the listed amount. Modelled as a quantity comparison on an exclusion
rule, with the basis and the "at any time" boundary stored as part of the rule.

**3.6 `nass-2026` binds the lab as a purchaser, not as a screener.** Its duties fall on suppliers
and on screeners that NIST will verify. What falls on a federally funded researcher is
procurement from adherent suppliers, record keeping, and transfer under an agreement. The module
reports those duties and their dates; it does not claim to perform screening to the policy's
standard (§ 12.2).

**3.7 The register carries a retrieval date and the module says how old it is.** See § 11.4.

## 4. The components

Five layers. **A layer may call downward and never upward**, and the sequence layer is at the
bottom because audience 4 (an unknown sequence, no experiment) gets only that layer.

| layer | name | kind | what it produces |
|---|---|---|---|
| L0 | sequence characterization | annotation, detectors, model | facts about a bare DNA |
| L1 | reduction | model | facts about an experiment: agents, hosts, materials, practices, effects |
| L2 | vocabulary | data plus code | terms, identifiers, falls-within edges |
| L3 | determination | code | determinations against a ruleset, as of a date |
| L4 | presentation | code plus model prose | report, difference, scope answer |

**4.1 L0 knows nothing about experiments.** Its input is a sequence and optional annotation. Its
output is facts of kind `nucleic-acid`, `function-class`, `design-pattern` and `sequence-flag`.

Enforced by: `src/biosafety/sequence/` importing nothing from `src/biosafety/experiment/`, and a
test asserting the import graph.

**4.2 L1 consumes an Experiment and the files it points at** and calls L0 for every sequence it
finds. It does not re-implement sequence reasoning.

**4.3 L2 is consulted by L0, L1 and L3 and consults nothing.**

**4.4 L3 consumes facts, a ruleset and a date only.** It cannot reach the experiment, the files,
or the network.

**4.5 L4 consumes determinations.** Its model component writes prose over finished rows and may
introduce no fact or conclusion not already in a row.

## 5. The doors

| id | input | output | audience |
|---|---|---|---|
| `biosafety.sequence` | one sequence | assessment, L0 facts only | law enforcement, screening |
| `biosafety.experiment` | an Experiment | assessment | researcher, PI |
| `biosafety.scope` | an Experiment plus an authorization | within, outside, or unknown, per fact | PI, reviewer |
| `biosafety.compare` | an Experiment plus two rulesets or two dates | determination differences | anybody facing a policy change |

**5.1 The sequence door is built first**, because it is the only one with no upstream dependency
and because it is the layer every other door uses.

**5.2 Every door returns an `assessment`** (§ 6.7), so that one renderer and one provenance
mechanism serve all four.

**5.3 A door refuses rather than degrades.** Handed work outside § 2.1, it returns an assessment
whose determinations are empty and whose `out_of_scope` names why.

## 6. The schemas

Each becomes a `sharables/*.schema.json` record with a JSON Schema definition and an `index`
block, as `experiment.schema` and `provenance.schema` already do.

### 6.1 `biosafety.term`

    id            stable, permanent, this module's own: "org:ecoli-cft073"
    name          the practitioner's plain word: "E. coli CFT073"
    kind          organism | cell-line | virus | animal | nucleic-acid | function-class
                  | toxin | practice | material | experimental-effect | design-pattern
    external      [{authority, id, retrieved}]  NCBI Taxonomy, Cellosaurus, UniProt, ChEBI
    synonyms      [string]
    definition    one line, judgeable from itself
    superseded_by term id, where a regime has retired the term
    notes         what it excludes, where it is confused with a neighbour

**6.1.1 `external` is a list and may be empty.** A practice term has no NCBI id and that is not a
defect. An organism term with no external id is a defect and is reported as one.

**6.1.2 Terms are never deleted, and retired policy vocabulary stays resolvable.** "Category 1
DURC", "PEPP" and "ICDUR" must resolve, to terms marked `superseded_by`, because institutional
documents written between 2024 and 2026 use them and a reader needs to be told they are dead
rather than told they are unknown.

### 6.2 `biosafety.scope`

**A class of things, which is what rules are written about and what abstract requests name.**

    id            "scope:fluorescent-reporter"
    name          "any fluorescent reporter"
    basis         term | feature | explicit | expression   (§ 6.2.4)
    term          for basis=term: a biosafety.term id. Matches that term only
    features      for basis=feature: feature names, any of which satisfies it
    members       for basis=explicit: term ids, enumerated by hand
    expression    for basis=expression: all-of / any-of / not over other scope ids
    closure       closed | open   (§ 6.2.7)
    authority     regime | institution | local   (§ 6.2.5)
    source        where this class comes from: a citation, or who defined it

**6.2.1 A scope is satisfied by a fact, and the satisfaction is recorded**, never recomputed at
rendering time.

**6.2.2 Falls-within is a stored edge, not a tree walk.** `biosafety.within` rows:

    child         term id OR scope id, and the two carry different force (§ 6.2.8)
    parent        scope id
    holds         true | false
    authority     regime | institution | local   (§ 6.2.5)
    condition     when the edge is conditional, the condition in the § 6.4.2 language
    source        the citation or authority for this edge
    retrieved     for an edge read from a mutable source (§ 3.4)
    note          why, when it is not obvious

**This is the clause the whole scope system turns on**, and two regimes now depend on it. *E.
coli* K-12 and *E. coli* CFT073 are one species and belong to different scopes, because Appendix
C exempts K-12 host-vector systems and CFT073 is a Risk Group 2 uropathogen. A select agent's
excluded attenuated strain is the same shape, with the added property that the exclusion lapses
if virulence is restored, which is what `condition` is for. A taxonomy walker gets both exactly
backwards.

Enforced by: `satisfies` (§ 7.3) consulting only stored edges, and tests over the K-12 and
CFT073 pair and over one conditional select agent exclusion.

**6.2.3 A feature-based scope records which feature matched.** *"Any fluorescent reporter"* is
not a clade: it is a set of sequence features, matched the way `c11 find features=bla` already
matches. The fact row names the matching feature, so a reviewer can disagree with the match
rather than with the conclusion.

**6.2.4 There is no `taxon-descendant` basis, and there was one until 2026-12-17.** Membership
is stored edges (§ 6.2.2), so a basis meaning *everything beneath this in a tree* is either a
walk of a taxonomy this module does not own, which § 6.2.2 forbids, or a synonym for the edges it
already has. The case that killed it is K-12: that relation is laboratory genealogy, not descent
in any published taxonomy, so no tree contains it. Nesting a scope inside a scope is
`basis: expression` with `any-of`.

**6.2.5 Defining a scope is closed; asserting membership is open; and both say who.**

JCA 2026-12-17: *"A user may define their own scopes too, so how does that work?"* Those are two
operations with opposite answers, and `authority` (`regime`, `institution`, `local`) is on both
records because of it.

- **Nobody redefines a scope they do not own.** A local record changing what NIH means by K-12
  host-vector systems would produce a wrong determination carrying a correct-looking citation.
- **Anyone may write a `within` edge into any scope, a regime's included.** NIH wrote "K-12
  host-vector systems" and never enumerated every derivative; somebody has to say MC1061 is one,
  and nobody at NIH will. Refusing the edge makes the module useless and accepting it silently as
  the regime's own statement makes it dangerous, so it is accepted and attributed.
- **A determination carries the weakest authority it travelled**, in `rests_on` (§ 6.6), and
  renders it. An exemption is where this matters most, because an exemption is the conclusion
  that makes obligations go away.
- **Where two edges disagree the stronger authority wins and the conflict is reported.** Equal
  authorities disagreeing is not resolved by picking one: `satisfies` returns cannot-tell.

**6.2.6 Appendix C's scope is not the K-12 scope.** It exempts K-12 **host-vector systems**: a
host in the K-12 scope *and* a vector meeting the section's conditions. `basis: expression`,
`all-of` over two scopes. Collapsing them would exempt a K-12 strain carrying anything at all.

**6.2.7 A scope says whether its members can be listed, and no basis implies it.** `closure`
is `closed` where the enumeration is the thing itself (Appendix B's Risk Group 2 list) and `open`
where a member may exist that is not listed (a lab's strain collection; every `basis: feature`
scope, always). An open scope is never enumerated, which is what makes a universal over it
provable only through an edge. BIOSAFETY-ONTOLOGY § 7.6.

**6.2.8 An edge about a class carries a quantifier; an edge about one thing carries true or
false.** `holds: false` over a class is ambiguous between "no member is" and "not every member
is", and reading the second as the first writes an exemption. So a scope child takes
`quantifier` instead: `every` (containment, and the only row a universal is proved with), `none`
(disjointness, a positive claim somebody signs) or `some` (overlap, which proves nothing and
carries the witnesses that make it real). A missing edge is none of the three.
BIOSAFETY-ONTOLOGY § 7.5.

**6.2.9 A scope stands in the predicate or in the subject, and the second is the hard one.**
JCA 2026-12-17: *"sans scopes, this biosafety thing is pretty trivial. But with scopes ... all
the reasoning has to essentially say for all the things in this scope, if you made the
modifications or did the practices with any of that, would the risk assessment change?"* The
algebra is BIOSAFETY-ONTOLOGY § 7 in full: four outcomes (`every`, `some` with witnesses, `none`,
`undetermined`), `undetermined` never rendering as `none`, universals proved by edges and never
by enumeration, sampling forbidden outright, and a product of scopes joined in a stated order.

Enforced by: `test/biosafety-schemas.test.js`, over the authority fields, `rests_on`, the absence
of `taxon-descendant`, the absence of any lineage column on the host bridge, the required
`closure`, the quantifier branch on a scope child, the `every | some` of `holds_for` with no
third value, and a lexical check that no field or enum value anywhere offers to sample a class.

### 6.3 `biosafety.fact`

**One asserted fact. The unit the whole module is accountable in.**

    id            stable within an assessment
    subject       the thing as named in the source material
    kind          as biosafety.term.kind
    term          the resolved biosafety.term id, or null
    resolution    resolved | ambiguous | not-found | not-attempted
    candidates    [{term, why}] when ambiguous
    quantity      {value, units} where a rule may compare it (§ 3.5)
    source        {file, line} or {document, quote}
    by            {agent, brief, brief_version, model, run}
    confidence    the agent's own, declared, 0 to 1
    asserted_by   agent | person | derived | detector
    derived_from  [fact ids] when asserted_by is derived or detector

**6.3.1 A fact has no conclusion field** (§ 1.2).

**6.3.2 `resolution` is four-valued and not-found is not harmless.** A fact that could not be
resolved is carried to the report as an open item and is never rendered beside resolved facts
without its state.

**6.3.3 `confidence` is declared and never filters.** `docs/planning/MATERIALS.md` already
settled this for materials: *"IT RANKS; IT NEVER EXCLUDES."*

**6.3.4 `source` is mandatory and may not be the assessment itself.**

**6.3.5 `experimental-effect` is a fact kind and its vocabulary is a regime's own words.** What an
experiment does to an agent (§ 3.3) is the axis `dgof-2026` turns on, and it is reduction output:
it comes from reading the aims and the protocol, never from the sequence alone. Each term is
stored with the verbatim outcome text and its citation.

**6.3.6 `design-pattern` is a fact kind emitted by a detector, not by a model** (§ 12).

### 6.4 `biosafety.rule`

    id            "nih-2025:III-D-8"  stable forever, cited by determinations
    ruleset       biosafety.ruleset id
    citation      the exact section: "Section III-D-8", "42 CFR 73.3(d)(7)", "NSTM-6 Table 1"
    quoted        the source's own words for the condition, verbatim and short
    applies_to    [scope id]
    condition     a structured predicate (§ 6.4.2)
    effect        {kind, value}   (§ 6.4.4)
    effective     the date the rule binds from
    operative     the date its machinery exists, where that differs (§ 8.2)
    sunset        the date it stops binding, where one is known
    supersedes    [rule id]
    note          the coder's reading, where the source is ambiguous

**6.4.1 `quoted` is mandatory.** A rule row whose condition cannot be checked against the
source's own words is not reviewable, and review is the point.

**6.4.2 The condition language is small, declarative and closed.** Any-of and all-of over scope
satisfaction, presence and absence of a fact kind, and comparison of a named quantity against a
threshold. No arbitrary code in a rule row, because a biosafety expert cannot review executable
predicates and that reader is the one the format exists for.

**6.4.3 Exemptions and exclusions are rules.** Appendix C is not an absence of a rule and neither
is a select agent strain exclusion. Both are rules with `effect.kind` of `exemption`, and both
must appear in the output so a reader sees the exemption was applied and on what basis.

**6.4.4 The effect kinds are a closed set**, and three of them are new with biosecurity:

| kind | meaning |
|---|---|
| `containment` | a biosafety level or floor |
| `oversight` | who must review before the work starts |
| `exemption` | this rule takes the work out of a regime's scope |
| `registration` | the entity must be registered or authorized to hold this |
| `attestation` | a person must attest, and the module says to what (§ 13.2) |
| `referral` | another regime or authority governs; the module names it and stops |
| `procurement` | a constraint on buying or transferring material, with its date |
| `concern` | a warning: you have done a thing with consequences (§ 6.6) |
| `prohibition` | the work is not permitted under this regime |

**6.4.5 `prohibition` renders differently from everything else and is never summarised away.**
`dgof-2026` prohibits two of its four scope rows outright. A module that listed a prohibition in a
table of containment levels would be the most dangerous thing in this design.

### 6.5 `biosafety.ruleset`

    id            as § 3
    name          as published
    kind          policy | reference | authorization | regulation
    status        in-force | draft | superseded | not-yet-operative | local
    published     date
    effective     date, where it differs from published
    source        URL plus retrieval date, and a local copy's sha256 where one exists
    supersedes    [ruleset id]
    note          what replaced it and when

**6.5.1 A draft ruleset's determinations say they are a forecast, everywhere they appear.**

Enforced by: a rendering test that a determination from a draft ruleset cannot render without its
status.

**6.5.2 An authorization is a ruleset.** This is what makes § 5's scope door the same machinery
rather than a second system: "within the scope of this BUA" is a determination against a locally
held ruleset whose rules are the authorization's own scope statements.

**6.5.3 The BMBL is kind `reference`, not `policy`.** Its agent summary statements are facts
about agents and its practice sections are the content of practice terms. Storing it as a rule
table would flatten that difference and lose its most useful half.

**6.5.4 A superseded ruleset is kept, not deleted.** Answering "what changed for us" requires
both sides, and a determination made in 2025 under a policy that has since died must still be
explicable.

### 6.6 `biosafety.determination` and the concern

**The join, and nothing but the join.**

    id
    conclusion    {kind, value}   as the rule's effect
    rule          rule id
    ruleset       ruleset id
    facts         [fact id]       every fact that fired it, none omitted
    satisfied     [{scope, fact, how}]
    as_of         the date it was evaluated for (§ 8)
    status        in-force | draft | not-yet-operative, from the ruleset and the rule's dates
    rests_on      the weakest authority in the satisfaction chain, and the edges below
                  regime that it travelled (§ 6.2.5)
    quantified_over  where the SUBJECT was a class: the scope in each slot (§ 6.2.9)
    holds_for     every | some, required whenever quantified_over is present
    witnesses     required when holds_for is some: the members it fires at, and those it
                  does not. A rule firing at no member produces no determination; a rule
                  that cannot be decided over the subject produces an open item, never
                  silence

**6.6.1 A determination with an empty `facts` or no `rule` is refused at construction.** Not
logged, not rendered with a warning: refused. This is the clause that makes "everything has
provenance" enforced rather than aspirational.

**6.6.2 Conclusions do not merge.** Three rules giving BSL-2 produce three determinations. A
report may present the maximum containment, and the rows behind it stay separate.

**6.6.3 A concern is a determination whose effect is to tell you what you have done.** JCA
2026-12-16: *"If you design a gene drive, it should warn you that you did that."* It has the same
provenance obligations as any other determination, and three properties of its own:

- **It fires on the design, not on a declaration.** A gene drive concern fires at L0, from the
  construct, before any host, practice or intent is known, which is why L0 sits at the bottom of
  § 4.
- **It is never suppressed by confidence, by count, or by a summary.** Every concern appears in
  full in every rendering of the assessment.
- **It says what would make it not apply**, naming the facts that would have to be different.
  A warning a reader cannot argue with is a warning they will learn to ignore.

Enforced by: a rendering test that every concern in an assessment appears in every output format.

**6.6.4 A concern is not a conclusion that the work is prohibited** (§ 13).

### 6.7 `biosafety.assessment`

    subject       {kind: experiment | sequence, ref}
    facts         [biosafety.fact]
    determinations[biosafety.determination]
    concerns      [biosafety.determination]   effect.kind = concern, lifted out for prominence
    objections    [biosafety.objection]
    open          [{what, why_needed, who_can_answer}]
    not_screened  [{what, why}]               § 11.3
    out_of_scope  [{what, why}]
    as_of         the date determined for
    manifest      § 10

**6.7.1 `open` is mandatory and an empty `open` is a claim** a reviewer will want to test.

### 6.8 `biosafety.objection`

    determination | fact     what is objected to
    objection                what is wrong with it
    by                       the review agent and its run
    severity                 blocking | question

An output, never an input to anything (§ 1.4).

### 6.9 `biosafety.brief`

An agent brief is data, versioned and citable, because `fact.by.brief_version` has to mean
something. It holds the brief text, its input and output contracts, its examples and its corpus
reference.

### 6.10 The records exist, and the vocabulary has its own document

**Written 2026-12-17**, on JCA's instruction (*"let's work on the schemas and ontology"*).

Thirteen schema records are in `sharables/`, hand written: `biosafety.term.schema`,
`.scope.schema`, `.within.schema`, `.fact.schema`, `.rule.schema`, `.ruleset.schema`,
`.determination.schema`, `.assessment.schema`, `.objection.schema`, `.brief.schema`, and the
three bridges `.host.schema`, `.practice-of.schema`, `.feature-of.schema`. Each carries the
reason for its shape in its own `notes`, so a reader who finds the record without this document
is not left guessing.

**6.10.1 `docs/BIOSAFETY-ONTOLOGY.md` is the vocabulary half of this spec.** It says what the
words mean, where they come from, and how they join to the construction and characterization
file domains. Where the two disagree, this file wins on what the module computes and that one
wins on what the words mean.

**6.10.2 Three clauses in § 6 are now enforced by the schema records themselves**, rather than by
code that does not exist. `biosafety.determination.facts` has `minItems: 1`, so § 6.6.1 is the
record refusing itself. `biosafety.assessment` requires `open`, `not_screened` and
`out_of_scope`, so § 6.7.1 and § 11 are structural. `biosafety.fact` defines no conclusion
field, so § 6.3.1 is checkable without running anything.

Enforced by: `test/biosafety-schemas.test.js`, 78 assertions. Five of them were seen red under a
deliberate break (a `risk_group` field added to `biosafety.term`; `minItems` dropped to 0 on a
determination's facts; a `lineage` column added back to the host bridge; `taxon-descendant` added
back as a basis; `rests_on` made optional) and then green again; the other 73 have not been
broken on purpose and that is the honest state of them. It also holds the kind and effect vocabularies identical across
every record that names them, and refuses any property or enum value anywhere in the thirteen
that reads as a clean bill of health (§ 11.3).

## 7. The functions

Signatures are JavaScript, since this is library work and `src/` is JavaScript. Each becomes a
`sharables/biosafety.*.json` function record with examples, and each gets a `c6-biosafety`
subcommand.

### 7.1 L0

    characterizeSequence(sequence, {annotation, detectors, complete, tables}) -> {facts, open, not_screened}

**7.1.1 Annotation-only is a supported mode and must be honest.** With no model and no reference
set, a sequence of unknown provenance yields features, whatever the detectors find, and a large
`open` and `not_screened` list. That answer is correct and useful; it must not resemble a clean
result.

### 7.2 L1

    reduce(experiment, {load, complete, tables, briefs}) -> {facts, open, out_of_scope}
    derivePractices(experiment, {load, tables}) -> {facts}
    deriveHosts(experiment, {load}) -> {facts}

**7.2.1 Practice derivation takes no model.** The 33 modules in
`src/labplanner/protocols/modules/` are classified once into practice terms and reviewed once.

**7.2.2 Host derivation takes no model either.** `Transform` carries `strain`, `antibiotic` and
`temperature` and `Retransform` adds `method` and `host` (`src/C6-Operations.js`). What a model
is needed for is the host that is named nowhere.

### 7.3 L2

    resolve(name, {kind, tables}) -> {found, term, candidates}
    satisfies(fact, scopeId, {tables, asOf}) -> {holds, how} | {unknown, why}
    within(termId, scopeId, {tables, asOf}) -> {holds, source} | {unknown}

**7.3.1 `satisfies` has three answers, not two.** Holds, does not hold, and cannot tell. The
third is what feeds `assessment.open`, and collapsing it into "does not hold" is how a module
like this quietly clears work it never examined.

### 7.4 L3

    determine(facts, ruleset, {tables, asOf}) -> [biosafety.determination]
    compare(facts, a, b, {tables, asOf}) -> {onlyA, onlyB, changed, same}
    covers(facts, authorization, {tables, asOf}) -> [{fact, state, rule}]
    upcoming(facts, rulesets, {tables, from, to}) -> [{date, determination}]

**7.4.1 `determine` is pure** (§ 9.1).

**7.4.2 `compare` runs the same facts through both rulesets** and diffs the determinations. It
never diffs the rule tables, which would answer a different question.

**7.4.3 `compare` also takes two dates against one ruleset**, because with `nass-2026` the thing
that changes is the date and not the policy (§ 8.2).

**7.4.4 `upcoming` is the one function whose output is about the future** and it exists because a
lab's real question in December 2026 is what binds it in July 2027.

### 7.5 L4

    report(assessment, {format, complete}) -> document
    tables(assessment) -> {facts, determinations, concerns, open}   as TSV

**7.5.1 The tabular form is the primary output and the prose is secondary.** `tables` runs with
no model. `report` with no `complete` produces the tables with headings and no narrative, and
that is a complete product.

**7.5.2 The rule tables print through `bin/c6-rules`**, which already exists and already prints
this repository's domain logic as when, then and why, for JCA's stated reason that reading the
source costs an hour of filtering syntax out of the reasoning. A second reviewable format would
be a second thing to trust.

### 7.6 Detectors

    detect(sequence, {annotation, references}) -> {facts, inconclusive}

Detectors are code, named individually in § 12, and each emits `design-pattern` facts with the
components it found.

### 7.7 The agents

| brief | reads | emits facts of kind |
|---|---|---|
| `agents` | protocols, notes, CF, characterization file | organism, cell-line, virus, animal |
| `nucleic-acids` | sequences, annotation, part names | nucleic-acid, function-class |
| `materials` | protocols, labsheets | material, toxin, quantity |
| `effects` | aims, protocols, the experiment's own description | experimental-effect |
| `practices-gap` | what `derivePractices` could not classify | practice |
| `review` | the finished assessment | objections only (§ 1.4) |

**7.7.1 Each brief's output is validated against its contract before any fact is accepted.** A
reducer returning prose, a conclusion, or a term that does not resolve has its output rejected
with a named error, not repaired.

**7.7.2 The `effects` brief is the highest-stakes reduction in the module** and gets the most
conservative contract: it emits a fact that an outcome is *engaged by the stated aims*, with the
quote that engaged it, and nothing else. It does not assess likelihood, which is § 13.2's
boundary.

## 8. Time

**New with biosecurity, and not optional.** Three of the seven rulesets in § 3 changed status in
the eighteen months before this was written, and one of them has obligations that do not bind
until July and October 2027.

**8.1 Three dates, kept apart.** The date the work happens, the date the analysis is run, and the
date the rule binds from. Every determination records the `as_of` it was evaluated for.

**8.2 A rule may be in force and not yet operative.** `dgof-2026` is in force and its review body
had not been established when this was written; `nass-2026` is in force with procurement duties
dated 2027-07-13 and 2027-10-11. Both states are real and the module distinguishes them, because
"this binds you" and "this will bind you in seven months" are different answers.

**8.3 A suspension is a rule, not an absence.** EO 14292 section 3(b)'s suspension of federally
funded potential DGOF research remains in effect until implementation guidance issues. A module
that reported such work as merely needing review would be wrong in the dangerous direction.

**8.4 Default `asOf` is the date the analysis runs, and it is always printed.**

Enforced by: a test over `nass-2026` asserting the procurement duty is absent for an `asOf` in
2026 and present for one in 2028.

## 9. Determinism and purity

**9.1 `determine`, `compare`, `covers`, `upcoming`, `satisfies`, `within` and `tables` are pure
functions of their arguments.** No clock, no network, no filesystem beyond the tables passed in,
no model, no randomness. The clock in particular: `asOf` is an argument, never `Date.now()`
read inside, or the same analysis stops reproducing the day a rule's date passes.

Enforced by: a test running each twice in separate processes over identical inputs and comparing
output bytes, and one that evaluates a dated rule on both sides of its effective date.

**9.2 The tables are loaded once, by the caller, and passed in.**

**9.3 Reduction is not reproducible and says so.** Every fact carries the model and run that
produced it. The module never claims a reduction is repeatable; it claims the determination over
a given set of facts, ruleset and date is.

## 10. Provenance and the manifest

**10.1 Every assessment writes a manifest**, in the shape `settings.json` already takes in the
gel and plate toolkits: table paths and sha256, ruleset ids with their versions, retrieval dates
and source sha256, brief ids and versions, model identifier and parameters per brief, C6's git
commit and whether `src/biosafety` was dirty, each input file's sha256, the `asOf` date, and
timestamps.

**10.2 A conclusion reported without its manifest cannot answer "how was this produced", and the
report format has no mode that omits it.**

**10.3 Provenance artifacts use `provenance.schema`**, which already exists here.

## 11. Absence, staleness and the honest negative

**11.1 Five states are distinct everywhere and never render alike:** determined; determined to be
exempt; could not determine; not examined; and screened against a reference set that was absent.

**11.2 A table that could not be read is named, never skipped.** An unreadable ruleset produces a
refusal, not an assessment missing its conclusions.

**11.3 A clean biosecurity screen is a weak statement and is worded as one.** The output is "no
pattern in the tables available to this run matched", with the tables and their dates named. The
module has no vocabulary for safe, clear or cleared.

Enforced by: a lexical test over the renderers that those words do not appear in any output
describing a negative result.

**11.4 A stale table is reported with its age.** `fsap`'s exclusion list has no change log, and
the regimes in § 3 moved three times in eighteen months. Every assessment prints each table's
retrieval date, and a table older than its ruleset's declared review interval is flagged in the
assessment, not only in the manifest.

**11.5 Fail closed.** No answer, a refusal, a corrupt table, a missing reference set or an
unreachable model all mean no determination is emitted, never that work is cleared.

## 12. The detectors

**Detectors are code that recognises a pattern in a construct.** They are the only part of L0
that produces `design-pattern` facts, and they exist because § 6.6.3's warning must fire from the
design itself.

### 12.1 The gene drive detector

**12.1.1 It reports components, not a verdict.** The regulatory definition is functional: a gene
drive is *"a technology whereby a particular heritable element biases inheritance in its favor"*
(NIH Guidelines I-E-7). Nothing in a sequence settles that. So the detector emits what it found
and where, and a rule turns the combination into a concern.

The components, each its own fact: a nuclease coding sequence and which family; a guide RNA and
its spacer; homology arms and what they match; a germline or tissue-restricted promoter; and the
topology question, whether the guide's target site lies within the region the homology arms
delimit, which is what makes an element copy itself onto the homologous chromosome.

**12.1.2 The spacer is found through the scaffold.** `MIN_TOLERANT_LENGTH` in
`src/verbs/tolerant.js` is 20 and a spacer is 20, so the existing tolerant matcher cannot find
one directly. The sgRNA scaffold is long and highly conserved: match it, and take the 20 bases
immediately 5 prime of it as the spacer.

**12.1.3 The topology test needs the target locus, and says so when it does not have it.** Where
no genome is available, the detector reports the components present and records that it could not
confirm the copying topology. That is `satisfies`'s third answer (§ 7.3.1) in its most consequential
use.

**12.1.4 An autonomous drive and a split drive are different findings.** A construct carrying the
nuclease and the guide at the drive locus is autonomous; one whose nuclease is elsewhere is split,
which is a deliberate containment measure. Reporting them identically would punish the safer
design and teach the user to ignore the detector.

**12.1.5 What the concern says.** Under `nih-2025`: gene drive modified organisms are handled at
BL2, BL2-N or BL2-P minimum (Section III-D-8), gene drive modified animals may not be handled at
BL1-N, the institution must appoint a Biological Safety Officer who is an IBC member, the IBC
needs ecological or environmental risk expertise, and NIH OSP approval is required to go below
the minimum. Under `nih-draft-2026` the same regime carries forward, re-homed into Sections IV-2,
III-B and V. The Guidelines address contained research only; field release is not within them.

Enforced by: a corpus of constructs with hand-written expected component tables, including a
split drive, a nuclease with no guide, and a guide with no homology arms.

### 12.2 Sequence of concern screening

**12.2.1 The definition is the policy's, stored verbatim.** NSTM-6: a nucleotide sequence 50
pairs or more in length that is a best match to a sequence derived from or encoding a Biological
Select Agent or Toxin or a Commerce Control List item, except where the sequence is also found in
organisms that are not regulated, or a sequence that otherwise contributes to pathogenicity or
toxicity, biological weapons agents, or drug resistance.

**12.2.2 The exception is as important as the rule, and drug resistance is why.** The 2026
definition added drug resistance. A screen without the "also found in unregulated organisms"
carve-out flags the ampicillin resistance marker on every plasmid in every teaching lab, and a
detector that cries wolf on `bla` is worse than none.

**12.2.3 C6 does not ship the reference set, and absence is reported as not screened.** The
screen needs a database of regulated-agent sequences and an exclusion database of unregulated
occurrences. This repository ships neither. The function exists, declares the reference set as a
dependency, and where it is absent writes `not_screened` with the reason. It never returns a
negative result it did not compute.

**12.2.4 The harvested feature library is not a reference set for this.**
`src/models/features/library.js` aggregates features from this lab's own annotated sequences,
which is right for annotating this lab's work and useless for screening a sequence the lab has
never seen. Using it here would produce a screen that passes everything unfamiliar, which is
precisely the input audience 4 sends.

**12.2.5 The module screens to inform the user, and makes no claim of adherence.** Screening to
the policy's standard is a duty of suppliers and NIST-verified screeners (§ 3.6). An output that
implied adherence would be a false statement about a federal policy.

## 13. What the module refuses to determine

**New with biosecurity, and the most important section in the spec.**

**13.1 It does not determine that research is dangerous gain-of-function.** `dgof-2026`'s test is
whether work *"seeks, achieves, or has a substantial risk of achieving"* an outcome, together
with significant negative societal consequences. Those are expert judgements reserved to a PI's
attestation, an Institutional Review Entity and a government-wide review body, with a prohibition
and five years of funding ineligibility behind them. No table decides it and this module will not
appear to.

**13.2 What it does instead is say which question is engaged.** It emits an `attestation` effect:
these aims engage outcome 3 on their face, here is the quote that engaged it, here is who must
attest and to what, here is the 24 hour notification duty if the answer turns out to be yes, and
here is the fact that potential DGOF work remains suspended. That is genuinely useful and it is
not a verdict.

**13.3 It does not determine export control status.** EAR and ITAR are named as a `referral`.

**13.4 It does not determine select agent registration status for an entity.** It determines that
a named agent is on the list as of a date, and that an exclusion does or does not apply. Whether
a particular laboratory is registered is a fact about that laboratory.

**13.5 Where a regime reserves a determination to a person, the module's output names the person
and the duty, never the answer.**

Enforced by: a lexical and structural test that no rule in any shipped table has
`effect.kind = prohibition` with `ruleset = dgof-2026` fired from reduction facts alone, and that
the DGOF path emits only `attestation` and `referral`.

## 14. The data tables

Stored under `data/biosafety/`, one file per table, in a format a person can diff and review.

| table | rows | state |
|---|---|---|
| `terms` | § 6.1 | to build |
| `within` | § 6.2.2 edges | to build; expert review |
| `scopes` | § 6.2 | to build; expert review |
| `agents-bmbl` | BMBL agent summary facts | transcription |
| `rules/nih-2025` | § 6.4 | expert review, the main artifact |
| `rules/nih-draft-2026` | § 6.4, status draft | expert review |
| `rules/dgof-2026` | the four scope rows, seven outcomes, machinery and dates | § 13 constrains it |
| `rules/fsap` | list membership, exclusions, thresholds | **must be read by hand** |
| `rules/nass-2026` | duties with their dates | § 8 |
| `hosts` | host token to organism term | bridge, `biosafety.host`, lab review |
| `practice-of` | protocol module to practice terms | bridge, 33 rows, lab review |
| `feature-of` | library feature to term or scope | bridge, raises only, never clears |

**14.0 There is no `risk-groups` table, and there was one in the first draft.** A risk group is
not a property of an organism; it is what Appendix B says about it, as of a date. So
`scope:risk-group-2` is a scope with `basis: explicit` whose `source` is Appendix B with its
retrieval date, and rules such as III-D-1 are written over the scope. See
`docs/BIOSAFETY-ONTOLOGY.md` § 2.2 and § 6.5.2.

Enforced by: `test/biosafety-schemas.test.js`, which refuses a `risk_group`, `bsl`,
`containment`, `severity` or `is_select_agent` field on `biosafety.term`, `biosafety.scope` or
`biosafety.within`.

**14.0.1 The last three rows are the bridges**, and they are the unification of this module with
the construction and characterization file domains that JCA asked for. Each is a hand written,
row by row reviewable table, each carries its evidence, and none has a default.
`docs/BIOSAFETY-ONTOLOGY.md` § 5.

**14.1 Every table row carries its source**, and the table's own test fails on a row without one.

**14.2 Three parts of `rules/fsap` could not be retrieved by automated means and must be read by
a person**: the numeric toxin threshold table in 42 CFR 73.3(d)(7), the five excluded attenuated
strain sub-pages on the program's website, and confirmation of whether any exclusion changed
during 2025 and 2026. This is recorded here rather than left as a gap somebody discovers later.

**14.3 A table's row count and retrieval date are asserted by a test**, so that a table silently
emptied by a failed build fails loudly instead of clearing everything it was meant to catch.

## 15. Handling

**15.1 The module has no outbound path.** It returns an assessment to its caller. It does not
notify, report, escalate or transmit, to anybody, ever, including on a concern or a sequence of
concern hit. The duty to report belongs to people and institutions, and a tool that reported on
its user's behalf would be both wrong about the duty and a reason not to use it.

Enforced by: no network client anywhere in `src/biosafety/`, asserted by a test.

**15.2 It keeps no registry of what it was asked.** The assessment goes to the caller; the
module writes no query log of its own. What a mounting installation retains is that
installation's decision and its disclosure to its users.

**15.3 A biosecurity finding is sensitive material.** Where an installation renders one, the
scope rule in that installation's own instructions governs who may see it. C6 states the
property and holds no policy, because it holds no instances.

## 16. Views

**16.1 The primary rendering is a table a reviewer reads in order:** concerns, then facts, then
rules fired, then determinations, then the open and not-screened lists. Concerns come first
because § 6.6.3 says they are never buried.

**16.2 Each view is a `view` record** so that `c11 show` draws an assessment without a caller
knowing which view to pick, as `dna.view` already works.

## 17. Build order

| phase | what | gate |
|---|---|---|
| 1 | schemas § 6, as sharables with examples | a hand-written assessment validates |
| 2 | L2 tables and `resolve` / `within` / `satisfies` | the K-12 and CFT073 pair is right |
| 3 | `determine` plus a small `nih-2025` subset, with `asOf` | hand-written facts give hand-checked determinations on both sides of a date |
| 4 | the gene drive detector | the construct corpus of § 12.1.5 |
| 5 | L0 `characterizeSequence`, annotation and detectors, no reference set | audience 4's door answers with an honest not-screened list |
| 6 | the briefs and `reduce` | the fixture corpus |
| 7 | the full `nih-2025` table | expert review |
| 8 | `fsap` membership and exclusions | the hand-read tables of § 14.2 |
| 9 | `dgof-2026` as attestation and referral only | § 13's test passes |
| 10 | `nass-2026` and `upcoming` | the 2027 dates render as future duties |
| 11 | `nih-draft-2026` and `compare` | a real experiment's differences are explicable |
| 12 | `covers` and an authorization as a ruleset | B144's BUA, if it can be read |

**17.1 The gene drive detector is phase 4, before reduction.** It is the thing JCA asked for by
name, it depends on nothing above L0, and it is the clearest demonstration that the architecture
works: a warning that fires from a construct with no experiment around it.

**17.2 The ground truth corpus precedes phase 7.** Experiments with determinations written by
hand by somebody qualified, held as `test/gels/MANIFEST.tsv` holds the gel corpus. Until it
exists nothing here is trustworthy and the module says so in its own output.

**17.3 The QC rig is built inside phase 2, not after phase 7.** Who checks the rows, and how
that is kept to an amount of one person's time that exists, is `docs/BIOSAFETY-BUILD.md`. A
review process bolted on at the end is one that never starts.

## 18. Out of scope

**18.1 Field release and environmental release.** The Guidelines address contained research only,
and EPA, FDA and USDA jurisdiction over released organisms is a separate regime this module does
not model.

**18.2 Chemical, radiological and physical hazard.**

**18.3 Training, authorization currency and personnel.** That is the personnel world's and it
already does it.

**18.4 Institutional compliance administration.** Assurances, registrations, minutes and incident
reporting are an institution's systems.

**18.5 It does not replace an IBC, an IRE, a BSO or a review body** (§ 2.2).

## 19. Clauses with NOTHING under them

- **§ 4.5**, that a generated summary introduces no claim beyond its citations: partially
  enforceable only. Mitigated by the tables being primary and the prose optional (§ 7.5.1).
- **That the coded rules are a correct reading of their sources.** Nothing can enforce this. It is
  what `quoted` and expert review are for.
- **That the gene drive detector finds every drive architecture.** It is specified against homing
  drives. Toxin-antidote systems, X-shredders and Y-linked editors are not covered, and a
  detector that implied completeness would be worse than one that names its limits.
- **That a table transcribed from a regulation is transcribed correctly.** Row counts and sources
  are checkable; the content is not, short of a second transcription.
- **That the term vocabulary is adequate.** Measured by how often `resolution` returns not-found
  over the corpus, which is a metric and not an enforcer.
- **That a reviewer actually reads the tables.** Out of scope for code.

## 20. Open, for JCA

1. **Hand coding versus extraction of the rule tables.** Extraction with a reviewed diff is the
   only approach that scales; it needs its own review pass to be trustworthy.
2. **External identifiers: carry them or not.** `docs/ONTOLOGY.md` rejected SBOL's ontology URIs
   as too expensive per record. The argument for carrying them here is that the reader is an
   auditor who must confirm that CFT073 means what they think.
3. **Where the rule tables live:** in C6 beside the code, or in a world of their own. They are
   data, they are large, other labs would want them, and they go stale on somebody else's
   schedule.
4. **Who writes the ground truth corpus**, and over which experiments.
5. **Whether `nih-draft-2026` is built at all** before a final policy publishes.
6. **How far the sequence of concern screen goes.** Implementing the mechanism without a
   reference set is honest and limited. Obtaining or building a reference set is a project with
   its own considerations, and it is a decision rather than a task.
