# The biosafety module

**OPEN. This is a proposal, not a decision.** Written 2026-12-16 from JCA's statement of what it
is for (chat, 2026-12-15 and 2026-12-16), so that the shape has one home and is argued with
before any of it is built. Nothing described here exists yet.

## Who it is for, which is what sets the shape

JCA, 2026-12-16, four audiences and not one:

1. **A PI writing a BUA.** Input is a body of planned work; output is the enumeration a BUA form
   asks for: agents, hosts and vectors, containment, practices.
2. **A reviewer wanting an orthogonal analysis of a BUA.** Input is somebody else's filled BUA;
   output is an independent determination and the places the two disagree. This is the audience
   that makes the whole thing worth building, and it is the one that forbids a narrative answer:
   a reviewer cannot audit a paragraph.
3. **A researcher assessing risk in their own experiment.** Input is an Experiment as this
   repository already defines it. This is the only audience whose input is already a typed object
   here.
4. **Law enforcement assessing an unknown DNA sequence.** Input is a sequence and nothing else:
   no experiment, no host, no practices, no person to ask.

**Audience 4 is the one that dictates the architecture.** It gets no Experiment, so the part of
the analysis that reads sequence and names what is in it has to stand alone, take a bare
sequence, and produce the same rows it would have produced inside a full analysis. If that part
is written as a phase of an experiment walker it cannot serve audience 4 at all, and bolting on a
second path later gives two code paths that drift and two answers to the same question.

**So: the sequence-level characterizer is the bottom layer and has no knowledge of experiments.**
Everything else is layered on top of it.

**Scope is genetic engineering**, JCA 2026-12-16: human, yeast, bacteria, plant, synthetic
biology. Not a general biohazard system. It does not manage a bat aviary, and it should refuse
rather than guess when handed work of a kind it was not built for.

## The governing idea: where judgement stops

JCA, 2026-12-16: *"At some level you reduce the experiment to enumerated datastructures, not
freeform. The process of turning the abstract experiment into those datastructures is not
deterministic, many aspects of that would involve an llm. However, in the end you get some formal
ontological way of describing the experiment, and the rest is strictly logical after that."*

That is one line through the middle of the module, and everything else follows from where it
falls:

    REDUCTION          an LLM, reading freeform material, emitting enumerated rows.
                       Non-deterministic. Every row carries where it came from and
                       how sure the agent was.
    ------------------ the line. Below it, nothing is inferred.
    DETERMINATION      code, joining fact rows to rule rows. Deterministic, total,
                       and it cites. The same facts always give the same answer.

**The determination is never the model's**, which is the same rule as `skills/gel-image-analysis`
(*"THE SIZE IS THE ALGORITHM'S"*) and for the same reason: a number produced by a model reading a
picture has no settings behind it and cannot be reproduced, and neither can a containment level
produced by a model reading a protocol. A model may propose that a row is wrong. It may not write
a different answer into it, and there must be no interface that lets it.

**What the LLM is genuinely needed for** is not classification. It is reading: a methods
paragraph, a protocol written by a student, a grant aim, a plasmid note, and turning those into
"this experiment moves a gene from Species X into Host Y and the work includes aerosol-generating
step Z". That is the hard part and the part no table can do.

**What it must not be used for** is the lookup. Whether *E. coli* CFT073 is Risk Group 2 is a
fact in a published table, not a judgement, and a model recalling it is confabulation with good
odds. Every classification comes from a stored table row with its citation, and a term that is
not in a table is reported as not found, never guessed. Absence is not zero: *"could not
classify"* and *"classified as harmless"* must never render the same.

## The input: an Experiment, and three other doors

The formal input is an **Experiment** (`experiment.schema`). But the module takes four kinds of
request and three of them are not a whole experiment:

| door | input | who |
|---|---|---|
| `biosafety.experiment` | an Experiment | researcher, PI |
| `biosafety.sequence` | one DNA sequence, nothing else | law enforcement, screening |
| `biosafety.scope` | an Experiment plus a BUA | PI, reviewer: is this work within that authorization |
| `biosafety.compare` | an Experiment plus two rule sets | anybody asking what a policy change does to them |

**The BUA scope check is a real capability and not a footnote.** It is the question a PI actually
has day to day: not "what containment does this need" but "do I already have authorization for
this, or do I have to amend". It is the same machinery pointed at a different rule table: a BUA
is a scope expressed in the same terms the determination uses, and "within scope" is the same
falls-within test described below. It is worth building second, right after the experiment door.

## What is derivable and what must be authored

JCA, 2026-12-16: *"The experiment itself has CF and characterization files, which is essentially
protocols. 'practice' and 'host' aren't per se part of that, but are implicit from it."*

That is right and it is worth being precise about how implicit, because the derivation is what
makes this cheap to use and the gaps are where it will be wrong.

**Already in the files, needing no author:**

