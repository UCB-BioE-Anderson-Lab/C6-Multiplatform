/**
 * THE CONSTRUCTION-FILE OPERATION VOCABULARY, ONCE.
 *
 * What an operation is called, what it is called when a human types it, which of its fields name
 * DNA, which of those name DNA an earlier step could have made, and which are conditions rather
 * than materials. Governing document: `docs/OPERATIONS-VOCABULARY.md`.
 *
 * **WHY THIS FILE EXISTS.** The same list was written out by hand in five places:
 * `normalizeOperation` inside `parseCF` (C6-Sim.js), `KNOWN_OPERATIONS` + `INPUT_FIELDS`
 * (labplanner/validate/constructionFile.js), `DNA_INPUTS` + `OLIGO_INPUTS` + `NON_DNA`
 * (labplanner/planning/job.js), the `Sim` block of the server registry, and a regular expression
 * in `bin/c6-sim`. Four of the five carried a comment telling the next reader to keep them in
 * step, which is what a missing abstraction sounds like.
 *
 * They had already drifted, and the drift was invisible:
 *
 *   - `bin/c6-sim` matched `Assemble`, which the parser has never accepted, and did NOT match
 *     `Phosphorylate` or `Dephosphorylate`, which it has accepted since 2026-11-10 — so every
 *     KLD's product was reported as a name nothing produces.
 *   - The server registry had no verb for `transform`, though the parser and validator both know
 *     one.
 *
 * Only one of the five had an enforcer (`unknownOperationsAgreeWithTheParser` scraped the SOURCE
 * TEXT of `parseCF` with a regular expression, because the table was a local inside a function
 * and not exported). A test that reads source text to compare two copies of a fact is the copy
 * admitting it should not exist.
 *
 * Adding `soe`, `pca` and `klenow` at stage 4 of the PCR port would have meant thirteen edits in
 * five files. It is one row here.
 */

/**
 * Every operation a construction file may name, keyed by what a person types (lower case).
 *
 *   name          what the parser normalises it to, and what `step.operation` holds
 *   inCF          whether a construction file may contain it. `retransform` is deliberately
 *                 false: nothing about a DNA's structure changes when it moves into another
 *                 organism, so a CF naming one is making a claim outside its subject. The
 *                 planner still has to know its shape, which is why the row is here at all.
 *   inputFields   fields that name DNA which must already exist. Validation reads these.
 *   dnaInputs     the subset that names DNA AN EARLIER STEP COULD HAVE MADE — the dependency
 *                 edges, and only these. An oligo is ordered, never produced, so it is not here.
 *   oligoInputs   fields naming oligos. Inputs, never products; held apart because the dilution
 *                 stage's first act is to pull every oligo out of the pcr and sequencing steps.
 *   nonDna        arguments that are conditions or parameters: enzymes, strains, antibiotics.
 *                 Never a dependency edge, never a missing sequence.
 *   enzymeField   where an enzyme name stands, if anywhere: 'list' (comma-separated, field 2,
 *                 as Digest) or 'penultimate' (second from the end, as GoldenGate). An enzyme is
 *                 not a sequence that is missing.
 *   verb          the snake_case name the server registry and sheet callers use.
 */
