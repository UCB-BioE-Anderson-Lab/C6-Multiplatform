// pcrProductSize.js — how long is each PCR product, according to the simulation?
//
// Needed by two later decisions and guessed by neither: the extension time in the thermocycler
// program comes from the length, and so does the choice between PrimeSTAR and Taq.
//
// SIMULATE THE FILE, NOT THE STEP. A construction file's later PCRs template on things earlier
// steps make, so a step pulled out on its own has no template to amplify. Each file is simulated
// once and every product it yields is measured; a job is annotated from that.
//
// A LENGTH THAT COULD NOT BE COMPUTED IS `null`, NEVER A DEFAULT. `simCF` refuses any primer
// whose 3'-most 18 bases do not match the template exactly, which excludes a whole class of real
// primers — a site-removal mutagenic primer has to put its changed base where the site is.
// SynThera's pGhost17 is in the freezer and cannot be simulated for exactly that reason. So
// "unknown" is a state this stage reports, and the program stage must refuse to invent a number
// from it rather than falling back to something plausible like 1 kb.
import { parseCF, simCF } from '../../C6-Sim.js';
import { preambleFor } from './projectSequences.js';
import { attachPools } from '../../verbs/library/readPool.js';

const _log = console.log;
const quietly = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = _log; } };

/**
 * Measure each PCR product by simulating the whole construction file, since a step pulled out
 * alone has no template. A length that could not be computed stays null and carries the reason.
 *
 * @param {Array} jobs        from extractJobsFromCFs
 * @param {Object} cfg        { cfs: [{name,text}], sequences: from projectSequences }
 * @returns {Array} the same jobs, with `productBp` and `sizeNote` where a PCR
 */
export function annotatePCRProductSizes(jobs, cfg = {}) {
  const sizes = new Map();          // `${cf}:${output}` -> bp
  const notes = new Map();          // `${cf}` -> why the file could not be simulated

  for (const { name, text } of cfg.cfs || []) {
    const pre = cfg.sequences ? preambleFor(text, cfg.sequences) : '';
    try {
      // **A POOL MUST BE MADE A POOL AGAIN HERE TOO.** `attachPools` was wired into `bin/c6-sim`
      // and nowhere else, so the LABSHEET path resolved `Tlib3` to its bare skeleton: the subpool
      // primer could not anneal to an N-run, the PCR had no product size, its extension time could
      // not be set, and c6-labplan refused to write a workbook at all. The simulator knew how to
      // refine the slot and was never told there was one.
      //
      // Found 2026-09-21 by compiling Tlib3's first characterization file. The failure is loud and
      // its message is about annealing, which reads as a bad primer — the same sentence the pool
      // work exists to stop being wrong.
      const out = quietly(() => simCF(attachPools(
        parseCF(pre ? `${pre}\n${text}` : text), cfg.sequences && cfg.sequences.pools)));
      for (const [product, value] of out) {
        const seq = String(value && value.sequence != null ? value.sequence : value);
        sizes.set(`${name}:${product}`, seq.length);
      }
    } catch (e) {
      notes.set(name, String(e.message || e).split('\n')[0]);
    }
  }

  for (const job of jobs || []) {
    if (job.operation !== 'pcr') continue;
    const bp = sizes.get(`${job.cf}:${job.output}`);
    if (bp != null) {
      job.productBp = bp;
      // **ONE SIMULATION GIVES THE WHOLE RANGE, BECAUSE THE FLANKS ARE CONSTANT.** A stencil's
      // string carries a fixed run of N at the pool's MEAN span, so every real member's product is
      // this length plus (that member's span − the stencil's). Measured on Tlib3's arnold subpool:
      // N×138 → 225 bp, N×144 → 231, N×152 → 239, against real members of 225–239 with a mean of
      // 231. Exact at all three points, and not luck — product length is linear in span length.
      //
      // So the pool is never simulated member by member. It is simulated once.
      const st = (cfg.sequences?.stencils || {})[(job.dnaInputs || [])[0]];
      if (st && st.min != null && st.max != null && st.ns != null) {
        job.productRange = { min: bp - (st.ns - st.min), max: bp + (st.max - st.ns),
                             ...(st.members ? { members: st.members } : {}) };
      }
      continue;
    }
    job.productBp = null;
    // **THE NOTE IS ABOUT THE FILE, AND IT WAS PRINTED AS IF IT WERE ABOUT THIS PCR.** `simCF`
    // simulates a construction file as one unit, so one missing template means no product in that
    // file gets a size — including the PCRs whose own templates are all present. On Pimar's Tlib3
    // the backbone PCR `bT` (on pTP2, which is right there in the sequence file) reported
    // *"no product size (Missing sequence for key: Tlib3)"*, and a reader concludes pTP2 is
    // missing too and goes looking for a sequence that is not lost.
    //
    // Said plainly instead. The per-step fix is to simulate each step in isolation, which is a
    // change to `simCF`'s contract and not to a message.
    const note = notes.get(job.cf);
    const missing = note && (note.match(/Missing sequence for key:\s*(\S+)/) || [])[1];
    const mine = new Set(job.dnaInputs || []);
    job.sizeNote = !note
      ? 'the file simulated, but this product was not among its outputs'
      : (missing && !mine.has(missing)
          ? `${note} — that is a different step in the same file. A construction file simulates as `
            + `one unit, so nothing in it gets a size; this PCR's own template `
            + `${[...mine].join(', ') || '(none named)'} is present.`
          : note);
  }
  return jobs;
}
