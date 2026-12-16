// job.js — one operation lifted out of a construction file, with where it came from.
//
// A JOB IS A STEP THAT REMEMBERS ITS ORIGIN. The whole point of the planner is that steps from
// several construction files get shuffled together into shared labsheets — six library
// constructs' PCRs become one PCR labsheet — and the moment that happens, "which experiment is
// this row for" stops being answerable from position. So `cf` and `line` ride along on every
// job and every row that is eventually drawn from it.
//
// `dnaInputs` is separated from the other arguments deliberately. `Transform g17 JTK145 AB Spec
// pGhost17` names a fragment, a strain and an antibiotic, and only the first is a thing another
// step can produce. Dependency analysis that treats the strain as a DNA input finds no producer
// for it and is merely wrong about one edge; dependency analysis that treats the *antibiotic* as
// an input starts linking unrelated experiments that happen to both use Spec.

// Fields, per operation, that name DNA a PREVIOUS STEP COULD HAVE MADE. These and only these
// become dependency edges. Field names are parseCF's.
//
// ALL THREE OF THESE TABLES NOW COME FROM `src/C6-Operations.js`, the one place the operation
// vocabulary is written (docs/OPERATIONS-VOCABULARY.md). They were hand-written copies of facts
// the parser and the validator also held, and `retransform` — which is deliberately not a
// construction-file operation, because nothing about a DNA's structure changes when it moves
// into another organism — is in the table with `inCF: false` rather than only here.
export { DNA_INPUTS, NON_DNA } from '../../C6-Operations.js';
import { OLIGO_INPUTS as CF_OLIGO_INPUTS } from '../../C6-Operations.js';

// OLIGOS ARE INPUTS BUT NEVER PRODUCTS, so they are held apart from the dependency edges.
// Nothing in a construction file makes an oligo — it is ordered — so an oligo in `dnaInputs`
// would be a name with no producer forever, and the one real consequence of that is losing the
// ability to say so. Kept separately because the dilution stage's first act is exactly *"pull
// out all the oligos from pcr and sequencing steps"* (JCA, 2026-09-10), and a planner that has
// to re-derive which inputs were oligos has already thrown the answer away.
//
// `sequence` and `sequencing` are CHARACTERIZATION operations, not construction-file ones
// (`CHARACTERIZATION_OPERATIONS` in validate/characterizationFile.js is their vocabulary), so
// they are added here rather than written into the construction-file table.
export const OLIGO_INPUTS = {
  ...CF_OLIGO_INPUTS,
  sequence: ['oligo'],
  sequencing: ['oligo'],
};

/**
 * Make one job: an operation lifted out of a construction file, remembering the file and line
 * it came from so a row on a shared labsheet can still be traced back.
 */
export function createJob({ operation, output, dnaInputs, oligos, args, cf, line, raw }) {
  return {
    id: `${cf || 'cf'}:${line || 0}:${output}`,
    operation: String(operation || '').toLowerCase(),
    output: output || '',
    dnaInputs: (dnaInputs || []).filter(Boolean),
    // MATERIAL CONSUMED WITHOUT BECOMING THE PRODUCT. A positive control plasmid is fetched from a
    // freezer, pipetted and plated exactly like the sample, and is not an ingredient of anything —
    // so it must appear in the Source block and must NOT create a dependency edge. Kept apart from
    // `dnaInputs` for precisely that second reason: everything ordering the plan reads that field.
    alsoNeeds: alsoNeedsOf(operation, args),
    oligos: (oligos || []).filter(Boolean),
    args: args || {},
    cf: cf || '',
    line: line || 0,
    raw: raw || '',
  };
}

// Per operation, the arg fields naming material that is used but not converted. Declared rather
// than inferred: `negative=untransformed` names cells, not a tube, and sending somebody to look
// for "untransformed" in a freezer box is the failure planSources.js exists to prevent.
const ALSO_NEEDS = { retransform: ['positive'] };

function alsoNeedsOf(operation, args) {
  const fields = ALSO_NEEDS[String(operation || '').toLowerCase()];
  if (!fields || !args) return [];
  const flat = { ...args, ...(args.args || {}) };
  return fields.map((f) => flat[f]).filter((v) => typeof v === 'string' && v.trim());
}

/** Every job that must happen before this one, by name of the thing it consumes. */
export function producersOf(job, byOutput) {
  return job.dnaInputs.map((n) => byOutput.get(n)).filter(Boolean);
}