- **Host and method.** `Transform` carries `strain`, `antibiotic` and `temperature`
  (`src/C6-Operations.js`, `nonDna`), and `Retransform` adds `method`. So
  `Retransform pBET8 host=L.lactis antibiotic=Erm temp=30 method=electroporation` states the host
  organism, and the CF's `transform` steps state the cloning host.
- **Vector and insert.** The construction file's product is a sequence this repository can
  simulate and annotate, so the vector backbone, its origin, its markers and its features are
  readable rather than asserted.
- **Practices.** Every operation already names a protocol, and `src/labplanner/protocols/modules/`
  holds 33 of them in prose. `lactis_electroporation`, `tss_comp_cells`,
  `plate_reader_fluorescence`, `colony_count`, `analytical_gel` and the rest are the practice
  list, already written and already attached to the work that uses them. A practice ontology here
  is largely a classification laid over a library that exists, not a new vocabulary.
- **Scale and containment-relevant parameters.** Culture volumes, vessel types and well counts
  are in the labplanner's own plan (`vessels.js`, `planDilutions.js`).

**Not in the files, and must be authored or asked for:**

- **The source organism of an insert.** A sequence does not say what it came from. Sometimes it
  can be recovered by homology, sometimes the construction file's part names carry it, often
  neither. This is the single largest authored input and it is the one the determination most
  depends on.
- **What a gene does.** Toxin, oncogene, virulence factor, resistance marker, reporter. Partly
  derivable from annotation, never fully.
- **Human and vertebrate material.** Cell lines, primary cells, tissue, animals. Nothing in a CF
  mentions them.
- **Viral vectors and their packaging.** Replication competence, integration, pseudotyping,
  tropism. Some is in the sequence; the packaging system usually is not.

**So the module asks, and the asking is part of the output.** Every analysis ends with the list
of what it could not determine and what it needs. An analysis that quietly assumes an insert is
harmless because nobody said otherwise is the exact failure this is being built to prevent.

## Everything is a table, and every row carries its provenance

Three kinds of table, and the whole audit story is that a reviewer reads them in order.

**FACTS: what this experiment involves.** One row per asserted fact.

| column | what it holds |
|---|---|
| `subject` | the thing, as named in the source material |
| `term` | the ontology term it was coded to |
| `term_id` | the external identifier: NCBI Taxonomy, Cellosaurus, UniProt, ChEBI |
| `kind` | agent, nucleic acid, host, vector, animal, cell line, toxin, practice |
| `source` | file and line, or the sentence it was read from |
| `by` | which agent coded it, at which commit, with which prompt |
| `confidence` | the agent's own, declared, never used as a filter |

**RULES: the policy, stored as data.** One row per rule, and the rule table is the thing an
expert reviews.

| column | what it holds |
|---|---|
| `rule_id` | stable, so a determination can cite it forever |
| `ruleset` | `nih-guidelines-2025`, `bmbl-6`, `nih-draft-2026`, `bua:R233` |
| `citation` | the exact section: Section III-D-1, Appendix C-II, BMBL Section VIII agent summary |
| `scope` | the class of fact it applies to, in the same terms the facts use |
| `condition` | the test, written so a person can read it |
| `effect` | containment level, oversight category, or a required practice |
| `quoted` | the source's own words for the condition, so the coding can be checked |

**DETERMINATIONS: the join, and nothing but the join.** One row per conclusion.

| column | what it holds |
|---|---|
| `conclusion` | BSL-2, IBC review required, exempt under Appendix C |
| `rule` | the `rule_id` |
| `facts` | the fact rows it fired on |
| `ruleset` | which policy produced it |

A determination with no facts listed, or no rule, is a defect and the code should refuse to emit
it. That refusal is what makes "every aspect has provenance" an enforced property rather than a
sentence in a document.

## The agents, which are the phases

Each is its own brief, its own output table, and its own test corpus. They do not share a
conversation; each reads a defined input and writes defined rows. That is what makes them
reviewable one at a time.

1. **Inventory** (code, no model). Walk the Experiment: construction files, characterization
   file, labsheets, protocols, sequences. Emit every entity and every operation with its source.
   Deterministic, and it is what the model phases are handed.
2. **Agent coding** (model). Hosts, source organisms, cell lines, viruses, animals, to terms with
   external ids. Refuses rather than guesses when the term is not resolvable; its uncertainty is
   a row, not a hedge in prose.
3. **Nucleic acid coding** (annotation first, then model). What each insert is, what it does,
   where it came from. This is the layer that must stand alone for audience 4.
4. **Practice coding** (mostly code). Each operation to its protocol, each protocol to practice
   terms: aerosol generation, sharps, centrifugation, animal handling, culture volume, agent
   concentration. Because the protocol library is finite and written, this is a classification of
   33 documents done once and reviewed, not an inference made per experiment.
5. **Determination** (code only). Joins facts to rules. Runs once per rule set.
6. **Difference** (code only). The same facts through two rule sets, reported row by row.
7. **Report** (code, with a model writing only the prose summary over finished rows). Every
   sentence in the summary names the determination rows behind it.

