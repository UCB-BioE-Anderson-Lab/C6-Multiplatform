// C6-Anneal.js - where an oligo anneals on a template, and how hot it is there
//
// findAnnealSite(oligo, template, opts) -> {index, tm, tail, anneal} | null
//
// This is the port of ConstructionFileSimulator's ExtensionSimulator.run
// (commit 0e5cbb5, src/org/ucb/c5/constructionfile/simulators/ExtensionSimulator.java:74-141),
// with CFS's empirical Tm replaced by the nearest-neighbour tm() of C6-Tm.js.
// The governing document is docs/PCR-ANNEAL-SPEC.md; the acceptance cases are
// test/pcr-extension.test.js and test/pcr-corpus.test.js.
//
// SENSE. `template` is the strand the oligo's sequence MATCHES (the oligo
// itself base-pairs with the other strand). That is the convention C6's PCR
// already used with indexOf, and it is CFS's `rcB` after its internal revcomp.
// `index` is the index ON THAT STRAND of the oligo's 3'-terminal base,
// inclusive. CFS returns the exclusive position (bestIndex + 6); C6 returns the
// base itself, because every caller here wants "the last base the oligo covers".
//
// The algorithm, unchanged from CFS except where noted:
//   1. seed: the exact 3'-terminal SEED_LENGTH nt of the oligo, found by
//      indexOf, no earlier than MIN_SEED_START.
//   2. U-anchor: the seed is replaced by 'U' x SEED_LENGTH on BOTH the oligo
//      and the template prefix, and the modified EDNAFULL matrix below scores
//      U against any base -99 and U against U +5. That forces Smith-Waterman
//      to put the two 3' ends on top of each other instead of sliding the
//      alignment to a better-scoring but biologically impossible register.
//   3. Smith-Waterman with Gotoh affine gaps over the last ALIGN_WINDOW nt.
//      Written here: there is no jaligner for JS, and the U trick means a
//      stock library would need the modified matrix anyway.
//   4. the seed bases are written back over the alignment, and the duplex is
//      scored by tm() from C6-Tm.js.
//   5. best Tm wins; below TM_FLOOR there is no site; more than one site above
//      TM_AMBIGUOUS throws, as goldengate already does for restriction sites.

import { tm } from './C6-Tm.js';

/** The exact 3' match that nominates a site. CFS: `oligo.substring(len - 6)`. */
export const SEED_LENGTH = 6;

/**
 * The earliest template index a seed may start at: the oligo's 3' end must sit
 * at least 18 nt into the template. CFS's scan starts at 11 and searches from
 * index + 1, so CFS admits a seed at 12 (3' end at 17). C6 takes the next
 * index up... which it does NOT: 13 was tried and C6's own canonical PCR case
 * (test/C6-Sim.test.js, a 54 nt template whose intended site starts at 0, seed
 * at 12) says that site IS the answer. So the boundary stays where CFS's code
 * puts it, 12. Below it there is not enough template 5' of the site to score a
 * duplex worth believing.
 */
export const MIN_SEED_START = 12;

/** Only the 3'-most 40 nt of either strand take part in the alignment (CFS). */
export const ALIGN_WINDOW = 40;

/** Gotoh affine gap costs, as CFS passes them to jaligner: open 15, extend 2. */
export const GAP_OPEN = 15;
export const GAP_EXTEND = 2;

// ---------------------------------------------------------------------------
// THE TWO THRESHOLDS
//
// CFS uses 40 C and 55 C. Those numbers were calibrated against CFS's own
// empirical Tm (60 + 0.41*%GC - 500/len - %mismatch), which C6-Tm.js replaced
// with SantaLucia 1998 nearest-neighbour. Carrying them across unchanged would
// have moved the boundary silently, so they were re-derived against the NN
// model over the ported CFS corpus; the derivation and the case counts are in
// docs/PCR-ANNEAL-SPEC.md. Both are overridable per call (opts.tmFloor,
// opts.tmAmbiguous).
//
// Chris, msg 1a2612aa84e0258e: "we should try to be on the conservative side of
// that line". Where two values were defensible, the one calling FEWER sites
// annealed was taken.
// ---------------------------------------------------------------------------

