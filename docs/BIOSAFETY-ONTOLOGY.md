# The biosafety ontology

**Status: OPEN. A proposal, not a decision.** It is the vocabulary half of
`docs/BIOSAFETY-SPEC.md`: that document says what the module computes, this one says what the
words mean and where they come from. Written 2026-12-17.

**The question it answers** is the last one left open from JCA's first instruction: *"it relates
to construction and characterization files in terms of agents and practices, so we should also be
figuring out how to unify those domains."* The answer is § 5, and it is three tables.

---

## 1. The one claim

**The biosafety vocabulary is not a fifth tier of the C6 ontology. It is a reference vocabulary
that the existing tiers resolve into, across three named bridges.**

`docs/ONTOLOGY.md` describes human work in four tiers plus tier 0, in this lab's own words,
on purpose: *"these abstractions describe human work. A person at a bench, a tube in a box, a
page they carry."* The biosafety terms are not that. They are the words regulations use, chosen
by other people for other reasons, and several of them cut across every tier at once.

So they are not merged. A Polynucleotide is not a biosafety term; a fact *about* a
Polynucleotide cites one. A Protocol is not a practice term; a stored edge maps it to several.
This is the same conclusion the SBOL appendix reached for the same reason, and it is worth
saying out loud rather than rediscovering: *"there is no reason to force alignment where it isn't
naturally aligned."*

**What that buys.** The four tiers stay readable by the people who write construction files.
The regulatory vocabulary stays faithful to its sources, including where its sources disagree
with each other. And the join between them is a table a biosafety officer can read a row at a
time and object to, which is the whole point of the module.

---

## 2. What a term is, and what it is not

A **term** names a kind of thing a rule can be written about.

**2.1 A term is not an instance.** Four tubes of pBET8 in `cheese_temp` C1 to F1 are one
Polynucleotide and four Samples (`ONTOLOGY.md` § 2) and *zero* terms. The term in play is
whatever the insert's source organism is, and it would be the same term if there were no tubes
at all. Audience 4 has no tubes: they have a sequence file and a question.

**2.2 A term carries no risk group, no containment level, and no list membership.**

This is the clause the rest of the design rests on, and it is the ontology's form of the gel
skill's rule. There is no `risk_group` field on `biosafety.term`. There is no
`is_select_agent`. There is no `bsl` and no `severity`.

Risk Group 2 is not a property of *E. coli* CFT073. It is what NIH Guidelines Appendix B says
about it, as of a date, and the determination that cites Appendix B is the only place that
sentence may be produced. Select agent status is not a property of an organism either: it is
what 42 CFR 73 lists, as amended, minus whatever exclusions were in force on the day asked
about.

Put the risk group on the term and three things break at once. The determination becomes
traceable to a term rather than to a citation, which is § 1 of the spec broken from underneath.
Two regimes that classify the same organism differently can no longer both be represented.
And `as_of` stops meaning anything, because a field has no date.

So **"is this a select agent?" is not a lookup. It is a determination against a ruleset at a
date, and its answer carries a citation or it is not produced.**

**2.3 A term never dies.** Retired vocabulary resolves to a term marked `superseded_by`
(spec § 6.1.2), because institutional documents written between 2024 and 2026 say "Category 1
DURC" and a reader needs to be told it is dead rather than told it is unknown.

**2.4 A term is judgeable from its own definition line.** One sentence, and a reviewer who
reads only that sentence can say whether a given thing is one. A definition that requires
reading the rules that use it is not a definition.

---

## 3. Id grammar

    <prefix>:<slug>

Lowercase ASCII, hyphen separated, **stable forever**. The slug is a mnemonic and carries no
meaning; renaming a term's `name` is free and its id never changes.

| prefix | kind | example |
|---|---|---|
| `org:` | organism | `org:ecoli-cft073` |
| `cell:` | cell-line | `cell:hek293t` |
| `vir:` | virus | `vir:aav2` |
| `ani:` | animal | `ani:mus-musculus` |
| `tox:` | toxin | `tox:ricin` |
| `na:` | nucleic-acid | `na:sgrna-scaffold-sp` |
| `fun:` | function-class | `fun:fluorescent-reporter` |
| `mat:` | material | `mat:human-primary-blood` |
| `pat:` | design-pattern | `pat:gene-drive` |
| `prac:` | practice | `prac:tissue-culture` |
| `eff:` | experimental-effect | `eff:enhance-transmissibility` |
| `scope:` | a scope (§ 4) | `scope:human-cell-lines` |

