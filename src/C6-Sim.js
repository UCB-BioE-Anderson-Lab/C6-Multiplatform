import { revcomp, resolveToSeq, isPalindromic, Polynucleotide, polynucleotide, resolveToPoly, plasmid, oligo, dsDNA } from './C6-Seq.js';
import { LINES } from './C6-Utils.js';
// Where an oligo anneals, and how hot it is there: docs/PCR-ANNEAL-SPEC.md.
import { findAnnealSite, TM_FLOOR, TM_AMBIGUOUS } from './C6-Anneal.js';
// The operation vocabulary, once, for every reader of it: docs/OPERATIONS-VOCABULARY.md.
import { NORMALIZE_OPERATION } from './C6-Operations.js';
// See docs/OLIGOPOOL-SPEC.md §6-§7. `hasSlots` is the zero-cost check on an ordinary DNA.
import { hasSlots, slotsOverlapping, assertNoSlotInFootprint, screenBinsForSite,
         describeSiteFindings, sliceSlots, carry, concatSlots, slotsAfterRevcomp,
         slotsAfterRotate, refineForPrimer, refineTo } from './verbs/library/slots.js';


// Helper to display a sequence with context for error messages
function displaySeq(seq) {
  if (!seq) return seq;
  if (seq.length <= 50) return seq;
  return seq.slice(0, 20) + "[...]" + seq.slice(-20);
}

/**
 * @file C6-Sim.gs
 * @author J. Christopher Anderson with ChatGPT
 * @copyright 2023 University of California, Berkeley
 * @license See the LICENSE file included in the repository
 * @version 1.0.0
 * @module C6-Sim
 * @description
 * This script provides a collection of functions for expressing construction files and simulating
 * molecular biology operations including PCR and assembly reactions.
 *
 * @requires C6-Utils
 * @requires C6-Seq
 * @requires C6-Oligos
 */

/**
 * A Construction File (CF) is a structured format for specifying a series of molecular biology construction steps, 
 * such as PCR, assembly, digestion, ligation, and transformation. It is designed to facilitate communication between 
 * researchers and computer programs, allowing users to simulate or perform complex DNA manipulations.
 *
 * In this project, a CF is expressed as JSON. There is a function parseCF which can read in data and convert it to
 * this JSON format. There is another function, simCF, which can input this JSON and simulate the steps. You can
 * also simulate individual steps one at a time by invoking the PCR, assemble, etc. functions.
 *
 * Usage:
 * CFs are used to plan, simulate, and document molecular biology experiments. Researchers can design and share
 * their construction steps in a standardized format, and software programs can parse, simulate, and visualize the
 * planned steps, providing an efficient way to manage and analyze experimental data.
 *
 * Syntax:
 * A Construction File is represented as a JSON object, containing two main elements: 'steps'
 * and 'sequences'. The 'steps' is an array of objects, where each object represents a construction
 * step with its associated operation, input sequences, and output product. The 'sequences' is an object
 * containing key-value pairs, where each key is a unique identifier for a DNA sequence, and the value is the
 * actual sequence.
 *
 * Example:
 * Here's a simple example of a Construction File that demonstrates PCR and assembly steps.
 *
 * {
 *   "steps": [
 *     {
 *       "operation": "PCR",
 *       "output": "P6",
 *       "forward_oligo": "P6libF",
 *       "reverse_oligo": "P6libR",
 *       "template": "pTP1",
 *       "product_size": 3583
 *     },
 *     {
 *       "operation": "Assemble",
 *       "output": "pP6",
 *       "dnas": ["P6"],
 *       "enzyme": "BsaI"
 *     }
 *   ],
 *   "sequences": {
 *     "P6libF": "ccaaaggtctcATTATANNNNNNNNNNNNNNNNNTGTCAANNNNGAacccaggactcctcgaagtcgttcttaagacaac",
 *     "P6libR": "cagttGGTCTCAATAATNNNNNNANNNNGTtagtatttctcctcgtctacggttaactgatactc",
 *     "pTP1": "ATTACCGCCTTTGAGTGG"
 *   }
 * }
 *
 * In this example, the 'steps' array has two steps: PCR and Assemble. The PCR step uses forward and
 * reverse oligos "P6libF" and "P6libR", with "pTP1" as the template. The PCR product is named "P6". The Assemble
 * step uses the "P6" PCR product and the "BsaI" enzyme to create a final output named "pP6". The 'sequences'
 * object contains the sequences for "P6libF", "P6libR", and "pTP1".
 *
 * @typedef {Object} ConstructionFile
 * @property {Array.<PCR|Assemble|Transform|Digest|Ligate>} steps - An array of construction steps, where each step is an operation object.
 * @property {Object} sequences - An object containing key-value pairs of sequence names and their corresponding DNA sequences.
 *
 * @typedef {Object} PCR
 * @property {'PCR'} operation - The type of operation.
 * @property {string} output - The output product of the operation.
 * @property {string} forward_oligo - Forward primer used in PCR operation.
 * @property {string} reverse_oligo - Reverse primer used in PCR operation.
 * @property {string} template - The template DNA used in PCR operation.
 * @property {number} product_size - The expected product size in PCR operation.
 *
 * @typedef {Object} Assemble
 * @property {'Assemble'} operation - The type of operation.
 * @property {string} output - The output product of the operation.
 * @property {Array.<string>} dnas - An array of DNA parts used in the Assemble operation.
 * @property {string} enzyme - The enzyme used in the Assemble operation.
 *
 * @typedef {Object} Transform
 * @property {'Transform'} operation - The type of operation.
 * @property {string} output - The output product of the operation.
 * @property {string} dna - The DNA used in the Transform operation.
 * @property {string} strain - The bacterial strain used in the Transform operation.
 * @property {string} antibiotics - The antibiotics used in the Transform operation.
 * @property {number} [temperature] - The temperature used in the Transform operation (optional).
 *
 * @typedef {Object} Digest
 * @property {'Digest'} operation - The type of operation.
 * @property {string} output - The output product of the operation.
 * @property {string} dna - The DNA used in the Digest operation.
 * @property {number} fragSelect - The index, counted from zero, of the output fragment
 * @property {Array.<string>} enzymes - The enzymes used in the Digest operation.
 *
 * @typedef {Object} Ligate
 * @property {'Ligate'} operation - The type of operation.
 * @property {string} output - The output product of the operation.
 * @property {Array.<string>} dnas - An array of DNA parts used in the Ligate operation.
 */

/**
 * parseCF - A function to parse construction and sequence data from various input formats.
 * 
 * Usage:
 * 
 * const output = parseCF(...blobs);
 * 
 * Arguments:
 * 
 * - blobs: One or more inputs containing construction and sequence data. Each input can be:
 *   - A single cell value (string)
 *   - A 1D array of strings (e.g., a row or column of cell values)
 *   - A 2D array of strings (e.g., a range of cell values)
 *   
 * The function processes the input data, identifies construction and sequence data,
 * and outputs a JSON string containing the parsed data organized into steps
 * and sequences.
 * 
 * Example input data formats:
 * 
 * 1. Single cell value:
 * 
 * "PCR P6libF P6libR on pTP1, P6"
 * 
 * 2. 1D array (e.g., row of cell values):
 * 
 * ["PCR", "P6libF", "P6libR", "on", "pTP1", "P6"]
 * 
 * 3. 2D array (e.g., range of cell values):
 * 
 * [
 *   ["PCR", "P6libF", "P6libR", "on", "pTP1", "P6"],
 *   ["Assemble", "pTP1", "P6", "pP6", "P6"]
 * ]
 * 
 * Example output:
 * 
 * {
 *   "steps": [
 *     {
 *       "operation": "PCR",
 *       "output": "P6",
 *       "forward_oligo": "P6libF",
 *       "reverse_oligo": "P6libR",
 *       "template": "pTP1"
 *     },
 *     {
 *       "operation": "Assemble",
 *       "output": "pP6",
 *       "dnas": ["pTP1", "P6"],
 *       "enzyme": "P6"
 *     }
 *   ],
 *   "sequences": {}
 * }
 * 
 */
/**
 * Parses a construction file (CF) and sequences into the appropriate steps and sequences.
 * 
 * @param  {...any} blobs - The construction file data that may be passed as single/multiple string inputs.
 * @returns {Object} An object containing 'steps' (an array of steps) and 'sequences' (an object of DNA sequences).
 */