/**
 * Below this Tm there is no annealing site at all (CFS: returns -1, floor 40).
 *
 * Measured by test/derive-anneal-thresholds.mjs over the 15 ported CFS cases:
 * 148 decoy sites (every other exact seed hit, both strands) top out at
 * 16.1 C, and the 52 genuine CFS sites start at 46.9 C. But the ceiling is set
 * by a case that corpus does not contain: a PERFECT 18 nt duplex, which is
 * what C6's own PCR test and the ExtensionSimulator convention cases use, is
 * 44.7 C under this model at 50 mM Na+ and 0.25 uM. A floor of 45 refuses it,
 * and refusing an exact 18 nt primer is not conservatism, it is a wrong
 * answer. So the admissible range is 16.1 < floor < 44.7, and the conservative
 * rule takes the high end of it with a margin for the salt and concentration
 * a caller may not have set: 40 C. That it coincides with CFS's own number is
 * a coincidence of two different derivations; it is NOT inherited.
 * Cases deciding it: 2 set the ceiling (the 44.7 C exact-duplex cases, which
 * fail at 45 and pass at 40), 148 decoys set the floor's lower bound, and 0
 * corpus cases fall between 16.1 and 44.7. The 3 CFS sites below it are the
 * SOE oligos, which anneal to the other fragment rather than to this template
 * and are correctly refused.
 */
export const TM_FLOOR = 40;

/**
 * More than one site at or above this Tm is ambiguous (CFS: returns -2 at 55).
 *
 * CFS's 55 was "comfortably above the floor" under ITS Tm. Under the NN model
 * the whole scale sits lower, and two measured cases bracket this threshold:
 *   - a template carrying the SAME 18 nt site twice (test/pcr-extension.test.js
 *     testPositiveAnneals, and C6-Sim.test.js's own PCR case) scores 44.7 C at
 *     each copy and must NOT throw: the hotter copy wins, which is the
 *     documented convention. So the threshold must be above 44.7.
 *   - a template carrying a 26 nt site twice (testExceptionCases) scores
 *     53.2 C at each and MUST throw: that is cross-priming. So the threshold
 *     must be at or below 53.2.
 * CFS's 55 is outside that window: carried across unchanged it would have
 * stopped the ambiguity check from firing at all on the one case written to
 * make it fire. Inside the window (44.7, 53.2] the conservative rule takes the
 * LOW end, because a lower threshold throws more often and so calls fewer
 * reactions clean: 50 C, which keeps a margin either side. 2 cases decided it,
 * one at each end; no other case in the corpus has two sites above 20 C.
 */
export const TM_AMBIGUOUS = 50;