Rulesets take a bare slug: `nih-2025`, `bmbl-6`, `dgof-2026`, `fsap-2025`, `nstm-6`,
`nih-draft-2026`. A local authorization is `bua:<identifier>`. A rule is
`<ruleset>:<citation-slug>`, as the spec already has it: `nih-2025:III-D-8`.

**3.1 Why a prefix, when `kind` is a field.** So that a malformed reference is visible in a diff
and in a printed table, to a reader who is not running the code. A rule whose `applies_to` says
`prac:tissue-culture` where it meant an organism is a one-glance error in the prefix and an
invisible one in a `kind` field three files away. The redundancy is the feature; a mismatch
between prefix and `kind` is refused at load.

---

## 4. The three facets

The eleven kinds group into three facets, and the facet is not decoration: it changes what is
legal.

| facet | kinds | what they are |
|---|---|---|
| **AGENT** | organism, cell-line, virus, animal, toxin | things that can do harm by their own activity |
| **ARTIFACT** | nucleic-acid, function-class, material, design-pattern | things made or handled |
| **ACTIVITY** | practice, experimental-effect | what a person does, and what the work does to an agent |

**4.1 A scope has exactly one facet**, taken from its members, and an `expression` scope whose
operands disagree about their facet is refused at load rather than evaluated to nothing.

**4.2 Facet mismatch is refused, never answered false.** `satisfies(fact, scope)` given a
practice fact and an AGENT scope returns neither holds nor does-not-hold: it raises. A rule
written about human cell lines, tested against a pipetting fact, is a coding error *in the rule
table*, and "does not hold" would bury it in a column of plausible negatives. Fail closed.

**4.3 The facets are why there are six reduction briefs and not one** (spec § 7.7). The agent
that reads a protocol for practices and the agent that reads a sequence for function classes are
looking for different things with different failure modes, and a single brief that did both
would have one confidence number covering both.

---

## 5. The three bridges

**This is the unification.** Each bridge is a stored table, hand written, reviewed row by row.
None is computed, and none has a default.

### 5.1 Host: `biosafety.host`

    token      verbatim, as the file writes it: "L.lactis", "Mach1", "BL21(DE3)"
    term       the organism term it means, or null
    source     who decided, and from what
    reviewed   date, and by whom
    note       anything a later reader needs

**The bridge resolves a token to a term and stops there.** It says which organism the file
meant. It does not say what that organism is a kind of, and § 5.1.2 is why.

A construction file says `Transform host=Mach1`; a characterization file says
`Retransform host=L.lactis method=electroporation`. `C6-Operations.js` already carries `strain`
among its `nonDna` tokens, so the token is in hand and unparsed. This table parses it.

**The pattern already exists in the codebase, for another purpose.**
`src/labplanner/design/retransform.js` holds a `PROTOCOLS` table keyed on host, matched by
regex *"loosely on the strain string, because a file says `L.lactis`, `L. lactis` or
`L. lactis NZ9000` and all three mean the same species"*, and a host with no entry gets no
procedure rather than the nearest one.

**And it must not be reused, which is the interesting part.** That table collapses
`mach1|dh5|dh10|top10|bl21|jm109|xl1|stbl|neb5|neb10|e. coli` into one regex, because they all
take the same heat shock protocol. For biosafety they are not one thing: NIH Guidelines
Appendix C exempts *E. coli* K-12 host-vector systems specifically, and that union contains
strains of more than one lineage (BL21 is a B strain). An exemption applied to the wrong half of
that union is a wrong determination with a correct-looking citation, which is the worst output
this module can produce.

So the host table is strain by strain. One row per strain, resolving one token to one term.