export const OPERATIONS = {
  pcr: {
    name: 'PCR',
    inCF: true,
    inputFields: ['forward_oligo', 'reverse_oligo', 'template'],
    dnaInputs: ['template'],
    oligoInputs: ['forward_oligo', 'reverse_oligo'],
    nonDna: [],
    enzymeField: null,
    verb: 'pcr',
  },
  // SOE, PCA AND KLENOW ARE PCR WITH A DIFFERENT TEMPLATE LIST, and that is the whole of the
  // difference — CFS has no SOESimulator and no PCASimulator either, it parses all three into one
  // PCR object (CFShorthandParser.java:194-227). SOE is N templates that overlap; PCA is an oligo
  // pool as the template set; Klenow is zero templates, the two oligos priming each other.
  // docs/PCR-MULTITEMPLATE-SPEC.md.
  soe: {
    name: 'SOE',
    inCF: true,
    inputFields: ['forward_oligo', 'reverse_oligo', 'templates'],
    dnaInputs: ['templates'],
    oligoInputs: ['forward_oligo', 'reverse_oligo'],
    nonDna: [],
    enzymeField: null,
    verb: 'soe',
  },
  pca: {
    name: 'PCA',
    inCF: true,
    inputFields: ['forward_oligo', 'reverse_oligo', 'templates'],
    // THE POOL IS OLIGOS, NOT PRODUCTS. A PCA's templates are ordered oligos, so naming them as
    // dependency edges would give every PCA a set of inputs no step will ever make.
    dnaInputs: [],
    oligoInputs: ['forward_oligo', 'reverse_oligo', 'templates'],
    nonDna: [],
    enzymeField: null,
    // `sim_pca`, not `pca`: the registry's `pca` is the oligo DESIGNER (C6-Oligos.js), which
    // takes a sequence and returns the oligos to order. This one takes those oligos and returns
    // what they assemble into.
    verb: 'sim_pca',
  },
  klenow: {
    name: 'Klenow',
    inCF: true,
    inputFields: ['forward_oligo', 'reverse_oligo'],
    dnaInputs: [],
    oligoInputs: ['forward_oligo', 'reverse_oligo'],
    nonDna: [],
    enzymeField: null,
    verb: 'klenow',
  },
  // QUICKCHANGE IS ITS OWN OPERATION TERM, not sugar over pcr / phosphorylate / ligate. JCA,
  // 2026-12-10: *"Klenow, SOE, PCA, PCR, QuickChange are all distinct operation terms. In terms
  // of implementation they all can be executed with the same PCR function, but at the level of
  // the construction file they are all separate things that can have their own separate rules
  // about them."* Its CF-level rules are in docs/QUICKCHANGE-SPEC.md: one CIRCULAR template, two
  // primers overlapping at one locus, a circular product. The KLD spelling stays a KLD.
  quickchange: {
    name: 'QuickChange',
    inCF: true,
    inputFields: ['forward_oligo', 'reverse_oligo', 'template'],
    dnaInputs: ['template'],
    oligoInputs: ['forward_oligo', 'reverse_oligo'],
    nonDna: [],
    enzymeField: null,
    verb: 'quickchange',
  },
  digest: {
    name: 'Digest',
    inCF: true,
    inputFields: ['dna'],
    dnaInputs: ['dna'],
    oligoInputs: [],
    nonDna: ['enzymes', 'fragselect'],
    enzymeField: 'list',
    verb: 'digest',
  },
  ligate: {
    name: 'Ligate',
    inCF: true,
    inputFields: ['dnas'],
    dnaInputs: ['dnas'],
    oligoInputs: [],
    nonDna: [],
    enzymeField: null,
    verb: 'ligate',
  },
  gibson: {
    name: 'Gibson',
    inCF: true,
    inputFields: ['dnas'],
    dnaInputs: ['dnas'],
    oligoInputs: [],
    nonDna: [],
    enzymeField: null,
    verb: 'gibson',
  },
  goldengate: {
    name: 'GoldenGate',
    inCF: true,
    inputFields: ['dnas'],
    dnaInputs: ['dnas'],
    oligoInputs: [],
    nonDna: ['enzyme'],
    enzymeField: 'penultimate',
    verb: 'golden_gate',
  },
  transform: {
    name: 'Transform',
    inCF: true,
    inputFields: ['dna'],
    dnaInputs: ['dna'],
    oligoInputs: [],
    nonDna: ['strain', 'antibiotics', 'antibiotic', 'temperature'],
    enzymeField: null,
    verb: 'transform',
  },
  // KINASE AND PHOSPHATASE ARE STEPS, not conditions on a ligation. A KLD is written
  // `pcr / phosphorylate / ligate`, and a vector is dephosphorylated to stop it closing on
  // itself. The molecule comes out with different ends, which is what makes each a Step
  // (docs/ONTOLOGY.md § 1). JCA, 2026-11-10: *"phosphorylate and de phosphorylate should be in
  // there."*
  phosphorylate: {
    name: 'Phosphorylate',
    inCF: true,
    inputFields: ['dna'],
    dnaInputs: ['dna'],
    oligoInputs: [],
    nonDna: [],
    enzymeField: null,
    verb: 'phosphorylate',
  },
  dephosphorylate: {
    name: 'Dephosphorylate',
    inCF: true,
    inputFields: ['dna'],
    dnaInputs: ['dna'],
    oligoInputs: [],
    nonDna: [],
    enzymeField: null,
    verb: 'dephosphorylate',
  },
  // A RETRANSFORMATION IS ITS OWN OPERATION, not a transform with different arguments. JCA,
  // 2026-09-11: *"I think an assay-associated transformation visually resembles a cloning
  // transformation, but at an operation level, they are two separate things. Perhaps it is a
  // retransformation."* What it takes in is verified plasmid, not an assembly reaction, and that
  // changes the procedure. `method` is the field a transform does not have: heat shock is assumed
  // for cloning and an assay-associated one is usually electroporation.
  retransform: {
    name: 'Retransform',
    inCF: false,
    inputFields: ['dna'],
    dnaInputs: ['dna'],
    oligoInputs: [],
    nonDna: ['strain', 'antibiotics', 'antibiotic', 'temperature', 'method'],
    enzymeField: null,
    verb: null,
  },
};

/** Operations a construction file may name, as typed. The validator's vocabulary. */
export const CF_OPERATIONS = Object.keys(OPERATIONS).filter((k) => OPERATIONS[k].inCF);

/** As-typed -> canonical name, for a CF operation. The parser's table. */
export const NORMALIZE_OPERATION = Object.fromEntries(
  CF_OPERATIONS.map((k) => [k, OPERATIONS[k].name]));

/** Canonical name -> the fields that must name DNA which already exists. */
export const INPUT_FIELDS = Object.fromEntries(
  CF_OPERATIONS.map((k) => [OPERATIONS[k].name, OPERATIONS[k].inputFields]));

/** As-typed -> fields that become dependency edges. */
export const DNA_INPUTS = Object.fromEntries(
  Object.keys(OPERATIONS).map((k) => [k, OPERATIONS[k].dnaInputs]));

/** As-typed -> fields naming oligos. Only the operations that have one. */
export const OLIGO_INPUTS = Object.fromEntries(
  Object.keys(OPERATIONS).filter((k) => OPERATIONS[k].oligoInputs.length)
    .map((k) => [k, OPERATIONS[k].oligoInputs]));

/** As-typed -> arguments that are conditions, not materials. Only where there are any. */
export const NON_DNA = Object.fromEntries(
  Object.keys(OPERATIONS).filter((k) => OPERATIONS[k].nonDna.length)
    .map((k) => [k, OPERATIONS[k].nonDna]));

/** Canonical operation name, from anything a person may have typed. `null` if it is not one. */
export function normalizeOperation(word) {
  return NORMALIZE_OPERATION[String(word || '').toLowerCase()] || null;
}

export default { OPERATIONS, CF_OPERATIONS, NORMALIZE_OPERATION, INPUT_FIELDS,
                 DNA_INPUTS, OLIGO_INPUTS, NON_DNA, normalizeOperation };