// ---------------------------------------------------------------------------
// The modified EDNAFULL matrix, vendored from ConstructionFileSimulator
// src/jaligner/matrix/matrices/EDNAFULL_1. EDNAFULL is Todd Lowe's 1992
// nucleotide matrix (NCBI/EMBOSS); the U row and column are CFS's modification
// and are not part of stock EDNAFULL.
// ---------------------------------------------------------------------------
const MATRIX_ORDER = 'ATGCSWRYKMBVHDNU';
const MATRIX_ROWS = [
  [  5, -4, -4, -4, -4,  1,  1, -4, -4,  1, -4, -1, -1, -1, -2, -99],
  [ -4,  5, -4, -4, -4,  1, -4,  1,  1, -4, -1, -4, -1, -1, -2, -99],
  [ -4, -4,  5, -4,  1, -4,  1, -4,  1, -4, -1, -1, -4, -1, -2, -99],
  [ -4, -4, -4,  5,  1, -4, -4,  1, -4,  1, -1, -1, -1, -4, -2, -99],
  [ -4, -4,  1,  1, -1, -4, -2, -2, -2, -2, -1, -1, -3, -3, -1, -99],
  [  1,  1, -4, -4, -4, -1, -2, -2, -2, -2, -3, -3, -1, -1, -1, -99],
  [  1, -4,  1, -4, -2, -2, -1, -4, -2, -2, -3, -1, -3, -1, -1, -99],
  [ -4,  1, -4,  1, -2, -2, -4, -1, -2, -2, -1, -3, -1, -3, -1, -99],
  [ -4,  1,  1, -4, -2, -2, -2, -2, -1, -4, -1, -3, -3, -1, -1, -99],
  [  1, -4, -4,  1, -2, -2, -2, -2, -4, -1, -3, -1, -1, -3, -1, -99],
  [ -4, -1, -1, -1, -1, -3, -3, -1, -1, -3, -1, -2, -2, -2, -1, -99],
  [ -1, -4, -1, -1, -1, -3, -1, -3, -3, -1, -2, -1, -2, -2, -1, -99],
  [ -1, -1, -4, -1, -3, -1, -3, -1, -3, -1, -2, -2, -1, -2, -1, -99],
  [ -1, -1, -1, -4, -3, -1, -1, -3, -1, -3, -2, -2, -2, -1, -1, -99],
  [ -2, -2, -2, -2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -99],
  [-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,-99,   5],
];
const MATRIX_INDEX = {};
for (let i = 0; i < MATRIX_ORDER.length; i++) MATRIX_INDEX[MATRIX_ORDER[i]] = i;

/** EDNAFULL_1 score of one pair of characters. An unknown character scores as N. */
export function matrixScore(a, b) {
  const i = MATRIX_INDEX[a] ?? MATRIX_INDEX['N'];
  const j = MATRIX_INDEX[b] ?? MATRIX_INDEX['N'];
  return MATRIX_ROWS[i][j];
}

/**
 * Smith-Waterman local alignment with Gotoh affine gaps, scored by EDNAFULL_1.
 *
 * A gap of length k costs GAP_OPEN + (k - 1) * GAP_EXTEND, which is jaligner's
 * convention and so CFS's. Returns the aligned strings and where each one
 * starts in its input, or null when no positive-scoring local alignment exists.
 *
 * Three matrices (match / gap-in-A / gap-in-B) are the whole of Gotoh: the
 * single-matrix version cannot charge an opening and an extension differently.
 */
export function smithWatermanGotoh(a, b, open = GAP_OPEN, extend = GAP_EXTEND) {
  const n = a.length, m = b.length;
  const NEG = -Infinity;
  // M[i][j]: best score of an alignment of a[0..i) and b[0..j) ending in a
  // match. X: ending in a gap in b (a character of a unpaired). Y: the mirror.
  const M = [], X = [], Y = [];
  for (let i = 0; i <= n; i++) {
    M.push(new Float64Array(m + 1));
    X.push(new Float64Array(m + 1));
    Y.push(new Float64Array(m + 1));
    for (let j = 0; j <= m; j++) { X[i][j] = NEG; Y[i][j] = NEG; }
  }
  let best = 0, bi = 0, bj = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      X[i][j] = Math.max(M[i - 1][j] - open, X[i - 1][j] - extend);
      Y[i][j] = Math.max(M[i][j - 1] - open, Y[i][j - 1] - extend);
      const diag = Math.max(M[i - 1][j - 1], X[i - 1][j - 1], Y[i - 1][j - 1], 0);
      M[i][j] = diag + matrixScore(a[i - 1], b[j - 1]);
      if (M[i][j] < 0) M[i][j] = 0;
      if (M[i][j] > best) { best = M[i][j]; bi = i; bj = j; }
    }
  }
  if (best <= 0) return null;

  // Traceback from the best cell. State follows which matrix the score came
  // from; it ends at the first cell whose match score is 0 (local alignment).
  let i = bi, j = bj, state = 'M';
  const sa = [], sb = [];
  while (i > 0 && j > 0) {
    if (state === 'M') {
      if (M[i][j] === 0) break;
      sa.push(a[i - 1]); sb.push(b[j - 1]);
      const s = M[i][j] - matrixScore(a[i - 1], b[j - 1]);
      i--; j--;
      if (i === 0 || j === 0) break;
      if (s === 0) break;
      if (M[i][j] === s) state = 'M';
      else if (X[i][j] === s) state = 'X';
      else if (Y[i][j] === s) state = 'Y';
      else state = 'M';
    } else if (state === 'X') {
      sa.push(a[i - 1]); sb.push('-');
      const cur = X[i][j];
      i--;
      if (i === 0) break;
      state = (X[i][j] - extend === cur) ? 'X' : 'M';
    } else {
      sa.push('-'); sb.push(b[j - 1]);
      const cur = Y[i][j];
      j--;
      if (j === 0) break;
      state = (Y[i][j] - extend === cur) ? 'Y' : 'M';
    }
  }
  return {
    score: best,
    alignedA: sa.reverse().join(''),
    alignedB: sb.reverse().join(''),
    startA: i,            // index in `a` where the alignment begins
    startB: j,
    endA: bi,             // exclusive
    endB: bj,
  };
}