**The review agent reads the finished tables and files objections.** It cannot edit a
determination, the way `gel.tune` has no subcommand that takes a size.

## Scopes, abstract and specific

The module must express *"any fluorescent reporter"*, *"human cell lines"* and *"E. coli
CFT073"* in one system. Three facts about how:

**Rules are written at the level the policy writes them at.** The NIH Guidelines say things about
*"Risk Group 2 agents"* and about *"Escherichia coli K-12 host-vector systems"*. Those are
different levels and both are real, so the rule table stores whatever level its citation used and
never normalizes it.

**Falls-within is a table, not an algorithm.** CFT073 falls within *E. coli*; *E. coli* K-12 does
not fall within the pathogenic *E. coli* that Risk Group 2 names, and that distinction is the
whole of Appendix C's exemption. Each link is a row with its own source, because a taxonomy
walker would get this exactly wrong: the rules act below species level, and the species tree says
CFT073 and K-12 are the same thing.

**Functional classes come from sequence, not taxonomy.** *"Any fluorescent reporter"* is not a
clade. It is a set of sequence features, which is already how `c11 find` matches
(`features=bla,CA998`). So a functional scope is defined by the features that satisfy it, and the
fact row says which feature matched.

## The two rule sets, and what the proposed changes actually are

JCA asked for the current NIH Guidelines, the BMBL, and the proposed changes.

**The proposed change is not an amendment to the Guidelines.** NOT-OD-26-112 (released
2026-08-19, comments closed 2026-10-19) is a Request for Comment on a **draft NIH Biosafety
Policy for Research Involving Biohazards** which, when finalized, *supersedes* the NIH Guidelines
entirely. It is a replacement, not a diff, and it is still a draft.

That is good news for this design and bad news for anybody who assumed a clause-by-clause
comparison. It means:

- **The draft is a second complete rule set, not a patch**, and `nih-draft-2026` sits beside
  `nih-guidelines-2025` as a peer. The architecture already wanted that.
- **The difference is computed, not transcribed.** Run the same facts through both and report
  where the conclusions differ. That is the only honest way to answer "what would this do to my
  lab", and it is a capability no PI currently has.
- **The structural changes matter more than any single threshold.** Scope moves from recombinant
  and synthetic nucleic acids to all biohazards. Oversight becomes three categories (NIH plus IBC
  before start, IBC before start, delegable). Risk Groups may stop being the baseline in favour
  of BMBL Biosafety Levels, which the RFI asks about explicitly. Wild-type RG1 work drops out of
  scope. Institutional Biosafety Assurance through the AOR becomes a precondition for starting.
- **It is a draft under comment and must be labelled as one everywhere it appears.** A
  determination under `nih-draft-2026` is a forecast. Rendering it beside a current-policy
  determination without that label would be the most damaging thing this module could do.

**The BMBL is a different kind of source and should be stored as one.** The Guidelines are rules;
the BMBL is agent summary statements plus practice descriptions. Its agent summaries are facts
about agents (natural route of infection, laboratory-acquired infection history, recommended
containment) and its practice sections are the content of practice terms. Storing it as if it
were a rule table would flatten that difference and lose the part that is most useful.

## What is not decided

- **Whether the stored rule tables are hand coded from the source documents or extracted.** Hand
  coding is slow and auditable. Extraction is fast and needs its own review pass. The scale
  argues for extraction with a human-reviewed diff, but that is JCA's call.
- **The term sources.** NCBI Taxonomy and Cellosaurus are the obvious ones. Whether to carry
  identifiers at all, given that `docs/ONTOLOGY.md` rejected SBOL's ontology URIs as too
  expensive per record, is a real question. The argument for carrying them here is that the
  reader is an auditor who must confirm that CFT073 means what they think, which is not the case
  for a PL writing down what they made.
- **Where the rule tables live.** They are data, not capability, and they are large. In C6 beside
  the code, or a world of their own that C6 mounts.
- **The ground truth corpus.** Nothing is trustworthy until it has one. The proposal is a set of
  experiments with determinations written by hand by somebody qualified, held the way the gel
  corpus holds `test/gels/MANIFEST.tsv`, with the module's output compared against them.

## What would enforce the claims here

Named now, because a rule with nothing under it is visible and a rule that merely sounds enforced
is not.

- **Every determination cites.** A test that emits a determination with an empty `facts` or no
  `rule` and expects a refusal.
- **No model writes a conclusion.** A test that the determination path takes no model input, in
  the shape of `test/gel/test_gel_toolkit.py` refusing a size.
- **Not found is not harmless.** A test with a term absent from every table, asserting the output
  reports it unresolved and does not render it as cleared.
- **Every rule row has a citation and the source's own words.** A table-level test.
- **A draft determination says it is a draft.** A rendering test.

Nothing yet enforces that the coded rules are a correct reading of the source documents. That is
what expert review is for, and it is why the rule table is written to be read.

**The specification is `docs/BIOSAFETY-SPEC.md`.** This note argues for the shape; that file is
what the code is built against, and where the two disagree the spec wins.