**5.1.2 LINEAGE IS NOT A FIELD ON THIS ROW, and it was one until JCA asked how scopes work**
(2026-12-17: *"you refer to the 'k12' lineage, and all that is in it, so hb101, mg1655 etc. It
is an abstraction, but one upon which NIH has specifically defined rules about"*).

A `lineage: "K-12"` column was exactly the mistake § 2.2 forbids, committed one table over. It
is a classification that a regime has rules about, stored as a string, with no citation, no
date, and no way for two sources to disagree. Everything § 2.2 says about `risk_group` on a term
is true of `lineage` on a host row.

**K-12 is a scope.** `scope:ecoli-k12-derived`, and HB101, MG1655, DH5 alpha, MC1061 and the
rest are terms with stored `within` edges into it, each edge carrying the source that says so.
The strain genealogy question does not go away, but it moves to where it can be cited one strain
at a time and argued with one row at a time, which is where every other claim in this module
lives.

**And the Appendix C scope is not that scope.** Appendix C exempts K-12 **host-vector systems**,
which is a conjunction: a host in the K-12 scope *and* a vector meeting the section's own
conditions. So it is `basis: expression`, `all-of` over `scope:ecoli-k12-derived` and the vector
scope, and the distinction is load-bearing. A reader who collapsed the two would exempt a K-12
strain carrying anything at all.

**5.1.1 A token with no row is an open item and never a default.** The temptation is to let an
unrecognised host fall through to *E. coli* K-12, because it usually is. That is how an
assessment becomes wrong silently, and it is forbidden: the fact carries
`resolution: not-found` and the assessment carries the open item.

### 5.2 Practice: `biosafety.practice-of`

    protocol   module basename: "lactis_electroporation", or an Assay's protocol= token
    practices  [practice term ids]
    source     the lines of the protocol that imply each
    reviewed   date, and by whom

There are 33 modules in `src/labplanner/protocols/modules/`, from `analytical_gel.js` to
`zymo_small_fragment_cleanup.js`. Each maps to one or more practice terms, once, by hand.

**This is JCA's "implicit from it" made into a table.** *"'practice' and 'host' aren't per se
part of that, but are implicit from it."* Practices are derived from the protocols an experiment
runs, never declared by the experiment, because a declared practice list is a thing somebody
writes once and nobody updates, and the protocols are already the truth.

**5.2.1 The row is the unit of disagreement.** A biosafety officer who thinks
`picking_colonies_into_block` implies aerosol-generating work and we think it does not can argue
with one row and see every determination that changes. That is why the mapping is a table and
not a function.

**5.2.2 A protocol with no row is an open item**, same as 5.1.1.

**5.2.3 The gap is a separate job.** Practices an experiment involves that *no* protocol module
covers (shipping, waste, decontamination, animal handling, work outside this toolkit) are what
the `practices-gap` brief is for. A table of 33 rows that reported its own coverage as complete
would be worse than no table.

### 5.3 Feature: `biosafety.feature-of`

    feature    the name as `src/models/features/library.js` has it
    term       a term id, where the feature names a thing
    scope      a scope id, where the feature evidences a class
    source     the annotation it was harvested from
    reviewed   date, and by whom

**5.3.1 This bridge may raise a fact and may never clear one.** The feature library was
harvested from sequences this lab annotated. It knows what we have built. It is therefore
usable as evidence *for* a function class and worthless as evidence *against* one, and a
sequence with no library hit yields `not_screened`, never "no features of concern."

This is spec § 11.3's lexical rule reaching down into the bridge, and it matters most for
audience 4, whose input is by construction a sequence nobody here has annotated.

---

## 6. Scopes: the algebra

Four bases, as spec § 6.2. What this document adds:

**6.1 A scope is intensional in the table and extensional at evaluation.**
`scope:human-cell-lines` is written once; what satisfies it is decided per fact per `as_of` date
from stored `biosafety.within` edges. Nothing is expanded into a member list at load time,
because the member list has a date and the table does not.

**6.2 `basis: expression` nests to depth 4 and cycles are refused at load.** A cycle hangs the
determiner, and depth beyond 4 produces a class no reviewer can hold in their head, which fails
§ 2.4 one level up.

**6.3 A scope must be falsifiable.** There must exist at least one term in the term table that it
does not cover. "Any nucleic acid" is not a scope; it is a way of making a rule that cannot fail
to apply look grounded. This is the same failure `test/schema-index.test.js` already names one
layer down: *"a rule that cannot fail."*

Enforced by: a test over the seed vocabulary that every scope excludes something, with a written
reason required for any exemption.

**6.4 Falls-within is a stored edge and never a tree walk** (spec § 6.2.2), and § 5.1 above is
the second independent reason, after the K-12 and CFT073 pair, that it has to be.

An edge whose child is a scope rather than a term is a statement about every member, and it
carries a quantifier in place of a true or false. That is § 7.5, and it is the row a universal is
proved with.

**6.5 `explicit` and `within` are not two ways to say the same thing**, and the rule for which
is which is the source.

A `basis: explicit` scope is a list that comes from **one source retrieved on one date**. NIH
Guidelines Appendix B's Risk Group 2 bacterial agents is exactly that: one section, one list,
one retrieval. Giving each entry its own edge row would repeat a single citation dozens of times
and invite dozens of copies to drift apart.

A `biosafety.within` edge is for a membership claim that carries **its own** source, its own
retrieval date, or a condition. The Appendix C exemption of K-12 host-vector systems is one.
Every select agent attenuated strain exclusion is one, because each lives on its own page and
each lapses if virulence is restored.

**So: one source for the whole list means `explicit`; a per-row source means an edge.**

**6.5.1 Edges override lists, and `holds: false` is how.** `satisfies` consults the scope's own
members and the stored edges, and an edge saying `holds: false` beats a list membership. That is
the mechanism by which an exemption written in one section takes something out of a class
defined in another, which is the shape of Appendix C against Appendix B and of every select
agent exclusion against the list it excludes from. Without it, exemptions would have to be
applied by editing the list, and the edit would lose the citation.

**6.5.2 Risk group is therefore a scope, not a table and not a field.** `scope:risk-group-2`
has `basis: explicit`, `source` is Appendix B with its retrieval date, and rules such as
III-D-1 are written over the scope. This replaces the standalone `risk-groups` table in spec
§ 14, which was an artifact of thinking of a risk group as a property of an organism, and
§ 2.2 above says why it is not.

---

**6.6 Who may define a scope, and who may say what is in one.** These are two different
operations and they have opposite answers. JCA, 2026-12-17: *"A user may define their own scopes
too, so how does that work?"*

Every scope and every edge carries an `authority`:

| authority | who | example |
|---|---|---|
| `regime` | a published ruleset owns it | NIH owns `scope:ecoli-k12-host-vector` |
| `institution` | a local authorization owns it | a BUA's own scope statements |
| `local` | somebody here wrote it | `scope:our-chassis-strains` |

**6.6.1 Defining is closed. Nobody redefines a scope they do not own.** A regime's scope record
is the regime's. A local record that changed what NIH means by K-12 host-vector systems would
produce a wrong determination carrying a correct-looking citation, and that is the failure this
whole design is arranged against.

**6.6.2 Asserting membership is open. Anyone may write a `within` edge into any scope,
including a regime's.** This is not a loophole, it is the only way the module can work. NIH
wrote "K-12 host-vector systems" and did not enumerate every derivative that would ever exist.
Your lab uses MC1061. Somebody has to say MC1061 is a K-12 derivative, and nobody at NIH is
going to. Refusing the edge makes the module useless; accepting it silently as NIH's own
statement makes it dangerous. So it is accepted, attributed, and carried through.

**6.6.3 A determination is only as strong as the weakest link in its chain.** Every
determination already records how each scope was satisfied. It also records the weakest
`authority` among the edges it travelled, and renders it: *"this exemption rests on a local
claim that MC1061 is a K-12 derivative, asserted by <who> on <date>."*

Not suppressed, not downgraded, not hidden behind a confidence number. Named. A reviewer
reading the output sees exactly which link is ours and which is NIH's, and an exemption is
where that matters most, because an exemption is the conclusion that makes obligations go away.

**6.6.4 Where two edges disagree, the stronger authority wins and the conflict is reported.**
`regime` beats `institution` beats `local`. Two edges of equal authority disagreeing is not
resolved by picking one: `satisfies` returns cannot-tell and the assessment carries it as an
open item with both sources named.

**6.6.5 A local scope may be used by a local rule and never substituted into a regime's rule.**
This is 6.6.1 stated from the rule side, and it is the clause that keeps the two uses of
user-defined scopes apart. There are three such uses and only the third is dangerous:

- **Asking a question.** *"Which of my experiments touch anything in `scope:our-bsl2-agents`?"*
  Read only. It produces no determination and needs no authority at all.
- **Writing a local rule.** A BUA's scope statements, or a lab's own standing practice. These
  are rules in a local ruleset, written about local scopes, and the machinery is the same one
  the regimes use (spec § 6.5.2).
- **Changing what a regime's rule covers.** Refused as a definition (6.6.1), allowed as an
  attributed membership edge (6.6.2), and visible in every conclusion that used it (6.6.3).

**6.7 `taxon-descendant` is removed as a basis**, and K-12 is why. Membership is stored edges
(6.4), so a basis meaning "everything beneath this in a tree" is either a walk of a taxonomy we
do not own, which 6.4 forbids, or a synonym for the edges we already have. And the relation that
actually decides the Appendix C case is not taxonomic at all: K-12 derivation is laboratory
genealogy, not descent in any published taxonomy, and no tree contains it. Nesting a scope inside
a scope is `basis: expression` with `any-of`, which needs no walk and shows the nesting as
records.

Put back on request, but it should be put back with a case, and the case should not be K-12.

## 7. Quantification: a scope in the subject

A scope can stand in two places, and they are not the same operation. Section 6 built one of
them. This section is the other one, and it is where the cost of having scopes at all actually
lands.

**7.1 Two directions.** In the predicate, a rule names a scope and the subject is one thing:
*does MC1061 satisfy `scope:ecoli-k12-derived`?* That is a membership test, three-valued, § 6.4,
and § 6 is all of it. In the subject, the thing being assessed IS a scope: *any fluorescent
reporter, into any K-12 strain, by electroporation.* JCA 2026-12-17: "all the reasoning has to
essentially say for all the things in this scope, if you made the modifications or did the
practices with any of that, would the risk assessment change?" Nothing in § 6 answers that.

Without the second direction the module is a lookup table: a known organism, a known row, a
cited answer. Every question worth asking is asked in the second direction. A PI writing a BUA
is describing a class of work, not one tube. A reviewer asks whether the answer survives
everything the class allows. An unknown sequence (§ 7.10) has no identity at all, only
properties, which is a scope by another name.

**7.2 The answer over a scope is a partition, not a verdict.** For a rule R and a subject scope
S there are exactly four outcomes, and three of them are not a conclusion:

| outcome | meaning | what is rendered |
|---|---|---|
| `every` | R fires at every member of S | a determination, marked `holds_for: every` |
| `some` | R fires at some members and not others | a determination marked `holds_for: some`, WITH the witness that fires it and the witness that does not |
| `none` | R fires at no member of S | nothing, and it is only sound when disjointness is stored (§ 7.5) |
| `undetermined` | it cannot be decided over S from what is stored | an open item, never a determination and never silence |

`some` is the useful answer and the witnesses are the deliverable. "BSL-2 applies to some of
what you described, here is the one that pushes it there" is the sentence a PI can act on. A
maximum over the class is not: it tells them to contain everything at the level of the worst
thing they might never do.

**7.3 `undetermined` never renders as `none`, and this is the safety property of the whole
section.** In the predicate direction, cannot-tell was already kept apart from false. Over a
scope the same distinction decides whether an empty result means "no rule reaches any of this"
or "we could not tell for any of this", and those read identically to anybody who is not looking
for the difference. An assessment over a scope with an empty determination list and an empty
`open` list is a claim, and a test should make it one somebody had to write on purpose.

**7.4 A universal is proved by edges, never by enumeration.** `every` over S holds when there is
a stored chain S falls-within T, T falls-within U, and R is written about U. No member of S is
ever listed, which is what makes the answer survive the arrival of a strain nobody has heard of
yet. Enumeration is permitted only where § 7.6 says the scope is closed, and even then only as a
second route to the same answer, never as the first.

**7.5 An edge whose child is a scope is quantified, and the schema forces the quantifier.**
This is the change § 6.4 needed and did not have. `holds: false` on a term means one thing is
not in a class. On a scope it is ambiguous in a way that matters: "K-12 strains are not Risk
Group 2" can mean no member is, or it can mean not every member is, and a module that reads the
second as the first has written an exemption. So a scope-to-scope edge carries a `quantifier`
instead of a `holds`, with three values and no default:

- `every`: every member of the child is in the parent. This is the row a universal is proved
  with, and the only row that proves one.
- `none`: no member of the child is in the parent. Disjointness, which is a positive claim
  somebody signs, not the absence of an edge.
- `some`: they overlap. This row proves nothing and that is its job: it forbids the reader from
  assuming containment, and it carries the witnesses that make the overlap real.

A missing edge is none of the three. Absence is not disjointness, and § 7.3 is what stops it
being read as disjointness.

**7.6 Open and closed is a property of the scope, and has to be written down.** `closure` is
required on every scope and is not implied by any basis. `basis: explicit` means the members are
listed; it does not mean the list is complete. Appendix B's Risk Group 2 list is explicit and
closed, because the regime's list is the thing itself. A lab's own strain collection is explicit
and open, because another strain arrives on Tuesday. A `basis: feature` scope is open always,
since it is defined by a property and the set of things with a property is not a list anybody
holds.

What it decides: an open scope may never be enumerated, so `every` over one is provable only
through § 7.4. A closed scope may be enumerated, so `every` over one is also decidable by brute
force, and the enumeration is a stored list with a date, not a traversal.

**7.7 Sampling is forbidden.** Where a product is too large to enumerate and no universal edge
exists, the answer is `undetermined`. It is not a sample, not the first twenty members, not the
members the lab has used before, and not a model asked whether anything in the class looks
worrying. A sampled universal is a guess wearing a determination's citation, and it is the exact
failure the line between reduction and determination exists to prevent. The size at which
enumeration stops is a stated cap, and hitting the cap is reported as an open item naming the
cap.

**7.8 The subject is a product of scopes, and the outcomes join in a stated order.** "Any
fluorescent reporter into any K-12 strain by electroporation" is three scopes in three slots,
and the subject is their product. The product is never enumerated. A conjunctive rule tested
against it joins the per-slot outcomes in this order, and the order is not alphabetical, it is
soundness:

1. any slot `none` gives `none`, even where another slot is `undetermined`, because a
   conjunction with a false conjunct is false whatever the rest is.
2. otherwise any slot `undetermined` gives `undetermined`.
3. otherwise any slot `some` gives `some`, and the witnesses are the product of the slots'
   witnesses, reported per slot rather than multiplied out.
4. otherwise `every`.

Step 1 before step 2 is the only one worth arguing about, and it is the one that lets a scoped
question be answered at all: most rules are excluded by one slot, and requiring every slot to be
decided before anything can be excluded would make every interesting question undetermined.

**7.9 `not` is quantifiable only inside a closed scope.** There is no way to prove something
holds for every non-member of an open set, because nobody can characterize them. A scope whose
expression contains `not` may be used in the predicate direction freely and may head a quantified
subject only when its `closure` is `closed`. That is not a special rule; it is § 7.6 applied, and
it is stated separately because `not` is where somebody will try to get around it.

**7.10 An unknown sequence is the quantified case, which unifies the fourth audience with the
first.** Law enforcement with a sequence and no provenance has no term to look up. What they
have is features, and a set of things with those features, which is an open `basis: feature`
scope. So every answer about it is a quantified answer and obeys this section rather than § 6.
Specifically: nothing firing over an open feature scope is `undetermined`, and rendering it as a
clean result would be the single most consequential version of the § 7.3 failure in the module.
The PI asking about a class and the analyst asking about an unknown are running the same
evaluation, and that was not visible before this section.

**7.11 The curation this makes unavoidable, stated now rather than discovered later.** Once
universals are proved by edges, `biosafety.within` is not a side table that resolves strain names.
It is the table the module's usefulness is made of, and most of it does not exist anywhere to be
copied. NIH writes rules about K-12 host-vector systems and Appendix B publishes a list of
agents. Neither of them publishes "every K-12 derivative is Risk Group 1", which is precisely the
row needed to answer "any K-12 strain". So the universal edges will mostly carry `institution`
or `local` authority, and § 6.6.3 means nearly every scoped answer will say so out loud.

That is not a defect in the design. It is the honest state of the regulations: they are written
about classes whose membership they never enumerate, and somebody local has always been quietly
supplying the missing step. The module's contribution is that the step is written down, attributed
and dated instead of happening in somebody's head.

---

## 8. What this ontology does not define

Written out, because absence is not zero.

- **No risk group, containment level, severity, score, or list membership on a term** (§ 2.2).
- **No hierarchy among practices.** Pipetting is not a parent of microscopy. Where a rule needs a
  group of practices, that group is a scope with a citation, not an invented tree.
- **No units vocabulary.** A quantity carries the units its source uses, verbatim. Comparison
  across differing units is refused rather than converted, because a silent conversion in a
  toxin threshold is a wrong answer that looks right.
- **No required ontology URIs.** `external` is a list and may be empty (spec § 6.1.1). Compatible,
  not aligned, for the reason the SBOL appendix gives.
- **No term for intent.** What somebody means to do is not a term. What the work does to an agent
  is (`eff:`), and that is a regime's own words, carried verbatim with its citation.
- **No merge of regimes into one vocabulary.** Where two rulesets name the same thing
  differently, both names are terms, and the edge between them is stored with a source. Spec
  § 2.5: the regimes are independent axes.

---

## 9. The seed vocabulary

What has to exist before anything can be determined. Counts are estimates to size the work, not
commitments.

| kind | first pass | source |
|---|---|---|
| organism | the lab's hosts, plus every organism named in the Appendix C exemptions and in the Appendix B entries a rule cites | NIH Guidelines, and § 5.1 |
| practice | ~25, from the 33 protocol modules | § 5.2, hand |
| function-class | enough for the worked example: fluorescent reporter, selection marker, replication origin, antibiotic resistance | § 5.3, hand |
| experimental-effect | the four scope rows and seven outcomes of `dgof-2026`, verbatim | the policy text |
| design-pattern | `pat:gene-drive`, and nothing else at first | spec § 12.1 |
| cell-line, virus, animal, toxin, material | empty, deliberately, until a rule cites one | none yet |

**9.1 An empty table is a stated position, not an oversight.** There are no cell line terms in the
first pass because no rule in the first rulesets turns on a specific cell line. When one does,
the term arrives with the rule that needs it. A vocabulary grown ahead of its rules is a
vocabulary nobody reviewed.

---

## 10. Open, for JCA

1. **Who reviews a bridge row?** § 5.1 to § 5.3 each carry `reviewed` and `reviewed_by`. Is that
   you, is it the BSO, or is an unreviewed row allowed to produce a determination marked as
   unreviewed?
2. **Where does a K-12 membership edge get its source?** (§ 5.1.2.) Each edge saying a strain is
   in `scope:ecoli-k12-derived` needs a citation, and the edge decides whether Appendix C
   applies. Do we cite the vendor's own documentation per strain, take one published strain
   genealogy as the source for all of them, or write them as `local` edges on our own authority
   and let every exemption that uses one say so (§ 6.6.3)? The third is allowed by the design and
   is the one I would not choose silently.
3. **Is § 6.3 (a scope must be falsifiable) a rule or a warning?** It is written above as a
   test. It could instead report, and let a near-universal scope stand where a regime genuinely
   wrote one.
4. **Does `eff:` get its own brief per ruleset?** The four `dgof-2026` scope rows are that
   policy's words. A second policy will use different words for overlapping things, and § 8 says
   not to merge them. That means two sets of effect terms and a stored edge between them, and
   the reduction agent has to decide which vocabulary it is reducing into, or do both.
