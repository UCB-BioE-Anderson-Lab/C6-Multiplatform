// src/c6-server/registry.js
// Maps function names to callable C6 core functions.

import * as Seq from '../C6-Seq.js';
import * as Gene from '../C6-Gene.js';
import * as Oligos from '../C6-Oligos.js';
import * as Sim from '../C6-Sim.js';
import * as Annotator from '../C6-Annotator.js';
import * as Utils from '../C6-Utils.js';

// Callers over JSON send sequences as strings; the simulators take Polynucleotides.
const asPoly = (x, make) => (typeof x === 'string' ? make(x) : x);

// `<verb> forward reverse template...` — the templates may arrive as a list or as trailing
// arguments, because a sheet formula cannot easily pass an array.
const multiTemplate = (verb, args, make) => {
  if (args.length < 2) throw new Error(`${verb} needs at least 2 arguments (forward, reverse, templates...), got ${args.length}`);
  const [fwd, rev, ...rest] = args;
  const templates = (rest.length === 1 && Array.isArray(rest[0]) ? rest[0] : rest)
    .map((t) => asPoly(t, make));
  return Sim.PCR(asPoly(fwd, Seq.oligo), asPoly(rev, Seq.oligo), templates);
};

// Canonical registry: snake_case names that sheets/API callers use.
// Values are functions that accept (args: any[]) and return a result.
const REGISTRY = {
  // Sequence
  rev_comp:       (args) => Seq.revcomp(args[0]),
  cleanup:        (args) => Seq.cleanup(args[0]),
  gc_content:     (args) => Seq.gccontent(args[0]),
  base_balance:   (args) => Seq.basebalance(args[0]),
  max_repeat:     (args) => Seq.maxrepeat(args[0]),
  is_palindromic: (args) => Seq.isPalindromic(args[0]),
  translate:      (args) => Seq.translate(args[0]),
  plasmid:        (args) => Seq.plasmid(args[0]),
  oligo:          (args) => Seq.oligo(args[0]),
  ds_dna:         (args) => Seq.dsDNA(args[0]),

  // Gene
  remove_sites:     (args) => Gene.removeSites(args[0]),
  one_aa_one_codon: (args) => Gene.oneAAoneCodon(args[0]),

  // Oligos
  score_anneal: (args) => Oligos.scoreanneal(args[0]),
  find_anneal:  (args) => Oligos.findanneal(args[0], args[1], args[2]),
  pca:          (args) => Oligos.pca(args[0]),

  // Sim
  parse_cf:   (args) => Sim.parseCF(...args),
  sim_cf:     (args) => Sim.simCF(args[0]),
  // PCR, SOE, PCA AND KLENOW ARE ONE SIMULATOR WITH A DIFFERENT TEMPLATE LIST — that is the
  // whole of the difference, and it is why CFS has no SOESimulator either.
  // docs/PCR-MULTITEMPLATE-SPEC.md. `pcr` keeps its one-template signature for every existing
  // caller; the other three take a list.
  //
  // **`sim_pca`, not `pca`.** `pca` above is the oligo DESIGNER (C6-Oligos.js): it takes a
  // sequence and returns the oligos to order. This one takes those oligos and returns what they
  // assemble into. Two different questions, and giving them one verb would have silently
  // replaced the designer.
  pcr:        (args) => {
    if (args.length !== 3) throw new Error(`pcr needs 3 arguments (forward, reverse, template), got ${args.length}`);
    const [fwd, rev, tmpl] = args;
    return Sim.PCR(asPoly(fwd, Seq.oligo), asPoly(rev, Seq.oligo), asPoly(tmpl, Seq.dsDNA));
  },
  soe:        (args) => multiTemplate('soe', args, Seq.dsDNA),
  sim_pca:    (args) => multiTemplate('sim_pca', args, Seq.oligo),
  klenow:     (args) => {
    if (args.length !== 2) throw new Error(`klenow needs 2 arguments (forward, reverse), got ${args.length}`);
    return Sim.PCR(asPoly(args[0], Seq.oligo), asPoly(args[1], Seq.oligo), []);
  },
  golden_gate:(args) => Sim.goldengate(...args),
  gibson:     (args) => Sim.gibson(...args),
  digest:     (args) => Sim.digest(...args),
  ligate:     (args) => Sim.ligate(args[0]),
  phosphorylate:   (args) => Sim.phosphorylate(args[0]),
  dephosphorylate: (args) => Sim.dephosphorylate(args[0]),

  // Annotator
  annotate_sequence: (args) => Annotator.annotateSequence(args[0], args[1]),

  // Utils
  merge:     (args) => Utils.merge(...args),
  field:     (args) => Utils.field(args[0], args[1]),
  make_json: (args) => Utils.makeJSON(args[0]),
};

/**
 * @returns {string[]} sorted list of registered function names
 */
export function listFunctions() {
  return Object.keys(REGISTRY).sort();
}

/**
 * @param {string} name
 * @param {any[]} args
 * @returns {any}
 */
export function runFunction(name, args = []) {
  const fn = REGISTRY[name];
  if (!fn) throw new Error(`Unknown function: "${name}". Available: ${listFunctions().join(', ')}`);
  return fn(args);
}

export { REGISTRY };