function parseCF(...blobs) {
    // THE VOCABULARY IS NOT WRITTEN HERE any more. It is `src/C6-Operations.js`, which the
    // validator, the planner, the server registry and `bin/c6-sim` read too. This was a literal
    // table whose comment asked the next reader to keep it in step with the copy in
    // validate/constructionFile.js, and its only enforcer was a test that scraped this block's
    // source text with a regular expression. docs/OPERATIONS-VOCABULARY.md.
    const normalizeOperation = NORMALIZE_OPERATION;

    const sequenceDataRegex = /^[ACGTRYSWKMBDHVNUacgtryswkmbdhvnu*]+$/;
    const knownTypes = ["oligo", "plasmid", "dsdna"];

    function preprocessData(data) {
        if (Array.isArray(data)) {
            if (data.every(item => Array.isArray(item))) {
                return data.map(row => row.map(cell => cell.toString()).join('\t')).join('\n');
            } else if (data.every(item => typeof item === "string" || typeof item === "number")) {
                return data.map(cell => cell.toString()).join('\t');
            } else {
                throw new Error("Unsupported input type for preprocessData function");
            }
        } else {
            return data.toString();
        }
    }

    function tokenize(text) {
        // Remove comments: #, //, /* ... */
        text = text.replace(/#.*$/g, '').replace(/\/\/.*$/g, '').replace(/\/\*.*?\*\//g, '');
        let tokens = text.trim().split(/\s+/);
        return tokens.filter(token => !["on", "with", ""].includes(token.toLowerCase()));
    }

    let singleblob = "";
    for (const blob of blobs) {
        singleblob += preprocessData(blob) + '\n';
    }

    const preprocessedData = singleblob.trim().split(LINES).map(line => tokenize(line));
    const steps = [];
    const sequences = {};

    for (let i = 0; i < preprocessedData.length; i++) {
        const tokens = preprocessedData[i];
        if (tokens.length === 0) continue;
        try {
            const keywordRaw = tokens[0];
            const keyword = keywordRaw.toLowerCase();
            const normalizedOp = normalizeOperation[keyword];

            if (normalizedOp) {
                let step = { operation: normalizedOp };

                switch (normalizedOp) {
                    case "PCR":
                        // Check token count for PCR
                        if (tokens.length < 5) {
                            throw new Error("PCR step requires 5 fields: PCR ForwardPrimer ReversePrimer Template Output");
                        }
                        step.output = tokens[4];
                        step.forward_oligo = tokens[1];
                        step.reverse_oligo = tokens[2];
                        step.template = tokens[3];
                        break;

                    // SOE, PCA AND KLENOW ARE PCR WITH A DIFFERENT TEMPLATE LIST.
                    // docs/PCR-MULTITEMPLATE-SPEC.md. SOE's and PCA's templates fill every
                    // field between the oligos and the product; Klenow has none at all, the
                    // two oligos priming each other.
                    case "SOE":
                    case "PCA":
                        if (tokens.length < 5) {
                            throw new Error(`${normalizedOp} step requires at least 5 fields: ${normalizedOp} ForwardPrimer ReversePrimer Template1 [Template2 ...] Output`);
                        }
                        step.forward_oligo = tokens[1];
                        step.reverse_oligo = tokens[2];
                        step.templates = tokens.slice(3, tokens.length - 1);
                        step.output = tokens[tokens.length - 1];
                        break;

                    // QUICKCHANGE READS LIKE A PCR AND IS NOT ONE (docs/QUICKCHANGE-SPEC.md):
                    // same five fields, but one CIRCULAR template, both primers at one locus,
                    // and a circular product.
                    case "QuickChange":
                        if (tokens.length < 5) {
                            throw new Error("QuickChange step requires 5 fields: QuickChange ForwardPrimer ReversePrimer Template Output");
                        }
                        step.forward_oligo = tokens[1];
                        step.reverse_oligo = tokens[2];
                        step.template = tokens[3];
                        step.output = tokens[4];
                        break;

                    case "Klenow":
                        if (tokens.length < 4) {
                            throw new Error("Klenow step requires 4 fields: Klenow ForwardOligo ReverseOligo Output");
                        }
                        step.forward_oligo = tokens[1];
                        step.reverse_oligo = tokens[2];
                        step.templates = [];
                        step.output = tokens[tokens.length - 1];
                        break;

                    case "Gibson":
                        if (tokens.length < 3) {
                            throw new Error("Gibson step requires at least 3 fields: Gibson Fragment1 [Fragment2 ...] Output");
                        }
                        step.output = tokens[tokens.length - 1];
                        step.dnas = tokens.slice(1, tokens.length - 1);
                        break;

                    case "GoldenGate":
                        if (tokens.length < 4) {
                            throw new Error("GoldenGate step requires at least 4 fields: GoldenGate Fragment1 [Fragment2 ...] Enzyme Output");
                        }
                        step.output = tokens[tokens.length - 1];
                        step.dnas = tokens.slice(1, tokens.length - 2);
                        step.enzyme = tokens[tokens.length - 2];
                        break;

                    case "Ligate":
                        if (tokens.length < 3) {
                            throw new Error("Ligate step requires at least 3 fields: Ligate Fragment1 [Fragment2 ...] Output");
                        }
                        step.output = tokens[tokens.length - 1];
                        step.dnas = tokens.slice(1, tokens.length - 1);
                        break;

                    case "Phosphorylate":
                    case "Dephosphorylate":
                        // Required format: Phosphorylate DNA Output
                        if (tokens.length < 3) {
                            throw new Error(`${normalizedOp} step requires 3 fields: ${normalizedOp} DNA Output`);
                        }
                        step.dna = tokens[1];
                        step.output = tokens[tokens.length - 1];
                        break;

                    case "Digest":
                        // Required format: Digest DNA Enzymes FragSelect Output
                        if (tokens.length < 5) {
                          throw new Error("Digest step requires 5 fields: Digest DNA Enzymes FragSelect Output");
                        }
                        step.dna = tokens[1];
                        step.enzymes = tokens[2].split(',');
                        step.fragselect = parseInt(tokens[3], 10);
                        if (Number.isNaN(step.fragselect)) {
                          throw new Error("Digest step: FragSelect must be an integer (0-based)");
                        }
                        step.output = tokens[tokens.length - 1];
                        break;

                    case "Transform":
                        step.dna = tokens[1];
                        step.output = tokens[tokens.length - 1];

                        const remaining = tokens.slice(2, tokens.length - 1);

                        // EVERY ANTIBIOTIC THE PLANNER KNOWS MUST BE RECOGNISED HERE, because
                        // a token this table does not hold is never assigned to
                        // `step.antibiotics` at all — it falls through as an unrecognised
                        // word, and the planner downstream then reports "could not read which
                        // antibiotic this selects for" about a construction file that named
                        // one plainly. Two tables for one fact, drifted ten entries one way
                        // and two the other.
                        //
                        // Found 2026-09-11 by a domain that had never been planned before:
                        // erythromycin is THE selection marker for L. lactis, so every
                        // construction file in that project failed the same way while spec and
                        // kan worked. tests/antibiotics-agree.test.js now fails if the sets
                        // part again.
                        //
                        // The canonical VALUES differ between the two on purpose and are not
                        // merged: this file calls ampicillin "amp", the planner calls it
                        // "carb" because the lab uses carbenicillin in its place. What has to
                        // agree is what is RECOGNISED, not what it is called.
                        const knownAntibiotics = {
                          "kan": "kan",
                          "kanamycin": "kan",
                          "cam": "cam",
                          "chlor": "cam",
                          "cm": "cam",
                          "chloramphenicol": "cam",
                          "amp": "amp",
                          "ampicillin": "amp",
                          "carb": "carb",
                          "carbenicillin": "carb",
                          "spec": "spec",
                          "sp": "spec",
                          "spectinomycin": "spec",
                          "erm": "erm",
                          "ery": "erm",
                          "erythromycin": "erm",
                          "tet": "tet",
                          "tetracycline": "tet",
                          "gen": "gen",
                          "gentamicin": "gen"
                        };

                        for (const token of remaining) {
                          const lower = token.toLowerCase();
                          if (!step.strain && /^[\w\-\.]+$/.test(token)) {
                            step.strain = token;
                          } else if (!step.antibiotics && knownAntibiotics[lower]) {
                            step.antibiotics = knownAntibiotics[lower];
                          } else if (!step.temperature && !isNaN(parseFloat(token))) {
                            step.temperature = parseFloat(token);
                          } else if (token.trim()) {
                            // AN EMPTY FIELD IS NOT AN UNRECOGNISED WORD, which is why this is
                            // guarded. A line with the antibiotic cell left blank names nothing
                            // and is the case `transformRecovery.unreadable` exists for; a line
                            // with a WORD in it that is not an antibiotic is a different thing,
                            // and collapsing the two is what this branch stops.
                            //
                            // A TOKEN NOBODY COULD USE IS KEPT, NOT DROPPED. `remaining` is the
                            // middle of the line — strain, antibiotic, temperature — so anything
                            // left over after those three is a word this reader did not understand
                            // in a position where it had to.
                            //
                            // It used to fall off the end of this loop in silence, and the planner
                            // downstream reported "could not read which antibiotic" — which is the
                            // same sentence it produces for a line with NO antibiotic on it at
                            // all. Two different situations collapsing into one message, and the
                            // one that mattered was invisible. JCA, 2026-09-17: *"If the
                            // antibiotic field is like 'Bubba' instead of 'Carb', it is not even
                            // parsible as a CF."*
                            (step.unrecognized || (step.unrecognized = [])).push(token);
                          }
                        }
                        break;
                }

                steps.push(step);
            } else {
                let name, sequence;
                if (knownTypes.includes(keyword)) {
                    name = tokens[1];
                    sequence = tokens.slice(2).join('');
                } else {
                    name = tokens[0];
                    sequence = tokens.slice(1).join('');
                }

                if (sequenceDataRegex.test(sequence)) {
                    switch (keyword) {
                        case "plasmid":
                            sequences[name] = plasmid(sequence.toUpperCase());
                            break;
                        case "oligo":
                            sequences[name] = oligo(sequence.toUpperCase());
                            break;
                        case "dsdna":
                            sequences[name] = dsDNA(sequence.toUpperCase());
                            break;
                        default:
                            sequences[name] = oligo(sequence.toUpperCase());
                            break;
                    }
                } else {
                    throw new Error(`Invalid sequence format: "${sequence}"`);
                }
            }
        } catch (err) {
            throw new Error(`Error parsing line ${i + 1}: "${preprocessedData[i].join(' ')}"\nReason: ${err.message}`);
        }
    }
    return { steps, sequences };
}

/**
 * The legacy exact 3' probe length. It is no longer how annealing is decided -
 * that is findAnnealSite in C6-Anneal.js - but it is still the probe used to
 * ask which subpool of a library a primer selects (refineTemplateFor), and the
 * length quoted back in a no-anneal error so the message shows a readable piece
 * of the oligo. It was a bare 18 in four places; CFS has no equivalent.
 */
const EXACT_PROBE_LENGTH = 18;

/**
 * PCR function predicts the sequence of a PCR product by inputting forward oligo sequence, reverse oligo sequence, and template sequence.
 *
 * The algorithm assumes that the last 18 bp on the 3' end of the oligos exactly match the template, but the 5' end of the oligos may not match.
 * The function first identifies where the forward oligo will anneal to the template by looking for the 18 bp match.
 * It then rotates the template sequence such that it begins with the annealing region of the forward oligo.
 * Then it looks for the annealing site of the reverse oligo by invoking the function revcomp(sequence) which inputs the reverse oligo sequence 
 * and outputs the reverse complement. 
 * The first 18 bp of that revcomp sequence should match the template where it will anneal.
 * Based on the indices of the annealing sites, the final PCR product is calculated from the entire forward sequence, the region between the 
 * annealing regions on the rotated template, and the entire reverse complement of the reverse oligo
 *
 * @param {string} forwardSeq - The forward oligo sequence.
 * @param {string} reverseSeq - The reverse oligo sequence.
 * @param {string} templateSeq - The template sequence.
 *
 * @returns {string} finalProduct - The predicted PCR product.
 */
/**
 * How many thermal cycles the pool is allowed before not converging is called an error, and how
 * many distinct strands it may hold. docs/PCR-MULTITEMPLATE-SPEC.md.
 */
export const MAX_CYCLES = 30;
export const MAX_POOL = 4000;

/**
 * One extension: primer `P` anneals to strand `S` and is extended along it.
 *
 * `findAnnealSite` takes the strand the oligo MATCHES, and a primer base-pairs with `S`, so the
 * question is asked on `revcomp(S)`. If the primer's 3'-terminal base sits at index `i` there,
 * the product is the whole primer (5' tail included) followed by everything downstream.
 */
function extendOn(primerSeq, strandSeq) {
  if (primerSeq === strandSeq) return null;          // a strand does not prime itself
  const matching = revcomp(strandSeq);
  let site;
  try {
    site = findAnnealSite(primerSeq, matching);
  } catch (e) {
    // Two hot sites on one strand is cross-priming, and findAnnealSite throws for it
    // (docs/PCR-ANNEAL-SPEC.md). In a pool that is a fact about this PAIR; it is re-thrown with
    // the pair named, because "the reverse oligo is ambiguous" is useless without saying on what.
    throw new Error(`Ambiguous annealing in the pool: ${e.message}`);
  }
  if (!site) return null;
  const tail = matching.slice(site.index + 1);
  if (!tail) return null;                            // already at the 3' end: nothing to copy
  return primerSeq + tail;
}

/**
 * PCR OVER A POOL OF STRANDS: SOE (N fragments), PCA (an oligo pool) and Klenow (no template at
 * all) are this function with a different template list, and that is the whole of the difference.
 * docs/PCR-MULTITEMPLATE-SPEC.md governs it.
 *
 * The loop is deliberately NOT CFS's. CFS drops the strand pool each round and never checks for
 * convergence; a four-fragment SOE needs round 1's chimera and the original fragments present
 * together in round 2, so dropping the pool is why CFS's own four-fragment case fails. Here the
 * pool only grows, the loop stops at a real fixed point, and more than one full-length species
 * is an error rather than a first-one-wins.
 */
function pcrOverPool(forwardSeq, reverseSeq, templates) {
  const fwd = forwardSeq.toUpperCase();
  const rev = reverseSeq.toUpperCase();
  const revRC = revcomp(rev);

  // The starting pool: both primers, and both strands of every double-stranded template. An
  // oligo in a PCA pool is single-stranded and contributes only itself.
  const pool = new Set([fwd, rev]);
  for (const t of templates) {
    if (t.isCircular) {
      throw new Error('A circular template cannot go in the multi-template pool: extension along '
        + 'a circle does not terminate. Simulate a plasmid as a single template, which rotates it '
        + 'into a linear window first (docs/PCR-MULTITEMPLATE-SPEC.md).');
    }
    const seq = t.sequence.toUpperCase();
    pool.add(seq);
    if (t.isDoubleStranded) pool.add(revcomp(seq));
  }

  let cycles = 0;
  for (; cycles < MAX_CYCLES; cycles++) {
    const strands = [...pool];
    const made = [];
    for (const primer of strands) {
      for (const strand of strands) {
        const product = extendOn(primer, strand);
        if (product && !pool.has(product)) made.push(product);
      }
    }
    if (made.length === 0) break;                    // THE CONVERGENCE CHECK
    for (const m of made) pool.add(m);
    if (pool.size > MAX_POOL) {
      throw new Error(`The strand pool passed ${MAX_POOL} distinct species after ${cycles + 1} `
        + 'cycles without converging. That is not a reaction with a product to report.');
    }
  }
  if (cycles >= MAX_CYCLES) {
    throw new Error(`The strand pool was still producing new species after ${MAX_CYCLES} cycles, `
      + `so it has no fixed point; ${pool.size} distinct strands. Returning whatever happened to `
      + 'be in the pool would be a guess (docs/PCR-MULTITEMPLATE-SPEC.md).');
  }

  // THE PRODUCT IS THE STRAND CARRYING BOTH PRIMERS — that is what an exponentially amplified
  // species is. Anything else in the pool is a single-primer extension, which accumulates
  // linearly and is not a band.
  const products = [...pool].filter((p) => p.startsWith(fwd) && p.endsWith(revRC));

  if (products.length === 0) {
    throw new Error('No product: after ' + cycles + ' cycles the pool holds ' + pool.size
      + ' distinct strands and none of them carries both primers. The templates may not overlap, '
      + 'or an oligo may not anneal above ' + TM_FLOOR + ' C.');
  }
  if (products.length > 1) {
    const lengths = products.map((p) => p.length).sort((a, b) => a - b);
    throw new Error('More than one product: ' + products.length + ' distinct strands carry both '
      + 'primers, of lengths ' + lengths.join(', ') + '. That is two or more bands on a gel, and '
      + 'reporting the first would be reporting half the truth (docs/PCR-MULTITEMPLATE-SPEC.md).');
  }
  return dsDNA(products[0]);
}

function PCR(forwardOligo, reverseOligo, template) {
  // Validate that forward and reverse are single-stranded
  if (forwardOligo.isDoubleStranded) {
    throw new Error('Forward oligo must be single-stranded');
  }
  if (reverseOligo.isDoubleStranded) {
    throw new Error('Reverse oligo must be single-stranded');
  }

  // A LIST OF TEMPLATES IS THE WHOLE OF WHAT MAKES THIS AN SOE, A PCA OR A KLENOW.
  // docs/PCR-MULTITEMPLATE-SPEC.md. A single template stays on the path below, which rotates a
  // circle into a linear window and carries library slots through; a list (including the empty
  // list, which is Klenow) goes to the strand pool.
  if (Array.isArray(template)) {
    if (template.length === 1) return PCR(forwardOligo, reverseOligo, template[0]);
    return pcrOverPool(forwardOligo.sequence, reverseOligo.sequence, template);
  }

  // Pull sequences from Polynucleotides
  const forwardSeq = forwardOligo.sequence;
  const reverseSeq = reverseOligo.sequence;
  let templateSeq = template.sequence;

  // WHERE THE OLIGOS ANNEAL, docs/PCR-ANNEAL-SPEC.md.
  //
  // This used to be `templateSeq.indexOf(forwardSeq.slice(-18))`: an exact
  // 18 nt 3' match or nothing. A mutagenic primer, which is the whole point of
  // QuickChange and most of SOE, has its mismatch inside those 18 nt and was
  // reported as not annealing at all. findAnnealSite seeds on an exact 6 nt 3'
  // match, realigns the last 40 nt with Smith-Waterman and scores the duplex by
  // nearest-neighbour Tm, so a mismatched primer anneals exactly when it is hot
  // enough to prime, and two hot sites throw instead of the first one winning.
  const isCircular = !!template.isCircular;

  // A CIRCULAR TEMPLATE HAS NO END. Its origin is an arbitrary index in a
  // string, so a primer straddling it used to fail with "does not exactly
  // anneal". Searching the doubled sequence puts every such site in one piece;
  // the hit is mapped back into the real coordinates.
  const findOn = (seq, oligoSeq) => {
    const site = findAnnealSite(oligoSeq, isCircular ? seq + seq : seq,
                                isCircular ? { period: seq.length } : {});
    if (!site) return null;
    return { ...site, index: isCircular ? site.index % seq.length : site.index };
  };

  let usedRevcomp = false;
  let fsite = findOn(templateSeq, forwardSeq);
  if (!fsite) {
    const rcTemplate = revcomp(templateSeq);
    usedRevcomp = true;
    fsite = findOn(rcTemplate, forwardSeq);
    if (!fsite) {
      const refined = refineTemplateFor(template, forwardSeq, 'forward');
      if (refined) return PCR(forwardOligo, reverseOligo, refined);
      throw new Error(slotNote(template, 'Forward') + "Forward oligo does not anneal to the template above " + TM_FLOOR + " C.\nForward oligo (3' end): " + displaySeq(forwardSeq.slice(-EXACT_PROBE_LENGTH)) + "\nTemplate: " + displaySeq(templateSeq));
    }
    templateSeq = rcTemplate;
  }

  // ROTATE ONLY A CIRCLE. The old code rotated unconditionally, so a LINEAR
  // template whose reverse site lies 5' of the forward site wrapped around the
  // end and returned a product for a reaction that cannot happen.
  const templateLength = templateSeq.length;
  const forwardStart = fsite.index - fsite.anneal.length + 1;
  const rotation = isCircular ? ((forwardStart % templateLength) + templateLength) % templateLength : 0;
  const rotatedTemplate = isCircular
    ? templateSeq.slice(rotation) + templateSeq.slice(0, rotation)
    : templateSeq;
  const forwardEnd = fsite.index - rotation;   // last template base the forward oligo covers

  // Find reverse complement of reverse oligo
  var reverseComp = revcomp(reverseSeq);

  // The reverse oligo anneals to the other strand, so it is searched on the
  // reverse complement of the (rotated) template; its 3' end there is the
  // LEFTMOST base of its footprint here.
  const rcRotated = revcomp(rotatedTemplate);
  const rsite = findOn(rcRotated, reverseSeq);
  if (!rsite) {
    // The reverse primer may be selecting a subpool. Refining removes one slot, so this recursion
    // is bounded by the number of slots and cannot loop.
    const refined = refineTemplateFor(template, reverseSeq, 'reverse');
    if (refined) return PCR(forwardOligo, reverseOligo, refined);
    throw new Error(slotNote(template, 'Reverse') + "Reverse oligo does not anneal to the template above " + TM_FLOOR + " C.\nReverse oligo (3' end): " + displaySeq(reverseSeq.slice(-EXACT_PROBE_LENGTH)) + "\nRotated template: " + displaySeq(rotatedTemplate));
  }
  const reverseStart = rotatedTemplate.length - 1 - rsite.index;

  if (reverseStart < forwardEnd + 1) {
    throw new Error("The reverse oligo anneals 5' of the forward oligo on a linear template, " +
      "so no product is amplified. Forward 3' end at " + forwardEnd + ", reverse site at " +
      reverseStart + ".");
  }

  // Concatenate entire forward oligo, region between annealing regions on rotated template, and entire reverse complement of reverse oligo
  var finalProduct = forwardSeq + rotatedTemplate.slice(forwardEnd + 1, reverseStart) + reverseComp;

  console.log("PCR returning product")

  // Wrap result as a double-stranded DNA polynucleotide
  const product = dsDNA(finalProduct);

  // ---- A LIBRARY IN MUST BE A LIBRARY OUT, docs/OLIGOPOOL-SPEC.md §5.3 --------------------
  // Without this the amplicon comes back as an ordinary N-bearing molecule: the bases are right
  // and everything that made it a pool -- which regions vary, what they may contain, how many
  // members there are -- is gone. The next step in the construction file then treats a library as
  // one sequence, and nothing anywhere says otherwise. **Losing the metadata is worse than losing
  // the bases, because it fails silently.**
  //
  // The template may have been reverse-complemented and is always rotated, so the slots are
  // carried through both before being cut to the amplicon and shifted past the forward oligo.
  if (hasSlots(template)) {
    let sl = template.slots;
    if (usedRevcomp) sl = slotsAfterRevcomp(sl, template.sequence.length);
    if (rotation) sl = slotsAfterRotate(sl, rotation, templateLength);
    const kept = sliceSlots({ slots: sl, sequence: rotatedTemplate }, forwardEnd + 1, reverseStart);
    carry(product, {
      slots: kept && kept.map((x) => ({ ...x, start: x.start + forwardSeq.length,
                                              end: x.end + forwardSeq.length })),
      occupancy: template.occupancy,
    });
  }

  return product;
}

// ---- QUICKCHANGE ------------------------------------------------------------------------
// docs/QUICKCHANGE-SPEC.md. Site-directed mutagenesis on a circular template with two primers
// that carry the mutation and sit at the SAME locus on opposite strands. It is not PCR: nothing
// amplifies exponentially, no primer-binding site is ever created on a product strand, and the
// product is a (nicked) circle the length of the template plus whatever the primers inserted or
// deleted. So it does not go through PCR()'s rotate/extend path; it is a substitution on a
// circle, and the two primers are two independent readings of the same answer.

/** The longest insertion or deletion a QuickChange primer pair may write. */
const QC_MAX_INDEL = 60;
/** Bases of EXACT 5' homology needed to place an oligo's 5' end on the template. */
const QC_MIN_ANCHOR = 8;

/** Circular slice: `len` bases of `seq` starting at `start`, wrapping. */
function circSlice(seq, start, len) {
  const L = seq.length;
  const s = ((start % L) + L) % L;
  if (s + len <= L) return seq.slice(s, s + len);
  return seq.slice(s) + seq.slice(0, len - (L - s));
}

/** Is circular index `x` inside the forward interval of `len` bases starting at `start`? */
function circContains(start, len, x, L) {
  const d = ((x - start) % L + L) % L;
  return d < len;
}

/**
 * WHICH TEMPLATE BASES AN OLIGO DISPLACES, when it may carry an indel.
 *
 * The 3' end is already located (`end3`, from findAnnealSite). The only unknown is where the
 * oligo's 5' end sits, and that is exactly what an insertion or deletion changes. A mutagenic
 * oligo is built as [5' homology arm][mutation][3' homology arm], so the right footprint length
 * is the one under which the 5' arm matches the template EXACTLY for as long as possible: a
 * footprint off by the size of the insertion puts the arm out of register and the match collapses
 * to chance length. Ties are refused rather than guessed (a repeat at the locus).
 *
 * @returns {{length:number, start:number, anchor:number}|null}
 */
function qcFootprint(oligo, template, end3) {
  const L = template.length;
  let best = null;
  for (let d = -QC_MAX_INDEL; d <= QC_MAX_INDEL; d++) {
    const len = oligo.length + d;
    if (len < 1 || len >= L) continue;
    const start = ((end3 - len + 1) % L + L) % L;
    let b = 0;
    while (b < len && b < oligo.length && oligo[b] === template[(start + b) % L]) b++;
    if (!best || b > best.anchor || (b === best.anchor && Math.abs(d) < Math.abs(best.d))) {
      best = { length: len, start, anchor: b, d, tied: false };
    } else if (b === best.anchor && Math.abs(d) === Math.abs(best.d)) {
      best.tied = true;
    }
  }
  if (!best || best.anchor < QC_MIN_ANCHOR) return null;
  if (best.tied) return null;
  return best;
}

/** The circle an extending primer makes: the oligo, then the template all the way round. */
function qcCircle(oligo, template, fp) {
  return oligo + circSlice(template, fp.start + fp.length, template.length - fp.length);
}

/**
 * QuickChange(forward_oligo, reverse_oligo, template) -> circular product.
 *
 * Both primers are read, each gives a whole product circle on its own strand, and the two must
 * agree. That agreement IS the enforcement of "the primers' bases win, and the primers must not
 * disagree" (docs/QUICKCHANGE-SPEC.md § 4); there is no path where one primer is believed and
 * the other ignored.
 */
function quickchange(forwardOligo, reverseOligo, template) {
  if (forwardOligo.isDoubleStranded) throw new Error('Forward oligo must be single-stranded');
  if (reverseOligo.isDoubleStranded) throw new Error('Reverse oligo must be single-stranded');
  if (Array.isArray(template)) {
    throw new Error('QuickChange takes one circular template, not a list.');
  }
  if (!template.isCircular) {
    throw new Error('QuickChange needs a circular template: the primers extend around a plasmid '
      + 'and the product is a circle. For a linear template, write the reaction as '
      + 'pcr / phosphorylate / ligate.');
  }
  // A LIBRARY TEMPLATE IS REFUSED, NOT SILENTLY FLATTENED. PCR carries slots through because it
  // knows how the amplicon maps onto them; a mutagenesis that may change the plasmid's length has
  // no such mapping written yet, and dropping the slots would lose a library without saying so
  // (docs/OLIGOPOOL-SPEC.md §5.3).
  if (hasSlots(template)) {
    throw new Error('QuickChange on a library template is not simulated: the product would lose '
      + 'the slots that make it a library. Refine the template to one member first.');
  }

  const T = template.sequence.toUpperCase();
  const L = T.length;
  const Trc = revcomp(T);
  const F = forwardOligo.sequence.toUpperCase();
  const R = reverseOligo.sequence.toUpperCase();

  // A circular template is searched doubled, as PCR does, so a primer straddling the origin is
  // one site rather than none; `period` keeps it from being counted twice.
  const findOn = (seq, oligoSeq) => {
    const site = findAnnealSite(oligoSeq, seq + seq, { period: seq.length });
    return site ? site.index % seq.length : null;
  };

  const fEnd = findOn(T, F);
  if (fEnd === null) {
    throw new Error("Forward oligo does not anneal to the template above " + TM_FLOOR + " C.");
  }
  const rEndRc = findOn(Trc, R);
  if (rEndRc === null) {
    throw new Error("Reverse oligo does not anneal to the template above " + TM_FLOOR + " C.");
  }

  const fFp = qcFootprint(F, T, fEnd);
  if (!fFp) {
    throw new Error("Cannot place the forward oligo's 5' end on the template: no footprint gives "
      + QC_MIN_ANCHOR + " bases of exact 5' homology, or two give the same. A QuickChange primer "
      + "is [5' arm][mutation][3' arm]; this one has no unambiguous 5' arm.");
  }
  const rFp = qcFootprint(R, Trc, rEndRc);
  if (!rFp) {
    throw new Error("Cannot place the reverse oligo's 5' end on the template: no footprint gives "
      + QC_MIN_ANCHOR + " bases of exact 5' homology, or two give the same.");
  }

  // THE TWO PRIMERS MUST SIT AT THE SAME LOCUS. Back-to-back primers are a different reaction
  // (KLD), which C6 already simulates with operations it has, so it is named rather than
  // approximated (docs/QUICKCHANGE-SPEC.md § 2).
  const rStartT = (((L - (rFp.start + rFp.length)) % L) + L) % L;
  const overlaps = circContains(fFp.start, fFp.length, rStartT, L)
                || circContains(fFp.start, fFp.length, (rStartT + rFp.length - 1) % L, L)
                || circContains(rStartT, rFp.length, fFp.start, L)
                || circContains(rStartT, rFp.length, (fFp.start + fFp.length - 1) % L, L);
  if (!overlaps) {
    throw new Error('These primers do not overlap on the template: the forward footprint is '
      + `${fFp.start}..${(fFp.start + fFp.length - 1) % L} and the reverse footprint is `
      + `${rStartT}..${(rStartT + rFp.length - 1) % L}. Back-to-back primers are a KLD, not a `
      + 'QuickChange. Write it as pcr / phosphorylate / ligate.');
  }

  const circF = qcCircle(F, T, fFp);
  const circRonT = revcomp(qcCircle(R, Trc, rFp));
  if (circF.length !== circRonT.length || !(circF + circF).includes(circRonT)) {
    throw new Error('The two QuickChange primers disagree about the product. The forward primer '
      + `gives a ${circF.length} bp circle and the reverse primer gives a ${circRonT.length} bp `
      + 'circle that is not the same molecule. Both primers carry the mutation, so they must '
      + 'spell it the same way.');
  }

  // KEEP THE TEMPLATE'S ORIGIN where the footprint does not straddle it, so the product's
  // coordinates still line up with the plasmid the user handed in. When it does straddle the
  // origin there is no such index to keep and the product begins at the forward primer.
  const noWrap = fFp.start + fFp.length <= L;
  const sequence = noWrap
    ? T.slice(0, fFp.start) + F + T.slice(fFp.start + fFp.length)
    : circF;
  return plasmid(sequence);
}

/**
 * Every restriction enzyme C6 can simulate, with its recognition sequence and where it cuts —
 * the table GoldenGate, Digest and silent site removal (removeSites) all read. An enzyme that is
 * not here cannot appear in a construction file C6 simulates, and that is a different problem
 * from a missing sequence: it is fixed by adding a row here, not by adding a file to a project.
 *
 * `cut5`/`cut3` are offsets from the end of the recognition site, so a Type IIS enzyme that cuts
 * away from its site (BseRI is GAGGAG(10/8)) is written with both offsets positive, and a
 * palindromic cutter that cuts inside its own site with both negative.
 *
 * Ask this table rather than keeping a second list of enzyme names anywhere: `bin/c6-sim` kept
 * four of them by hand and reported BseRI as an input with no sequence for as long as it did.
 */
const simRestrictionEnzymes = {
    AarI: {recognitionSequence: "CACCTGC", cut5: 4, cut3: 8},
    BbsI: {recognitionSequence: "GAAGAC", cut5: 2, cut3: 6},
    BsaI: {recognitionSequence: "GGTCTC", cut5: 1, cut3: 5},
    BsmBI: {recognitionSequence: "CGTCTC", cut5: 1, cut3: 5},
    SapI: {recognitionSequence: "GCTCTTC", cut5: 1, cut3: 4},
    BseRI: {recognitionSequence: "GAGGAG", cut5: 10, cut3: 8},
    BamHI: {recognitionSequence: "GGATCC", cut5: -5, cut3: -1},
    BglII: {recognitionSequence: "AGATCT", cut5: -5, cut3: -1},
    EcoRI: {recognitionSequence: "GAATTC", cut5: -5, cut3: -1},
    XhoI: {recognitionSequence: "CTCGAG", cut5: -5, cut3: -1},
    SpeI: {recognitionSequence: "ACTAGT", cut5: -5, cut3: -1},
    XbaI: {recognitionSequence: "TCTAGA", cut5: -5, cut3: -1},
    PstI: {recognitionSequence: "CTGCAG", cut5: -1, cut3: -5},
    NcoI: {recognitionSequence: "CCATGG", cut5: -5, cut3: -1},

}

//Calculate the reverse complement of the recognition sequence as well as
//whether the sticky end generated is a 5' extension (true) or 3' (false)
for (const enzName in simRestrictionEnzymes) {
  const enzyme = simRestrictionEnzymes[enzName];
  enzyme.recognitionRC = revcomp(enzyme.recognitionSequence);
  enzyme.isFivePrime = enzyme.cut5 < enzyme.cut3;
}

// Helper for Golden Gate assembly: sort and validate fragments by sticky ends
function sortAndValidateGoldenGateFragments(digestionFragments) {
  // Sort the digestion fragments based on the sticky ends
  digestionFragments.sort((a, b) => {
    if (a.stickyEnd5 === b.stickyEnd3) {
      return 0;
    }
    else if (a.stickyEnd5 < b.stickyEnd3) {
      return -1;
    }
    else {
      return 1;
    }
  });

  // Validate that all sticky ends are non-palindromic
  digestionFragments.forEach(fragment => {
    if (isPalindromic(fragment.stickyEnd5) || isPalindromic(fragment.stickyEnd3)) {
      throw new Error(`Palindromic sticky ends found in fragment ${fragment.fragment}`);
    }
  });

  // Check if there is a way to assemble the fragments without including all the fragments
  if (digestionFragments.length > 1) {
    const stickyEndCounts = {};

    digestionFragments.forEach(fragment => {
      if (!stickyEndCounts.hasOwnProperty(fragment.stickyEnd5)) {
        stickyEndCounts[fragment.stickyEnd5] = { count5: 0, count3: 0 };
      }
      if (!stickyEndCounts.hasOwnProperty(fragment.stickyEnd3)) {
        stickyEndCounts[fragment.stickyEnd3] = { count5: 0, count3: 0 };
      }
      stickyEndCounts[fragment.stickyEnd5].count5++;
      stickyEndCounts[fragment.stickyEnd3].count3++;
    });

    for (const stickyEnd in stickyEndCounts) {
      if (stickyEndCounts[stickyEnd].count5 > 1 || stickyEndCounts[stickyEnd].count3 > 1) {
        throw new Error('Some fragments have the same sticky ends, which can lead to incorrect assemblies');
      }
    }
  }

  // Validate that the sticky ends match between fragments
  for (var i = 0; i < digestionFragments.length - 1; i++) {
    if (digestionFragments[i].stickyEnd3 !== digestionFragments[i + 1].stickyEnd5) {
      throw new Error(`Error: Sticky ends do not match between fragments 
        ${digestionFragments[i].fragment} and ${digestionFragments[i + 1].fragment}`);
    }
  }
  if (digestionFragments[0].stickyEnd5 !== digestionFragments[digestionFragments.length - 1].stickyEnd3) {
    throw new Error(`Error: Sticky ends do not match between first and last fragments 
      ${digestionFragments[0].fragment} and ${digestionFragments[digestionFragments.length - 1].fragment}`);
  }
}

/**
 * Prefix a failed-annealing message when the template is a library, because the two situations read
 * identically and only one of them is the user's fault.
 *
 * **A PRIMER THAT TARGETS A VARIABLE REGION CANNOT ANNEAL HERE, AND THAT IS CORRECT.** Matching is
 * exact and a slot carries N, which matches nothing — so `PCR G00101 T3A_R Tlib3` fails, and the
 * bare message says the oligo "does not exactly anneal", which reads as a bad primer. It is not:
 * T3A_R is the right primer for a subpool, and resolving it means refining that slot against its
 * bin, which is not implemented (docs/OLIGOPOOL-SPEC.md §5.2).
 *
 * Sending somebody to fix a correct oligo is the failure this prefix exists to prevent.
 *
 * The converse needs no guard at all: because matching is exact, a SUCCESSFUL anneal is provably
 * outside every slot, so PCR needs no footprint assertion on the path where it works.
 */
function slotNote(template, which) {
  if (!hasSlots(template)) return '';
  const names = template.slots.map((s) => `"${s.name}"`).join(', ');
  return `This template is a library with ${template.slots.length} variable slot(s): ${names}.\n` +
         `If the ${which.toLowerCase()} oligo anneals inside one of them it selects a subset of the ` +
         `pool, which C6 cannot yet resolve — see docs/OLIGOPOOL-SPEC.md §5.2. Refine the slot, or ` +
         `simulate against one member. The oligo is not necessarily wrong.\n\n`;
}

/**
 * PASS 2 of docs/OLIGOPOOL-SPEC.md §5: a primer that cannot anneal to the skeleton may be targeting
 * a variable region. Find which slot, resolve it, and hand back a narrowed pool to try again.
 *
 * JCA's algorithm: *"if we used a subpool oligo, the pcr wouldn't hit, so it tries the next
 * grouping... Basically, it finds what's in the bin that does amplify, and constructs that as the
 * product."*
 *
 * Returns a refined template, or null if refinement does not apply — in which case the caller
 * raises its ordinary no-anneal error, because "this primer matches nothing" is a real answer.
 *
 * **MORE THAN ONE MATCHING VALUE THROWS RATHER THAN PICKING ONE.** That is cross-priming: the
 * primer selects two subpools and the product is twice the pool anyone intended. Choosing the
 * first would report half the truth with no sign anything was wrong, which is the failure the
 * whole apparatus exists to catch.
 */
function refineTemplateFor(template, oligoSeq, which) {
  if (!hasSlots(template)) return null;
  const anneal = oligoSeq.slice(-EXACT_PROBE_LENGTH).toUpperCase();
  const found = refineForPrimer(template, anneal);
  if (!found.length) return null;

  if (found.length > 1) {
    throw new Error(
      `The ${which} oligo binds inside more than one variable region — ` +
      found.map((f) => `"${f.slot}"`).join(', ') + `. Which members amplify is then not a ` +
      `property of one slot, and no single product is returned. See docs/OLIGOPOOL-SPEC.md §5.2.`
    );
  }
  const { slot, values } = found[0];
  if (values.length > 1) {
    throw new Error(
      `The ${which} oligo binds ${values.length} different values of variable region "${slot}", ` +
      `so it selects ${values.length} subpools rather than one. This is cross-priming: the ` +
      `product would be that many times the pool intended, and reporting the first match would ` +
      `hide it. See docs/OLIGOPOOL-SPEC.md §5.2.`
    );
  }
  return refineTo(template, slot, values[0]);
}

/**
 * Simulates ligation of Polynucleotides by matching sticky ends.
 * 
 * If there is one fragment, attempts to circularize it by joining its own ends.
 * If there are multiple fragments, iteratively ligates compatible ends
 * and attempts to circularize at the end.
 *
 * @param {Array<Polynucleotide>} dnaPolys - Array of Polynucleotide fragments.
 * @returns {Polynucleotide} - The ligated Polynucleotide, either circularized or linear.
 * @throws {Error} - If fragments cannot ligate properly or not all are incorporated.
 */
function ligate(dnaPolys) {
  console.log(dnaPolys);
  // If only one fragment, try to circularize
  if (dnaPolys.length === 1) {
    const poly = dnaPolys[0];
    const circularized = ligateEnds(poly);
    if (!circularized) {
      throw new Error("Single fragment does not circularize");
    }
    return circularized;
  }

  // Build a map from 5' sticky end to polynucleotide (and its reverse complement)
  const fiveToPoly = {};
  for (const poly of dnaPolys) {
    fiveToPoly[poly.ext5] = poly;
    // Also add reverse-complement (swap ends)
    const rcPoly = new Polynucleotide(
      poly.sequence,
      poly.ext3, 
      poly.ext5,
      poly.isDoubleStranded,
      poly.isRNA,
      poly.isCircular,
      poly.mod_ext3,
      poly.mod_ext5
    );
    fiveToPoly[rcPoly.ext5] = rcPoly;
  }

  // Find a pair that can be ligated
  let lefty = null;
  for (const poly of dnaPolys) {
    const righty = fiveToPoly[poly.ext3];
    if (righty && join(poly, righty)) {
      lefty = poly;
      break;
    }
  }
  if (!lefty) {
    throw new Error("No valid ligation junctions found");
  }

  // Iteratively join fragments
  while (true) {
    const circularized = ligateEnds(lefty);
    if (circularized) {
      lefty = circularized;
      break;
    }
    const righty = fiveToPoly[lefty.ext3];
    if (!righty) {
      break;
    }
    const product = join(lefty, righty);
    if (!product) {
      break;
    }
    lefty = product;
    // Remove righty from fiveToPoly so we don't re-use it
    delete fiveToPoly[righty.ext5];
  }

  // Check that all input fragments are incorporated
  for (const poly of dnaPolys) {
    if (!lefty.sequence.includes(poly.sequence)) {
      throw new Error("Not all input fragments incorporated into ligation product");
    }
  }
  return lefty;
}

// Helper to join two Polynucleotides if their ends are compatible and have proper modifications
function join(lefty, righty) {
  // At least one end must be phosphorylated
  const hasPhosphate = (lefty.mod_ext3 === 'phos5') || (righty.mod_ext5 === 'phos5');
  if (!hasPhosphate) return null;
  // Both ends must be valid
  const validMods = ['phos5', 'hydroxyl'];
  if (!validMods.includes(lefty.mod_ext3) || !validMods.includes(righty.mod_ext5)) return null;
  // Join the sequences, removing any dashes in sticky ends
  const newseq = lefty.sequence + lefty.ext3.replace("-", "") + righty.sequence;
  const joined = new Polynucleotide(
    newseq,
    lefty.ext5,
    righty.ext3,
    true,
    false,
    false,
    lefty.mod_ext5,
    righty.mod_ext3
  );
  // The sticky end sits between the two bodies and belongs to neither's slot space, so it is pad.
  return carry(joined, concatSlots([
    { poly: lefty, pad: lefty.ext3.replace("-", "").length },
    { poly: righty },
  ]));
}

// Helper to circularize a Polynucleotide if its ends are compatible and have proper modifications
function ligateEnds(poly) {
  // At least one end must be phosphorylated
  const hasPhosphate = (poly.mod_ext3 === 'phos5') || (poly.mod_ext5 === 'phos5');
  if (!hasPhosphate) return null;
  // Both ends must be valid
  const validMods = ['phos5', 'hydroxyl'];
  if (!validMods.includes(poly.mod_ext5) || !validMods.includes(poly.mod_ext3)) return null;
  // Ends must match (ignoring dashes, case-insensitive)
  if (poly.ext5.toUpperCase().replace("-", "") !== poly.ext3.toUpperCase().replace("-", "")) return null;
  let sticky = poly.ext5.replace("-", "");
  return new Polynucleotide(
    sticky + poly.sequence,
    "",
    "",
    true,
    false,
    true,
    'circular',
    'circular'
  );
}

/**
 * The end chemistry both phosphorylation steps change, in one place.
 *
 * `mod_ext5` and `mod_ext3` each describe the 5' phosphate state of ONE strand's 5' end — the
 * coding strand's at `mod_ext5`, the complementary strand's at `mod_ext3`. A kinase or a
 * phosphatase reaches every 5' end in the tube, so on a double-stranded molecule both fields
 * move together; on a single-stranded oligo there is only one 5' end and `mod_ext3` describes
 * nothing, so it is left exactly as it was rather than invented.
 *
 * @param {Polynucleotide|string} polyIn - the DNA to treat.
 * @param {string} mod - 'phos5' or 'hydroxyl'.
 * @param {string} verb - the operation's name, for error messages.
 * @returns {Polynucleotide} a NEW Polynucleotide; the input is not mutated.
 */
function setEndPhosphates(polyIn, mod, verb) {
  const poly = (polyIn && typeof polyIn === 'object') ? polyIn : resolveToPoly(polyIn);

  // A CIRCULAR MOLECULE HAS NO ENDS, so there is nothing for either enzyme to act on. This
  // refuses rather than returning the plasmid unchanged: a construction file that
  // dephosphorylates its vector BEFORE cutting it has a real design error in it — the step does
  // nothing and the vector will still self-ligate — and silently succeeding is how that reaches
  // the bench.
  if (poly.isCircular) {
    throw new Error(`Cannot ${verb} a circular DNA: it has no 5' ends. ` +
                    `Linearize it first (digest), then ${verb} the fragment.`);
  }

  const out = new Polynucleotide(
    poly.sequence,
    poly.ext5,
    poly.ext3,
    poly.isDoubleStranded,
    poly.isRNA,
    false,
    mod,
    poly.isDoubleStranded ? mod : poly.mod_ext3
  );
  // The sequence is untouched, so a library's variable regions fall exactly where they did.
  return carry(out, { slots: poly.slots, occupancy: poly.occupancy });
}

/**
 * Phosphorylate — T4 polynucleotide kinase. Puts a 5' phosphate on every 5' end.
 *
 * This is the K of a KLD, and the reason it is needed: `dsDNA()` builds a PCR product
 * hydroxyl/hydroxyl because polymerase copies from unphosphorylated primers, and `ligate`
 * requires a phosphate at the junction. So `pcr / ligate` fails and `pcr / phosphorylate /
 * ligate` succeeds — which is exactly the difference the bench sees.
 *
 * Idempotent: an end that already carries a phosphate is unchanged, as in the tube.
 *
 * @param {Polynucleotide|string} poly - linear DNA, double- or single-stranded.
 * @returns {Polynucleotide} the same molecule with phos5 ends.
 */
function phosphorylate(poly) {
  return setEndPhosphates(poly, 'phos5', 'phosphorylate');
}

/**
 * Dephosphorylate — rSAP / CIP / antarctic phosphatase. Strips the 5' phosphates.
 *
 * Used on a cut vector so it cannot re-close on itself: `ligate` needs ONE phosphate per
 * junction, so a dephosphorylated vector plus a phosphorylated insert still ligates, while
 * vector-to-vector does not. Both ends hydroxyl is a dead end for self-ligation by design.
 *
 * Idempotent, like its opposite.
 *
 * @param {Polynucleotide|string} poly - linear DNA, double- or single-stranded.
 * @returns {Polynucleotide} the same molecule with hydroxyl ends.
 */
function dephosphorylate(poly) {
  return setEndPhosphates(poly, 'hydroxyl', 'dephosphorylate');
}

/**
 * Assembles a set of Polynucleotide objects using the Golden Gate Assembly method.
 * @param {Array<Polynucleotide>} polynucleotides - Array of double-stranded Polynucleotide objects to assemble.
 * @param {string} enzyme - Restriction enzyme name.
 * @returns {Polynucleotide} The assembled Polynucleotide.
 */
function goldengate(polynucleotides, enzyme) {
  // console.log("what's polynucleotidessssss");
  // console.log(polynucleotides);
  // console.log("what's enzymmmme");
  // console.log(enzyme);
  if (!simRestrictionEnzymes.hasOwnProperty(enzyme)) {
    throw new Error(`Enzyme ${enzyme} not found for Golden Gate assembly`);
  }
  // Validate input is array of Polynucleotides
  if (!Array.isArray(polynucleotides)) {
    throw new Error("Input to goldengate must be an array of Polynucleotide objects");
  }
  // Validate all are double-stranded Polynucleotides
  polynucleotides.forEach((poly, idx) => {
    // console.log(poly)
    if (poly.constructor.name !== "Polynucleotide") {
      throw new Error(`Input at index ${idx} is not a Polynucleotide`);
    }
    if (!poly.isDoubleStranded) {
      throw new Error(`Polynucleotide at index ${idx} is not double-stranded`);
    }
  });

  // Get enzyme details
  const enzymeDetails = simRestrictionEnzymes[enzyme];
  const restrictionSequence = enzymeDetails.recognitionSequence;
  const revRestrictionSequence = enzymeDetails.recognitionRC;
  const cut5 = enzymeDetails.cut5;
  const cut3 = enzymeDetails.cut3;

  // WHICH CUT IS THE OUTER ONE DEPENDS ON THE ENZYME, and it is not always cut3.
  // `cut5`/`cut3` are offsets from the end of the recognition site for the top and bottom
  // strands. For a 5' cutter (BsaI, BsmBI, BbsI, SapI, AarI) cut5 < cut3, so the overhang runs
  // from cut5 to cut3 and the double-stranded body starts at cut3. For a 3' cutter (BseRI,
  // GAGGAG(10/8)) the two are the other way round: the overhang runs from cut3 to cut5 and the
  // body starts at cut5. The overhang occupies the same coordinates in TOP-STRAND terms either
  // way, which is why `isFivePrime` changes nothing about the assembled sequence and everything
  // about where the body begins.
  //
  // This used the raw `cut3` for both, so on a 3' cutter the overhang bases sat inside the body
  // AND came back as the sticky end, and the assembly laid them down twice: +4 bp per junction
  // and a wrong sequence at every join. test/C6-Sim-bseri.test.js is the guard.
  const overhangFrom = Math.min(cut5, cut3);   // where the single-stranded region starts
  const bodyFrom = Math.max(cut5, cut3);       // where the duplex body starts

  // Collect digestion fragments
  const digestionFragments = [];
  polynucleotides.forEach((poly, idx) => {
    const sequence = poly.sequence;
    // Find enzyme sites
    const enzymeSites = sequence.split(restrictionSequence).length - 1;
    const revEnzymeSites = sequence.split(revRestrictionSequence).length - 1;
    const enzymeSite = sequence.indexOf(restrictionSequence);
    const revEnzymeSite = sequence.indexOf(revRestrictionSequence);
    if (enzymeSites === 0) {
      throw new Error(`Error: Enzyme site ${restrictionSequence} not found in sequence at index ${idx}: ${displaySeq(sequence)}`);
    }
    if (revEnzymeSites === 0) {
      throw new Error(`Error: Reverse Enzyme site ${revRestrictionSequence} not found in sequence at index ${idx}: ${displaySeq(sequence)}`);
    }
    if (enzymeSites > 1) {
      throw new Error(`Error: More than one forward enzyme site ${restrictionSequence} found in sequence at index ${idx}: ${displaySeq(sequence)}`);
    }
    if (revEnzymeSites > 1) {
      throw new Error(`Error: More than one reverse enzyme site ${revRestrictionSequence} found in sequence at index ${idx}: ${displaySeq(sequence)}`);
    }
    if (revEnzymeSite < enzymeSite) {
      throw new Error(`Error: Reverse enzyme site found before forward enzyme site in sequence at index ${idx}: ${displaySeq(sequence)}`);
    }
    // ---- LIBRARY FOOTPRINT, docs/OLIGOPOOL-SPEC.md §6 and §8.5 -----------------------------
    // Golden Gate's footprint is TWO regions per input: each recognition site through its cut. A
    // slot there makes the cut position or the overhang member-dependent, so there is no single
    // product and nothing is returned.
    if (hasSlots(poly)) {
      assertNoSlotInFootprint(poly, enzymeSite, enzymeSite + restrictionSequence.length + bodyFrom,
        'GoldenGate', `the ${enzyme} site and its cut at index ${idx}`);
      assertNoSlotInFootprint(poly, revEnzymeSite - bodyFrom, revEnzymeSite + revRestrictionSequence.length,
        'GoldenGate', `the reverse ${enzyme} site and its cut at index ${idx}`);

      // **AND THE SITE COUNTS ABOVE ARE THE SKELETON'S, WHICH IS A FLOOR, NOT THE TRUTH.** They ran
      // `indexOf` over a sequence whose slots hold N, and N does not spell the recognition site — so
      // "exactly one forward site" can be true of the skeleton and false of a member. Screening the
      // bins is the only way to know, and by ruling this throws if ANY member fails.
      const findings = screenBinsForSite(poly, [restrictionSequence, revRestrictionSequence]);
      if (findings.length) {
        throw new Error(describeSiteFindings(findings, enzyme, 'GoldenGate'));
      }
    }

    // Extract the cut fragment, stickyEnd5 and stickyEnd3
    const cutFragment = sequence.substring(enzymeSite + restrictionSequence.length + bodyFrom, revEnzymeSite - bodyFrom);
    const stickyEnd5 = sequence.substring(enzymeSite + restrictionSequence.length + overhangFrom, enzymeSite + restrictionSequence.length + bodyFrom);
    const stickyEnd3 = sequence.substring(revEnzymeSite - bodyFrom, revEnzymeSite - overhangFrom);
    // The slots that survive into this fragment, re-based onto it. They travel WITH the fragment
    // because `sortAndValidateGoldenGateFragments` reorders them by sticky end — the order the
    // inputs were written in is not the order they assemble in, and slot offsets computed before
    // the sort would land on the wrong fragment entirely.
    const cutFrom = enzymeSite + restrictionSequence.length + bodyFrom;
    const cutTo = revEnzymeSite - bodyFrom;
    digestionFragments.push({
      fragment: cutFragment,
      stickyEnd5: stickyEnd5,
      stickyEnd3: stickyEnd3,
      slots: hasSlots(poly) ? sliceSlots(poly, cutFrom, cutTo) : null,
      occupancy: poly.occupancy || null,
      ext5: poly.ext5,
      ext3: poly.ext3,
      mod_ext5: poly.mod_ext5,
      mod_ext3: poly.mod_ext3
    });
  });

  // Sort and validate sticky ends
  sortAndValidateGoldenGateFragments(digestionFragments);

  // Assemble the final sequence and determine sticky ends/mods
  let finalSeq = "";
  for (let i = 0; i < digestionFragments.length; i++) {
    finalSeq += digestionFragments[i].stickyEnd5;
    finalSeq += digestionFragments[i].fragment;
  }

  // For ends and modifications: take from first and last fragments
  const ext5 = digestionFragments[0].ext5;
  const ext3 = digestionFragments[digestionFragments.length - 1].ext3;
  const mod_ext5 = digestionFragments[0].mod_ext5;
  const mod_ext3 = digestionFragments[digestionFragments.length - 1].mod_ext3;

  // Determine isCircular based on sticky ends matching.
  //
  // A SINGLE fragment whose two overhangs match closes on itself. That is the ordinary
  // inverse-PCR Golden Gate: one PCR product with the enzyme's sites facing outward, cut at
  // both ends, re-closed into a plasmid. Pimar's Construction of pCSC3 is one of these, and
  // requiring more than one fragment returned its product as a LINEAR 2,924 bp molecule.
  // The fragment count was never the question; whether the ends meet is.
  //
  // A blunt fragment is still not circular: '' === '' is not two ends meeting. For more than
  // one fragment the test is unchanged, blunt case included, so nothing that assembled before
  // assembles differently now.
  const firstEnd = digestionFragments[0].stickyEnd5;
  const isCircular = (
    firstEnd === digestionFragments[digestionFragments.length - 1].stickyEnd3 &&
    (digestionFragments.length > 1 || firstEnd !== '')
  );

  // §5.3 — a library assembled into a plasmid is still a library. Each fragment contributes its
  // sticky end (which belongs to no input's slot space) and then its body, in the SORTED order.
  const ggLib = concatSlots(digestionFragments.flatMap((f) => [
    { pad: f.stickyEnd5.length },
    { poly: { slots: f.slots, sequence: f.fragment, occupancy: f.occupancy } },
  ]));

  // Return as Polynucleotide
  const ggProduct = polynucleotide(
    finalSeq,
    ext5,
    ext3,
    true,
    false,
    isCircular,
    mod_ext5,
    mod_ext3
  );
  return carry(ggProduct, ggLib);
}

// HOW FAR BACK T5 EXONUCLEASE EXPOSES EACH END, and the shortest direct repeat worth naming.
// pCBA11 (CBA-Ligase1, Nov 2026) closed on a 7 bp repeat having lost 59 bp across the join, which
// is where both numbers come from: the window is what was observed to be chewed, the floor is the
// repeat that was observed to be enough. They are a compromise against noise — in random sequence
// a 60 nt window against a 60 nt window throws up a shared 7-mer about once in five fragments,
// and a shared 6-mer about once in one and a half, which is why 6 is not the floor.
const SELF_CLOSURE_WINDOW = 60;
const SELF_CLOSURE_MIN_K = 7;

/**
 * Finds the longest DIRECT repeat shared between a linear fragment's own two ends.
 *
 * A Gibson reaction is not only the assembly you drew. T5 exonuclease chews back the 5' end of
 * every fragment, and any two exposed ends that share sequence can anneal — including the two
 * ends of ONE fragment, which then circularises by itself, eating both of its homology arms on
 * the way. That product needs no second fragment, so it is first order where the assembly you
 * want is second order or worse: diluting the reaction selects FOR it. If the fragment carries a
 * replicon and a marker, as a vector amplicon does, every such event becomes a colony.
 *
 * Only direct repeats count. An inverted repeat anneals a strand to itself and gives a hairpin,
 * not a circle.
 *
 * @param {string} sequence - the fragment's forward strand.
 * @param {{window?: number, minK?: number}} [options] - how far in from each end to look, and the
 *                                                       shortest repeat to report.
 * @returns {{repeat: string, length: number, headStart: number, tailStart: number,
 *            circleLength: number, lost: number}|null} - the longest qualifying repeat, with
 *            0-based positions of its two copies, the size of the circle they would give, and how
 *            many bases that circle loses. `null` when there is none, which is the common case.
 */
function selfClosureRepeat(sequence, { window = SELF_CLOSURE_WINDOW, minK = SELF_CLOSURE_MIN_K } = {}) {
  const seq = String(sequence).toUpperCase();
  const w = Math.min(window, Math.floor(seq.length / 2));
  if (w < minK) return null;

  const head = seq.slice(0, w);
  const tail = seq.slice(seq.length - w);
  const tailOffset = seq.length - w;

  let best = null;
  for (let i = 0; i + minK <= head.length; i++) {
    for (let j = 0; j + minK <= tail.length; j++) {
      let k = 0;
      while (i + k < head.length && j + k < tail.length && head[i + k] === tail[j + k]) k++;
      if (k >= minK && (!best || k > best.length)) {
        best = {
          repeat: head.slice(i, i + k),
          length: k,
          headStart: i,
          tailStart: tailOffset + j,
        };
      }
    }
  }
  if (!best) return null;

  // The circle keeps one copy of the repeat: everything 5' of the first copy and 3' of the second
  // is lost, homology arms included.
  best.circleLength = best.tailStart - best.headStart;
  best.lost = seq.length - best.circleLength;
  return best;
}

/**
 * Warns on stderr for every input fragment that could close on itself.
 *
 * Returns the warnings rather than only printing them, so a caller can show them its own way; the
 * message names the repeat, where its two copies are, and what the resulting plasmid would be,
 * because "possible self-closure" with no sequence in it cannot be acted on.
 *
 * Nothing here is thrown. The assembly being simulated is still the assembly that was drawn; what
 * this says is that a competing product exists and the bench will see it.
 *
 * @param {Array<Polynucleotide>} polynucleotides - the fragments going into one reaction.
 * @param {{window?: number, minK?: number, warn?: Function}} [options]
 * @returns {Array<{index: number, repeat: string, message: string}>}
 */
function gibsonSelfClosureWarnings(polynucleotides, options = {}) {
  const { warn = console.warn, ...scan } = options;
  const warnings = [];

  // A single fragment handed to gibson() is BEING asked to circularise on its own, so its shared
  // ends are the design rather than a competing reaction.
  if (!Array.isArray(polynucleotides) || polynucleotides.length < 2) return warnings;

  polynucleotides.forEach((poly, index) => {
    const hit = selfClosureRepeat(poly.sequence, scan);
    if (!hit) return;
    const message =
      `Gibson: fragment ${index + 1} of ${polynucleotides.length} (${poly.sequence.length} bp) can ` +
      `close on itself. Its two ends share the direct repeat ${hit.repeat} (${hit.length} bp) at ` +
      `${hit.headStart + 1} and ${hit.tailStart + 1}, within the ${SELF_CLOSURE_WINDOW} nt either ` +
      `end that T5 exonuclease exposes. Self-closure would give a ${hit.circleLength} bp circle and ` +
      `lose ${hit.lost} bp including the homology arms. That product is first order in this one ` +
      `fragment, so it competes with the assembly and dilution favours it; if the fragment carries ` +
      `a marker it also plates. Shift the junction by a few bases so the two ends share no repeat.`;
    warnings.push({ index, repeat: hit.repeat, ...hit, message });
    warn(message);
  });

  return warnings;
}

/**
 * Assembles DNA Polynucleotide objects using the Gibson assembly method.
 * It is also the default algorithm for 'assemble' function.
 * It is also appropriate for SOEing and yeast assembly predictions.
 *
 * @param {Array<Polynucleotide>} polynucleotides - Array of double-stranded, linear Polynucleotide objects to be assembled.
 * @param {boolean} check_circular - whether to check if the assembled product is circular. If set to `false`,
 *                                   the function will not check if the product is circular and will return a linear
 *                                   product. Defaults to `true`.
 *
 * @returns {Polynucleotide} - the assembled Polynucleotide object.
 *
 * @throws {Error} - if the input is not a non-empty array of Polynucleotide objects, or if the assembly does not resolve to
 *                   a single product, or if the products do not assemble correctly, or if the assembled product is
 *                   not circular and `check_circular` is set to `true`.
 */
function gibson(polynucleotides, check_circular = true) {
  // console.log("polynucleotidesss inputs");

  // console.log(polynucleotides.length);
  // console.log(polynucleotides);


  if (!Array.isArray(polynucleotides)) {
    // console.log("tiggggered");

    polynucleotides = [polynucleotides];
  }



  if (polynucleotides.length === 0) {
    throw new Error("Expected non-empty array of Polynucleotide objects");
  }

  for (const poly of polynucleotides) {
    // console.log("lookking for this");
    // console.log(poly.constructor.name);

    if (poly.constructor.name !== "Polynucleotide") {
      throw new Error("All inputs must be Polynucleotide objects");
    }
    if (!poly.isDoubleStranded) {
      throw new Error("All Polynucleotides must be double-stranded");
    }
    if (poly.isCircular) {
      throw new Error("All Polynucleotides must be linear for Gibson assembly");
    }

    // console.log("sequence survivived");
  }

  // The drawn assembly is not the only reaction in the tube. Say so before simulating it.
  gibsonSelfClosureWarnings(polynucleotides);

  const HOMOLOGY_LENGTH = 20;

  let assemblyFragments = [...polynucleotides];

  while (assemblyFragments.length > 1) {
    const currFrag = assemblyFragments.shift();
    const currSeq = currFrag.sequence;
    const currLen = currSeq.length;
    const homologyRegion = currSeq.slice(currLen - HOMOLOGY_LENGTH);

    let matchedFrag = null;
    let matchedHomologousRegionEndIndex = 0;

    for (let i = 0; i < assemblyFragments.length; i++) {
      const tempFrag = assemblyFragments[i];
      const tempSeq = tempFrag.sequence;

      if (tempSeq.includes(homologyRegion)) {
        matchedFrag = tempFrag;
        matchedHomologousRegionEndIndex = tempSeq.indexOf(homologyRegion) + HOMOLOGY_LENGTH;
        assemblyFragments.splice(i, 1);
        break;
      } else if (revcomp(tempSeq).includes(homologyRegion)) {
        const revTemp = revcomp(tempSeq);
        matchedFrag = new Polynucleotide(revTemp, null, null, true, false, false);
        // The fragment is used flipped, so its slots must be too, or they name the wrong bases.
        matchedFrag.slots = slotsAfterRevcomp(tempFrag.slots, tempSeq.length);
        matchedFrag.occupancy = tempFrag.occupancy;
        matchedHomologousRegionEndIndex = revTemp.indexOf(homologyRegion) + HOMOLOGY_LENGTH;
        assemblyFragments.splice(i, 1);
        break;
      }
    }

    if (!matchedFrag) {
      throw new Error("The provided assembly fragments cannot be joined together because there are not enough homologous regions between them");
    }

    // THE FOOTPRINT OF A GIBSON JOIN IS THE TERMINAL `HOMOLOGY_LENGTH`, and it always was — the
    // degeneracy check below has scoped itself to exactly that window since long before slots
    // existed. Degeneracy outside it rides through into the product untouched, because the product
    // is plain concatenation of the fragment bodies. Cargo is fine; a structural decision is not.
    //
    // Named slots get the same treatment with a better message: which slot, and that the missing
    // thing is a capability rather than a correct file. See docs/OLIGOPOOL-SPEC.md §6.
    const inJoin = slotsOverlapping(currFrag, currLen - HOMOLOGY_LENGTH, currLen);
    if (inJoin.length) {
      throw new Error(
        `Gibson cannot yet resolve a library at this junction: the ${HOMOLOGY_LENGTH} nt homology ` +
        `region overlaps variable slot(s) ${inJoin.map((s) => `"${s.name}"`).join(', ')}. Which ` +
        `members join depends on which member you mean, so nothing is returned rather than one ` +
        `member's answer standing for the pool — see docs/OLIGOPOOL-SPEC.md §6.`
      );
    }

    if (!/^[ATCG]+$/i.test(homologyRegion)) {
      throw new Error("The provided assembly contains degenerate base pairs, assembly failed.");
    }

    const currHomologousRegionStartIndex = currSeq.length - matchedHomologousRegionEndIndex;
    const currHomologousRegion = currSeq.slice(currHomologousRegionStartIndex);
    const matchedHomologousRegion = matchedFrag.sequence.slice(0, matchedHomologousRegionEndIndex);

    if (currHomologousRegion !== matchedHomologousRegion) {
      throw new Error("In a Gibson assembly step, the fragment ends do not match");
    }

    const currFragRegion = currSeq.slice(0, currHomologousRegionStartIndex);
    const matchedFragRegion = matchedFrag.sequence;

    const assembledProduct = new Polynucleotide(
      currFragRegion + matchedFragRegion,
      null, null, true, false, false
    );
    // The loop pushes this back onto `assemblyFragments`, so carrying slots here makes them
    // accumulate across every join without the loop knowing anything about libraries.
    carry(assembledProduct, concatSlots([
      { poly: currFrag, from: 0, to: currHomologousRegionStartIndex },
      { poly: matchedFrag },
    ]));
    assemblyFragments.push(assembledProduct);
  }

  // Final check for circularization
  const linearProduct = assemblyFragments[0];
  const forwardStrand = linearProduct.sequence;
  const lastHomology = forwardStrand.slice(-HOMOLOGY_LENGTH);
  const firstIndex = forwardStrand.indexOf(lastHomology);

  if (firstIndex === forwardStrand.length - HOMOLOGY_LENGTH || firstIndex < 0) {
    if (check_circular) {
      throw new Error("Assembly product cannot be re-circularized");
    } else {
      return carry(dsDNA(forwardStrand),
        { slots: linearProduct.slots, occupancy: linearProduct.occupancy });
    }
  }

  console.log("Gibson returning product")

  const circularSeq = forwardStrand.slice(firstIndex, forwardStrand.length - HOMOLOGY_LENGTH);
  const gibProduct = plasmid(circularSeq);
  return carry(gibProduct, {
    slots: sliceSlots(linearProduct, firstIndex, forwardStrand.length - HOMOLOGY_LENGTH),
    occupancy: linearProduct.occupancy,
  });
}

/**
 * Cuts a given polynucleotide once with a specified restriction enzyme and returns the resulting fragments as a JSON string.
 * 
 * @function
 * @param {string} polyjson - The JSON string representation of the input polynucleotide.
 * @param {string} enz - The name of the restriction enzyme to be used for the cut.
 * @return {string} The JSON string representation of the resulting polynucleotide fragments after the cut.
 * @throws Will return null if the recognition sequence for the specified enzyme is not found in the input polynucleotide.
 * @example
 * const inputPoly = '{"sequence":"GGACCGGATCCGAGAACCTCATGATCGTGGACAACCCCAA","ext5":"GGACC","ext3":"CCCAA","isDoubleStranded":true,"isRNA":false,"isCircular":false,"mod_ext3":null,"mod_ext5":null}';
 * const enzyme = "BamHI";
 * const result = cutOnce(inputPoly, enzyme);
 * console.log(result); // Output: [{"sequence":"GGACCGGATCCGAGAACCTCATGATCGTGGACAACCCCAA","ext5":"GGACC","ext3":"GATC","isDoubleStranded":true,"isRNA":false,"isCircular":false,"mod_ext3":null,"mod_ext5":null}]
 * @customfunction
 */
function cutOnce(polyjson, enz) {
	let output;
	const poly = polyjson;

	const seq = poly.sequence;
	const enzData = simRestrictionEnzymes[enz];
	const recognitionSeq = enzData.recognitionSequence;
	const recognitionSeqRC = enzData.recognitionRC;
	const cut5 = enzData.cut5;
	const cut3 = enzData.cut3;

	const index = seq.indexOf(recognitionSeq);
	const indexRC = seq.indexOf(recognitionSeqRC);

	if (index === -1 && indexRC === -1) {
		return null;
	}

	const foundOnCodingStrand = index !== -1;
	const isFivePrime = enzData.isFivePrime;
	let ssRegionStart;
	let ssRegionEnd;

	// LIBRARY FOOTPRINT, docs/OLIGOPOOL-SPEC.md §6. A cut's decision region runs from the
	// recognition site through the overhang it leaves. A slot there makes the cut position
	// member-dependent, so there is no one pair of fragments to return.
	//
	// `digest` reaches every enzyme through this function, so guarding here covers both.
	const siteAt = foundOnCodingStrand ? index : indexRC;
	const siteLen = (foundOnCodingStrand ? recognitionSeq : recognitionSeqRC).length;
	if (hasSlots(poly)) {
		const lo = Math.min(siteAt, siteAt - Math.abs(cut3), siteAt + siteLen + Math.min(0, cut5));
		const hi = Math.max(siteAt + siteLen, siteAt + siteLen + Math.abs(cut3), siteAt + Math.abs(cut3));
		assertNoSlotInFootprint(poly, lo, hi, 'Digest', `the ${enz} site and the overhang it cuts`);
	}

	if (foundOnCodingStrand) {
		if (isFivePrime) {
			ssRegionStart = index + recognitionSeq.length + cut5;
			ssRegionEnd = index + recognitionSeq.length + cut3;
		} else {
			ssRegionStart = index + recognitionSeq.length + cut3;
			ssRegionEnd = index + recognitionSeq.length + cut5;
		}
	} else {
		if (isFivePrime) {
			ssRegionStart = indexRC - cut3;
			ssRegionEnd = indexRC - cut5;
		} else {
			ssRegionStart = indexRC - cut5;
			ssRegionEnd = indexRC - cut3;
		}
	}

	let stickyEnd = "";
	if (!isFivePrime) {
		stickyEnd += '-';
	}
	stickyEnd += seq.substring(ssRegionStart, ssRegionEnd);

	if (poly.isCircular) {
		const linearSeq = seq.substring(ssRegionEnd) + seq.substring(0, ssRegionStart);
		const linearPoly = new Polynucleotide(
			linearSeq,
			stickyEnd,
			stickyEnd,
			poly.isDoubleStranded,
			poly.isRNA,
			false,
			"phos5",
			"phos5"
		);
		output = [linearPoly];
	} else {
		const leftPoly = new Polynucleotide(
			seq.substring(0, ssRegionStart),
			poly.ext5,
			stickyEnd,
			poly.isDoubleStranded,
			poly.isRNA,
			false,
			poly.mod_ext5,
			"phos5"
		);

		const rightPoly = new Polynucleotide(
			seq.substring(ssRegionEnd),
			stickyEnd,
			poly.ext3,
			poly.isDoubleStranded,
			poly.isRNA,
			false,
			"phos5",
			poly.mod_ext3
		);

		output = [leftPoly, rightPoly];
	}

	return output;
}

/**
 * Performs a restriction digest to completion on a given DNA Polynucleotide using specified enzymes, and returns a specific fragment.
 * @function
 * @param {Polynucleotide} seq - A Polynucleotide object representing the DNA to digest.
 * @param {string} enzymes - A string containing the names of the restriction enzymes, separated by non-alphanumeric characters (e.g., 'EcoRI,BamHI').
 * @param {number} fragselect - The index of the desired fragment to be returned after digestion. The fragments are arranged left to right from the original sequence numbered 0 to n.
 * @returns {Polynucleotide} The Polynucleotide object of the selected fragment.
 * @throws {Error} If the input is not a Polynucleotide object, enzymes are not found, or fragselect is invalid.
 */
function digest(seq, enzymes, fragselect) {
  // Check input is a Polynucleotide object
  if (typeof seq !== 'object' || typeof seq.sequence !== 'string') {
    throw new Error('Input to digest must be a Polynucleotide object');
  }

  // Tokenize the enzymes list and confirm they are recognizable
  const enzList = enzymes;

  for (let i = 0; i < enzList.length; i++) {
    const enzymeData = simRestrictionEnzymes[enzList[i]];
    if (!enzymeData) {
      throw new Error(`Enzyme "${enzList[i]}" not found.`);
    }
  }

  // **A SITE HIDING IN A SLOT DOES NOT JUST ADD A FRAGMENT, IT RENUMBERS ALL OF THEM.** `digest`
  // returns `fragselect` by INDEX, left to right. A member carrying one extra site produces one
  // extra fragment, so every index past the cut shifts by one and `fragselect: 2` silently returns
  // a different piece of DNA for that member than for the rest of the pool.
  //
  // The skeleton cannot show this — a slot holds N and N does not spell a recognition site — so the
  // fragment count computed below is a floor. Screening the bins is the only way to know, and an
  // index that means different things for different members is not something to report as a count.
  if (hasSlots(seq)) {
    const sites = [];
    for (const e of enzList) {
      const d = simRestrictionEnzymes[e];
      sites.push(d.recognitionSequence, d.recognitionRC);
    }
    const findings = screenBinsForSite(seq, sites);
    if (findings.length) {
      throw new Error(
        describeSiteFindings(findings, enzList.join('/'), 'Digest') +
        `\nA digest returns fragment ${fragselect} by index, so an extra site in any member ` +
        `renumbers every fragment after it and this index would mean two different things.`
      );
    }
  }

  let fragsOut = [seq];

  outer: while (true) {
    const worklist = [...fragsOut];
    fragsOut = [];
    for (let i = 0; i < worklist.length; i++) {
      let poly = worklist[i];
      let foundCut = false;
      for (let enz of enzList) {
        const frags = cutOnce(poly, enz);
        if (frags) {
          fragsOut = [...fragsOut, ...frags];
          foundCut = true;
          continue outer;
        }
      }
      if (!foundCut) {
        fragsOut.push(poly);
      }
    }
    break;
  }

  if (
    typeof fragselect === "number" &&
    fragselect >= 0 &&
    fragselect < fragsOut.length
  ) {
    if (seq.isCircular) {
      // Order fragments for circular templates relative to the FIRST enzyme's cut, not the plasmid origin.
      // Fragment 0 = segment from first enzyme cut to the next cut going forward.
      // Fragment 1 = the backbone running from the next cut back around to the first cut.
      const firstEnz = enzList[0];
      const originSeq = seq.sequence;

      // Compute the forward-string start index of the first enzyme's single-strand cut window (ssRegionStart),
      // mirroring the math used in cutOnce().
      function computeCutStartIndex(seqStr, enzName) {
        const e = simRestrictionEnzymes[enzName];
        const fwd = e.recognitionSequence;
        const rev = e.recognitionRC;
        const cut5 = e.cut5;
        const cut3 = e.cut3;
        const isFivePrime = e.isFivePrime;

        const idxF = seqStr.indexOf(fwd);
        const idxR = seqStr.indexOf(rev);
        if (idxF === -1 && idxR === -1) {
          throw new Error(`Enzyme "${enzName}" site not found in original circular sequence when establishing fragment order.`);
        }

        if (idxF !== -1) {
          return isFivePrime
            ? (idxF + fwd.length + cut3)    // ssRegionStart when 5' overhang on forward site
            : (idxF + fwd.length + cut5);   // ssRegionStart when 3' overhang on forward site
        } else {
          return isFivePrime
            ? (idxR - cut3)                 // ssRegionStart when 5' overhang on reverse site
            : (idxR - cut5);                // ssRegionStart when 3' overhang on reverse site
        }
      }

      const firstCutStart = computeCutStartIndex(originSeq, firstEnz);

      // Sort fragments by their first occurrence in the original sequence
      fragsOut.sort((a, b) => originSeq.indexOf(a.sequence) - originSeq.indexOf(b.sequence));

      // Rotate list so the fragment starting at firstCutStart is index 0
      let rotateIdx = fragsOut.findIndex(f => originSeq.indexOf(f.sequence) === firstCutStart);
      if (rotateIdx === -1) {
        // Fallback: keep current order if boundary not found exactly (e.g., repeats)
        rotateIdx = 0;
      }
      fragsOut = [...fragsOut.slice(rotateIdx), ...fragsOut.slice(0, rotateIdx)];

      // Return selected fragment in this enzyme-relative order
      return fragsOut[fragselect];
    } else {
      // Linear case: return a dsDNA Polynucleotide with the selected fragment's sequence
      const newSeq = fragsOut[fragselect];
      return newSeq;
    }
  } else {
    throw new Error(
      "Invalid fragselect provided for sequence: " + displaySeq(seq.sequence)
    );
  }
}

/**
 * simCF - A function that simulates a series of molecular biology construction steps given a construction file object.
 *
 * @param {Object} cfData - A construction file object (with `steps` and `sequences`) returned from `parseCF`.
 * @returns {Array<Array<string>>} outputTable - A 2D array where each sub-array is [productName, productSequence], representing the name and full DNA sequence of each construction step result.
 */
function simCF(cfData) {
    const steps = cfData.steps;
    const sequences = cfData.sequences;
    const products = [];

    // THROWN, NOT RETURNED. Every other failure in simCF throws, and the caller's contract is
    // that the return value is a table of [name, sequence] pairs. Returning the message instead
    // meant callers iterated a string and got its characters: bin/c6-sim printed the error one
    // letter per line, each labelled "9 bp", that being the length of "UNDEFINED", which is what
    // the missing second element of a one character string destructures to. The detection was
    // the useful part and the return type buried it. See test/simcf-missing-sequences.test.js.
    if (!sequences || Object.keys(sequences).length === 0) {
        throw new Error("Sequence data is missing: no oligo, plasmid or dsDNA sequence was found for this construction file.");
    }

  function lookupSequence(key) {
      const foundProduct = products.find((product) => product.name === key);
      if (foundProduct) {
          return foundProduct.sequence;
      }

      const foundSequence = sequences[key];
      if (foundSequence) {
          return foundSequence;
      }

      throw new Error(`Missing sequence for key: ${key}`);
  }

    for (let i = 0; i < steps.length; i++) {
        const step = steps[i];

        switch (step.operation) {
            // ONE CASE FOR FOUR VERBS. SOE, PCA and Klenow are PCR with a different template
            // list and nothing else (docs/PCR-MULTITEMPLATE-SPEC.md), so writing them as three
            // more cases here would be three more places to keep in step.
            case 'PCR':
            case 'SOE':
            case 'PCA':
            case 'Klenow': {
                const forwardOligoSeq = lookupSequence(step.forward_oligo);
                const reverseOligoSeq = lookupSequence(step.reverse_oligo);
                const templates = step.operation === 'PCR'
                    ? lookupSequence(step.template)
                    : (step.templates || []).map((k) => lookupSequence(k));

                const productPoly = PCR(forwardOligoSeq, reverseOligoSeq, templates);
                products.push({
                    name: step.output,
                    sequence: productPoly
                });
            }
            break;

            // NOT FOLDED INTO THE PCR CASE ABOVE. QuickChange shares PCR's fields and its
            // annealing engine, but not its reaction: linear amplification round a circle, with
            // the product a circle (docs/QUICKCHANGE-SPEC.md).
            case 'QuickChange': {
                const productPoly = quickchange(
                    lookupSequence(step.forward_oligo),
                    lookupSequence(step.reverse_oligo),
                    lookupSequence(step.template));
                products.push({
                    name: step.output,
                    sequence: productPoly
                });
            }
            break;

            case 'GoldenGate': {
                const dnaSequences = step.dnas.map((dnaKey) => lookupSequence(dnaKey));
                const productPoly = goldengate(dnaSequences, step.enzyme);
                products.push({
                    name: step.output,
                    sequence: productPoly
                });
            }
            break;

            case 'Gibson': {
                const dnaSequences = step.dnas.map((dnaKey) => lookupSequence(dnaKey));
                const productPoly = gibson(dnaSequences);
                products.push({
                    name: step.output,
                    sequence: productPoly
                });
            }
            break;

            case 'Digest': {
                const dnaSeq = lookupSequence(step.dna);
                const polyObj = digest(dnaSeq, step.enzymes, step.fragselect);
                // Since digest now returns a real Polynucleotide object, use it directly
                products.push({
                    name: step.output,
                    sequence: polyObj
                });
            }
            break;

            case 'Ligate': {
                const dnaPolys = step.dnas.map((dnaKey) => lookupSequence(dnaKey));
                const ligatedPoly = ligate(dnaPolys);
                products.push({
                    name: step.output,
                    sequence: ligatedPoly
                });
            }
          break;

            case 'Phosphorylate': {
                const dnaPoly = lookupSequence(step.dna);
                products.push({
                    name: step.output,
                    sequence: phosphorylate(dnaPoly)
                });
            }
            break;

            case 'Dephosphorylate': {
                const dnaPoly = lookupSequence(step.dna);
                products.push({
                    name: step.output,
                    sequence: dephosphorylate(dnaPoly)
                });
            }
            break;

            case 'Transform': {
                const dnaSeq = lookupSequence(step.dna);
                // TODO: Add real transformation simulation logic here
                // dnaSeq is already a Polynucleotide, so store its .sequence
                products.push({
                    name: step.output,
                    sequence: dnaSeq
                });
            }
            break;

            // ... add more cases for other operations as needed

            default:
                // An unknown step must not be skipped: it would yield no product and no error.
                throw new Error(`Unsupported operation: ${step.operation}`);
        }
    }

    const outputTable = products.map((product) => [product.name, product.sequence]);
    return outputTable;
}


export {
  parseCF,
  simRestrictionEnzymes,
  simCF,
  PCR,
  quickchange,
  goldengate,
  gibson,
  selfClosureRepeat,
  gibsonSelfClosureWarnings,
  SELF_CLOSURE_WINDOW,
  SELF_CLOSURE_MIN_K,
  cutOnce,
  digest,
  ligate,
  phosphorylate,
  dephosphorylate
};