/**
 * Where an oligo anneals on a template, and how hot the duplex is there.
 *
 * @param {string} oligoSeq    the oligo, 5'->3'
 * @param {string} templateSeq the strand whose sequence the oligo MATCHES
 * @param {object} [opts]      {tmFloor, tmAmbiguous, na, ct, minSeedStart}
 * @returns {{index:number, tm:number, tail:string, anneal:string}|null}
 *          index is the template index of the oligo's 3'-terminal base;
 *          tail + anneal === oligo, anneal being the part that pairs.
 *          null when no site reaches the Tm floor (CFS's -1).
 * @throws  when more than one site reaches the ambiguity threshold (CFS's -2).
 */
export function findAnnealSite(oligoSeq, templateSeq, opts = {}) {
  const oligo = String(oligoSeq).toUpperCase();
  const template = String(templateSeq).toUpperCase();
  const floor = opts.tmFloor ?? TM_FLOOR;
  const ambiguous = opts.tmAmbiguous ?? TM_AMBIGUOUS;
  const minStart = opts.minSeedStart ?? MIN_SEED_START;
  if (oligo.length < SEED_LENGTH) return null;

  const seed = oligo.slice(-SEED_LENGTH);
  const U = 'U'.repeat(SEED_LENGTH);

  let best = null, bestTm = -Infinity;
  const hot = [];
  // A circular template is searched doubled (see PCR in C6-Sim.js), so every
  // site appears twice. `period` is the real length: sites are counted once per
  // position on the circle, or the doubling would report every plasmid primer
  // as having two annealing sites.
  const period = opts.period ?? 0;
  const seen = new Set();

  let p = template.indexOf(seed, minStart);
  while (p !== -1) {
    const key = period ? ((p % period) + period) % period : p;
    if (seen.has(key)) { p = template.indexOf(seed, p + 1); continue; }
    seen.add(key);
    // FAST PATH: an exactly-matching 3' end needs no alignment. Smith-Waterman
    // over two identical strings returns the ungapped identity alignment and
    // nothing else, and that is the common case (an ordinary primer), so it is
    // computed directly. 2000 PCRs in test/sim-pipe.test.js spend all their
    // time here. Everything the slow path would produce is reconstructed.
    const exactLen = Math.min(oligo.length, p + SEED_LENGTH, ALIGN_WINDOW);
    const oligoExact = oligo.slice(oligo.length - exactLen);
    if (oligoExact === template.slice(p + SEED_LENGTH - exactLen, p + SEED_LENGTH)) {
      const siteTm = tm(oligoExact, oligoExact, opts);
      if (siteTm >= ambiguous) hot.push(p);
      if (siteTm > bestTm) {
        bestTm = siteTm;
        best = {
          index: p + SEED_LENGTH - 1,
          tm: siteTm,
          tail: oligoSeq.slice(0, oligo.length - exactLen),
          anneal: oligoSeq.slice(oligo.length - exactLen),
        };
      }
      p = template.indexOf(seed, p + 1);
      continue;
    }

    // The U-anchor: both 3' ends become U's, which only pair with each other.
    let oligoU = oligo.slice(0, oligo.length - SEED_LENGTH) + U;
    let tmplU = template.slice(0, p) + U;
    const oligoTrim = Math.max(0, oligoU.length - ALIGN_WINDOW);
    const tmplTrim = Math.max(0, tmplU.length - ALIGN_WINDOW);
    oligoU = oligoU.slice(oligoTrim);
    tmplU = tmplU.slice(tmplTrim);

    const aln = smithWatermanGotoh(oligoU, tmplU);
    if (aln) {
      let s1 = aln.alignedA.split('');
      let s2 = aln.alignedB.split('');
      // Put the seed bases back where the U's were, so the 3' end is scored as
      // the real duplex it is. CFS does the same, unconditionally over the last
      // SEED_LENGTH positions of the alignment.
      if (s1.length >= SEED_LENGTH) {
        for (let k = 0; k < SEED_LENGTH; k++) {
          s1[s1.length - SEED_LENGTH + k] = seed[k];
          s2[s2.length - SEED_LENGTH + k] = seed[k];
        }
        // The duplex scored is the hotter of the whole alignment (CFS's duplex)
        // and its exactly-matching 3' run (docs/PCR-ANNEAL-SPEC.md step 4). The
        // alignment's extent is set by EDNAFULL, so a tail sharing alternate
        // bases with the template is pulled in, and its mismatches cooled an
        // exact 18-mer from 44.7 C to 36.4 C (historic case pLys20#1). Only the
        // exact run, not every 3' stretch: tm() returns nonsense on heavily
        // mismatched or gapped fragments (decoys scored 1293 C and 402921 C).
        // `from` is the number of oligo bases 5' of the scored stretch.
        let siteTm = tm(s1.join(''), s2.join(''), opts), from = 0;
        let run = 0;
        while (run < s1.length && s1[s1.length - 1 - run] === s2[s2.length - 1 - run]) run++;
        if (run < s1.length) {
          const exact = s1.slice(s1.length - run).join('');
          const exactTm = tm(exact, exact, opts);
          if (exactTm > siteTm) {
            siteTm = exactTm;
            from = s1.slice(0, s1.length - run).filter(ch => ch !== '-').length;
          }
        }
        if (siteTm >= ambiguous) hot.push(p);
        if (siteTm > bestTm) {
          // Where the scored stretch starts in the WHOLE oligo: the window trim,
          // the alignment's own offset and the bases trimmed off its 5' end.
          // Everything 5' of it is the tail.
          const annealFrom = oligoTrim + aln.startA + from;
          bestTm = siteTm;
          best = {
            index: p + SEED_LENGTH - 1,
            tm: siteTm,
            tail: oligoSeq.slice(0, annealFrom),
            anneal: oligoSeq.slice(annealFrom),
          };
        }
      }
    }
    p = template.indexOf(seed, p + 1);
  }

  if (!best || bestTm < floor) return null;
  if (hot.length > 1) {
    throw new Error(
      `Multiple annealing sites at or above ${ambiguous} C for oligo ` +
      `${oligo.slice(-20)} (template indices ${hot.join(', ')}). ` +
      `Which product is made is then not a property of this reaction.`
    );
  }
  return best;
}

export default { findAnnealSite, smithWatermanGotoh, matrixScore,
                 SEED_LENGTH, MIN_SEED_START, ALIGN_WINDOW, TM_FLOOR, TM_AMBIGUOUS };
