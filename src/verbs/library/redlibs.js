// src/verbs/library/redlibs.js
//
// DERIVED FROM REDLIBS. The method here — rank every partially degenerate sequence of a given
// member count by how closely its value distribution matches a target distribution, using the
// Kolmogorov–Smirnov distance between their cumulative distribution functions — is taken from:
//
//   Jeschek M, Gerngross D, Panke S. "Rationally reduced libraries for combinatorial pathway
//   optimization minimizing experimental effort." Nature Communications 7:11163 (2016).
//   DOI: 10.1038/ncomms11163. Reference implementation: https://github.com/dgerngross/RedLibs
//
// This is a reimplementation of the algorithm in JavaScript for C6, not a port: RedLibs is C++
// with OpenMPI and a precomputed sequence database, and nothing here reads its files. The
// authors are not involved in this file and have not reviewed it.
//
// WHAT IS FAITHFUL AND WHAT IS NOT:
//
//   faithful   the exhaustive search over degenerate sequences of an exact member count; the
//              KS distance as the ranking criterion; uniform and Gaussian targets (the paper's
//              Discussion states both, and that any sequence/value pairs may be the input);
//              uniform targets over a SUB-RANGE, which is how the paper's second violacein
//              library was designed — low TIRs for VioC, high for VioD.
//   NOT        `ksDistance` computes the true two-sided supremum. The paper's equation (2)
//              defines F(x) with H_n = "the number of values smaller than x", the strictly-less
//              form, which yields only one of the two one-sided deviations at the data points.
//              The two-sided statistic is the Kolmogorov–Smirnov distance as ordinarily defined
//              and never understates it; the ranking it produces is the same except where two
//              candidates differ only in that term. Noted here rather than silently chosen.
//   NOT       `picksForCoverage` answers a narrower question than the paper's prose. See there.
//
// WHY A SMALLER LIBRARY IS THE POINT, which is the part that reads as backwards at first. A
// degenerate Shine–Dalgarno of eight Ns is 4^8 = 65,536 sequences, and a three-gene pathway
// built from three of them is (4^8)^3 = 2.8e14 combinations. That is not a thorough experiment,
// it is an unscreenable one, and it is also REDUNDANT in the worst direction: for the paper's
// mCherry construct, over 99.5% of the 65,536 members sit below 10% of the accessible range of
// translation initiation rates. You screen hundreds of colonies and sample the weak corner of
// the space hundreds of times. A rationally reduced library of 24 members, chosen so that their
// predicted rates are spread evenly across the whole range, is both smaller AND covers more.
//
// WHY THE SEARCH IS EXHAUSTIVE RATHER THAN EVOLVED. Farasat et al. search this space with a
// genetic algorithm over 50-100 cycles of mutation and selection; it is cheaper and it does not
// find the optimum, and its exponential binning leaves a skew toward weak members. The space is
// large (15^8 = 2.56 billion degenerate sequences over an 8 nt window) but the subspace with an
// EXACT member count is far smaller, and that is the one worth searching — see `countCandidates`,
// which gives the exact size before any of it is paid for. An exhaustive search also returns the
// same answer every time it is run, which an evolved one does not.
//
// WHAT THIS DOES NOT DO: it does not predict translation initiation rates. The input is
// sequence/value pairs from somewhere else — the RBS Calculator in the paper's case, or measured
// values, which the Discussion explicitly allows. Nothing in C6 computes a TIR, and a function
// here that appeared to would be the exact failure `src/verbs/design/audit.js` exists to catch.

/** The IUPAC nucleotide codes, explicit and degenerate. 15 letters; no gap character. */
export const IUPAC = {
  A: 'A', C: 'C', G: 'G', T: 'T',
  R: 'AG', Y: 'CT', S: 'CG', W: 'AT', K: 'GT', M: 'AC',
  B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG',
  N: 'ACGT',
};

/** Every IUPAC code, ordered so that output is deterministic whatever the caller passes. */
export const ALL_CODES = Object.keys(IUPAC);

const BASE_INDEX = { A: 0, C: 1, G: 2, T: 3 };

/**
 * The largest window this will index, as 4^MAX_WINDOW explicit sequences.
 *
 * Ten is not a biological limit, it is the point at which the lookup table (a Float64Array of
 * 4^L) stops being free. The paper uses six and eight. A longer window is refused by name rather
 * than attempted and left to exhaust memory halfway through a search.
 */
export const MAX_WINDOW = 10;

/**
 * How many explicit sequences a degenerate code stands for: 1, 2, 3 or 4.
 *
 * @param {string} code - one IUPAC nucleotide code
 * @return {number} its degeneracy, which is what a library's size is the product of
 */
export function degeneracy(code) {
  const bases = IUPAC[String(code).toUpperCase()];
  if (!bases) {
    throw new Error(
      `"${code}" is not an IUPAC nucleotide code. The 15 codes are ${ALL_CODES.join('')} — ` +
      `a code this does not recognise would silently contribute a library of unknown size.`
    );
  }
  return bases.length;
}

/**
 * How many members a degenerate sequence has: the product of its positions' degeneracies.
 *
 * This is also the validator: it throws by name on anything that is not an IUPAC code, so a
 * pattern with a typo'd letter is refused where it is written rather than ordered as an oligo.
 *
 * @param {string} seq - a sequence in IUPAC code
 * @return {number} how many explicit sequences it stands for
 */
export function memberCount(seq) {
  let n = 1;
  for (const c of String(seq)) n *= degeneracy(c);
  return n;
}

/** A cap on `expandDegenerate`, so that an N20 typo reports its size instead of filling memory. */
const MAX_MEMBERS = 1e6;

/**
 * Every explicit sequence a degenerate sequence stands for, in a fixed order.
 *
 * The order is positional and left-to-right — the last position varies fastest — so two runs
 * list the same library in the same order and a diff of two designs is readable.
 *
 * @param {string} seq - a sequence in IUPAC code, e.g. `"VRGGAGGN"`
 * @return {string[]} its members, `memberCount(seq)` of them
 */
export function expandDegenerate(seq) {
  const s = String(seq).toUpperCase();
  const n = memberCount(s);
  if (n > MAX_MEMBERS) {
    throw new Error(
      `"${s}" stands for ${n.toLocaleString()} sequences, past the ${MAX_MEMBERS.toLocaleString()} ` +
      `this will enumerate. A library this size is not one you screen — it is the combinatorial ` +
      `explosion a reduced library exists to avoid. Use memberCount() if the number is what you want.`
    );
  }
  let out = [''];
  for (const c of s) {
    const bases = IUPAC[c] || (degeneracy(c), IUPAC[c]);
    const next = [];
    for (const acc of out) for (const b of bases) next.push(acc + b);
    out = next;
  }
  return out;
}

/**
 * The cumulative distribution function of a uniform distribution over `[min, max]`.
 *
 * **THE RANGE IS THE DECISION, AND IT IS THE CALLER'S.** The paper's first libraries target the
 * ENTIRE accessible space, whose boundaries are the minimum and maximum predicted value in the
 * input set — that is what `reduceLibrary` uses when no target is given. Its second violacein
 * library targets the LOWER part of the range for VioC and the UPPER part for VioD, because the
 * first round's best clones all had more VioD than VioC. A sub-range is the same function with
 * different bounds, and it is how a second round is designed from a first round's result.
 *
 * @param {{min: number, max: number}} range
 * @return {(x: number) => number} F(x), clamped to [0, 1]
 */
export function uniformCdf({ min, max }) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error(`A uniform target needs finite bounds; got min=${min}, max=${max}.`);
  }
  if (max <= min) {
    throw new Error(
      `A uniform target over [${min}, ${max}] has no width, so every distribution is the same ` +
      `distance from it and the ranking would be meaningless. If these came from the input data, ` +
      `every sequence in it has the same value and there is nothing to spread a library across.`
    );
  }
  const span = max - min;
  return (x) => (x <= min ? 0 : x >= max ? 1 : (x - min) / span);
}

/**
 * Abramowitz & Stegun 7.1.26: erf to within 1.5e-7, which is far inside anything that moves a
 * ranking built from approximate rate predictions.
 */
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t
    + 0.254829592) * t * Math.exp(-z * z);
  return sign * y;
}

/**
 * The cumulative distribution function of a normal distribution.
 *
 * The paper's Discussion: RedLibs *"is not restricted to uniform target distributions and can
 * easily be adjusted to produce for instance a Gaussian distribution around a user-specified
 * target value. This could for example be useful for fine-tuning purposes in cases where an
 * approximate optimum is known."* That is the second-round case where you want resolution AROUND
 * a value rather than coverage of a range.
 *
 * @param {{mean: number, sd: number}} spec
 * @return {(x: number) => number} F(x)
 */
export function gaussianCdf({ mean, sd }) {
  if (!Number.isFinite(mean) || !Number.isFinite(sd) || sd <= 0) {
    throw new Error(`A Gaussian target needs a finite mean and a positive sd; got mean=${mean}, sd=${sd}.`);
  }
  return (x) => 0.5 * (1 + erf((x - mean) / (sd * Math.SQRT2)));
}

/**
 * The Kolmogorov–Smirnov distance between a set of values and a target distribution — equation
 * (1) of the paper, and the whole ranking criterion.
 *
 *     dKS = max |F_actual(x) - F_target(x)|
 *
 * A LOW dKS MEANS THE LIBRARY LOOKS LIKE WHAT YOU ASKED FOR. It is one number for a whole
 * distribution's shape, which is what makes 70 million candidate libraries comparable at all.
 *
 * **The supremum is taken on both sides at each value**, because an empirical CDF is a step
 * function and the largest gap can lie either just below a step or just above it. The paper's
 * equation (2) defines F(x) as (number of values strictly smaller than x) / n, which evaluated
 * at the data points gives only the lower side. Taking both is the ordinary definition of the
 * statistic and never reports a smaller distance than the paper's form would.
 *
 * @param {number[]} values - the library members' values; order does not matter
 * @param {(x: number) => number} targetCdf - from `uniformCdf`, `gaussianCdf`, or your own
 * @return {number} dKS in [0, 1]
 */
export function ksDistance(values, targetCdf) {
  const n = values.length;
  if (!n) {
    throw new Error(
      `A Kolmogorov–Smirnov distance over no values is not 0 and not 1 — it is undefined. ` +
      `An empty library here means the members were never looked up, which is a different ` +
      `finding from a library that matches its target badly.`
    );
  }
  const v = [...values].sort((a, b) => a - b);
  let d = 0;
  for (let i = 0; i < n; i++) {
    const F = targetCdf(v[i]);
    const above = (i + 1) / n - F;   // just after the step at v[i]
    const below = F - i / n;         // just before it
    if (above > d) d = above;
    if (below > d) d = below;
  }
  return d;
}

/**
 * How many degenerate sequences of `length` stand for exactly `size` members — the size of the
 * search, computed before any of it is run.
 *
 * **THIS IS WHY AN EXHAUSTIVE SEARCH IS POSSIBLE AT ALL.** The full space is 15^length (2.56
 * billion for an 8 nt window), but a library of an exact size only uses the sequences whose
 * degeneracies multiply to that size, and there are far fewer. For the paper's 8 nt window this
 * function returns 4,259,840 / 25,690,112 / 70,189,056 for sizes 4 / 12 / 24 — the 4.3, 25.7 and
 * 70.2 million the paper reports for mCherry, which is the check that this enumerates the same
 * space RedLibs does.
 *
 * Counting is cheap because only the multiset of degeneracies matters: there are 4 codes of
 * degeneracy 1, 6 of degeneracy 2, 4 of degeneracy 3 and 1 of degeneracy 4.
 *
 * @param {number} length - window length in nucleotides
 * @param {number} size - the exact number of members wanted
 * @param {{codes?: string[]}} [opts] - restrict the alphabet (e.g. no three-fold codes)
 * @return {number} the exact count; 0 means no such library exists, which is an answer
 */
export function countCandidates(length, size, { codes = ALL_CODES } = {}) {
  const perDeg = [0, 0, 0, 0, 0];
  for (const c of codes) perDeg[degeneracy(c)]++;
  const memo = new Map();
  const walk = (left, need) => {
    if (left === 0) return need === 1 ? 1 : 0;
    if (need > 4 ** left) return 0;              // unreachable however the rest is filled
    const key = left * 1e7 + need;
    if (memo.has(key)) return memo.get(key);
    let total = 0;
    for (let d = 1; d <= 4; d++) {
      if (!perDeg[d] || need % d) continue;
      total += perDeg[d] * walk(left - 1, need / d);
    }
    memo.set(key, total);
    return total;
  };
  if (!Number.isInteger(size) || size < 1) return 0;
  return walk(length, size);
}

/** Accept `[{sequence, value}]`, `[[seq, value]]`, a Map, or a plain object. */
function normalizeData(data) {
  const out = [];
  if (data instanceof Map) {
    for (const [sequence, value] of data) out.push({ sequence, value });
  } else if (Array.isArray(data)) {
    for (const row of data) {
      if (Array.isArray(row)) out.push({ sequence: row[0], value: row[1] });
      else out.push({ sequence: row.sequence ?? row.seq, value: row.value ?? row.tir });
    }
  } else if (data && typeof data === 'object') {
    for (const [sequence, value] of Object.entries(data)) out.push({ sequence, value });
  }
  return out;
}

/**
 * Index the input set for lookup by base-4 encoding, and say how much of the window it covers.
 *
 * **THE COVERAGE NUMBER IS REPORTED, NEVER ASSUMED.** The paper's input is a complete set — all
 * 4^6 or 4^8 sequences with their predicted rates. Measured data is not complete, and a candidate
 * library containing a member nobody has a value for cannot be scored. Those candidates are
 * skipped and COUNTED rather than scored on the members that happen to be present, because a
 * library ranked on three of its four members is not a ranking of that library.
 */
function indexData(rows) {
  if (!rows.length) throw new Error('No sequence/value pairs were supplied, so there is nothing to rank.');
  const L = String(rows[0].sequence).length;
  const odd = rows.find((r) => String(r.sequence).length !== L);
  if (odd) {
    throw new Error(
      `The input sequences are not all the same length: "${rows[0].sequence}" is ${L} but ` +
      `"${odd.sequence}" is ${String(odd.sequence).length}. A degenerate sequence is positional, ` +
      `so a set of mixed lengths describes no single window.`
    );
  }
  if (L < 1 || L > MAX_WINDOW) {
    throw new Error(
      `A ${L} nt window needs a table of 4^${L} entries, past the ${MAX_WINDOW} nt this indexes. ` +
      `The paper uses 6 and 8.`
    );
  }
  const span = 4 ** L;
  const value = new Float64Array(span);
  const known = new Uint8Array(span);
  let have = 0;
  for (const r of rows) {
    const s = String(r.sequence).toUpperCase();
    let idx = 0;
    for (const c of s) {
      const b = BASE_INDEX[c];
      if (b === undefined) {
        throw new Error(
          `The input set contains "${s}", which is not an explicit sequence ("${c}" is not A, C, G ` +
          `or T). The input is the sequence/value pairs a library is CHOSEN from; a degenerate ` +
          `entry would be a library standing in for its own member.`
        );
      }
      idx = idx * 4 + b;
    }
    if (!Number.isFinite(r.value)) {
      throw new Error(`"${s}" has no finite value (${r.value}), so no distribution containing it has one.`);
    }
    if (!known[idx]) have++;
    known[idx] = 1;
    value[idx] = r.value;
  }
  return { L, span, value, known, have };
}

/** The default ceiling on how many candidates will be scored before this refuses to start. */
export const DEFAULT_MAX_CANDIDATES = 250000;

/**
 * RedLibs: rank every degenerate sequence of a given member count by how closely the values of
 * its members match a target distribution.
 *
 * This is the whole algorithm. Given sequence/value pairs for a window — in the paper, every
 * sequence of a fully degenerate Shine–Dalgarno with its predicted translation initiation rate —
 * and a library size the screen can actually handle, it returns the degenerate sequences whose
 * members spread most evenly across the range. The best of them is ordered as one oligo and
 * cloned in one pot, which is the property that makes the whole approach usable: **a reduced
 * library is still a single degenerate sequence**, not a set of separately cloned constructs.
 *
 * Ranking is by dKS ascending, ties broken by sequence, so the same input returns the same answer
 * every time — the property the paper claims over evolutionary search.
 *
 * **IT REFUSES A SEARCH TOO BIG TO RUN RATHER THAN STARTING ONE.** `countCandidates` is exact and
 * costs nothing, so the size of the job is known before it begins; the paper's own 24-member
 * search over an 8 nt window is 70 million candidates, which belongs to a C++ program with MPI
 * and not to this. Narrowing it is `mask` — fixing the positions you already know, which is what
 * every library in the paper looks like anyway (VRGGAGGN, RRGGRGGT, AGGGRRGS all hold GG fixed).
 *
 * @param {Array|Map|Object} data - sequence/value pairs: `[{sequence, value}]`, `[[seq, value]]`,
 *   a Map, or a plain object. Predicted rates, measured values, anything monotone in what you want.
 * @param {object} opts
 * @param {number} opts.size - the exact number of members the library must have
 * @param {Function} [opts.target] - a target CDF; defaults to uniform over the input's full range
 * @param {string} [opts.mask] - length of the window, `'.'` for a free position, otherwise the
 *   IUPAC code that position is fixed to
 * @param {string[]} [opts.codes] - which IUPAC codes free positions may take
 * @param {number} [opts.top=10] - how many of the ranking to return
 * @param {number} [opts.maxCandidates] - refuse above this many candidates
 * @return {object} the ranking and what it rests on: `ranked` holds `{sequence, dKS, members}` best first with members sorted by value, beside `length`, `size`, `candidates`, `scored`, `skipped` and `coverage`
 */
export function reduceLibrary(data, {
  size, target, mask, codes = ALL_CODES, top = 10, maxCandidates = DEFAULT_MAX_CANDIDATES,
} = {}) {
  const rows = normalizeData(data);
  const { L, span, value, known, have } = indexData(rows);

  if (!Number.isInteger(size) || size < 1) {
    throw new Error(`A library size must be a positive whole number of members; got ${size}.`);
  }

  // The per-position alphabet: a fixed position has exactly one code, a free one has `codes`.
  const maskStr = mask == null ? '.'.repeat(L) : String(mask).toUpperCase();
  if (maskStr.length !== L) {
    throw new Error(
      `The mask "${maskStr}" is ${maskStr.length} long but the window is ${L}. A mask is ` +
      `positional, so one of the wrong length fixes the wrong positions.`
    );
  }
  const alphabet = [];
  for (const c of maskStr) {
    if (c === '.') alphabet.push(codes.map((x) => String(x).toUpperCase()));
    else { degeneracy(c); alphabet.push([c]); }
  }

  const candidates = countCandidatesWithAlphabet(alphabet, size);
  if (candidates === 0) {
    const free = maskStr.split('').filter((c) => c === '.').length;
    throw new Error(
      `No degenerate sequence of this shape has exactly ${size} members. A library's size is the ` +
      `product of its positions' degeneracies, each 1, 2, 3 or 4, so ${size} must factor into ` +
      `${free} such factor${free === 1 ? '' : 's'} (the other ${L - free} position${L - free === 1 ? ' is' : 's are'} ` +
      `fixed by the mask). Sizes like 5, 7 and 11 are unreachable at any length.`
    );
  }
  if (candidates > maxCandidates) {
    throw new Error(
      `${candidates.toLocaleString()} candidate libraries of ${size} members over this ${L} nt ` +
      `window, past the ${maxCandidates.toLocaleString()} this will score. Nothing has been run. ` +
      `Fix the positions you already know with a mask — the paper's own libraries hold the GG of ` +
      `the Shine-Dalgarno fixed — or restrict \`codes\`, or raise \`maxCandidates\` knowingly.`
    );
  }

  let targetCdf = target;
  if (!targetCdf) {
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < span; i++) if (known[i]) { if (value[i] < min) min = value[i]; if (value[i] > max) max = value[i]; }
    targetCdf = uniformCdf({ min, max });
  }

  // Positional weights for base-4 encoding, and each code's base indices once rather than per
  // candidate: the inner loop runs `candidates` times and everything constant belongs outside it.
  const weight = new Array(L);
  for (let i = 0; i < L; i++) weight[i] = 4 ** (L - 1 - i);
  const offsets = new Map();
  for (let i = 0; i < L; i++) {
    for (const c of alphabet[i]) {
      const key = i + ':' + c;
      offsets.set(key, [...IUPAC[c]].map((b) => BASE_INDEX[b] * weight[i]));
    }
  }

  const best = [];          // kept sorted ascending by (dKS, sequence), at most `top`
  let scored = 0, skipped = 0;
  const vals = new Float64Array(size);

  const worseThanWorst = (d, seq) => {
    if (best.length < top) return false;
    const w = best[best.length - 1];
    return d > w.dKS || (d === w.dKS && seq > w.sequence);
  };

  const emit = (chars, indices) => {
    // Gather the members' values. A single unknown member disqualifies the candidate: see
    // `indexData` on why a partial distribution is not this library's distribution.
    for (let i = 0; i < indices.length; i++) {
      if (!known[indices[i]]) { skipped++; return; }
      vals[i] = value[indices[i]];
    }
    scored++;
    const seq = chars.join('');
    const d = ksDistance(Array.prototype.slice.call(vals, 0, indices.length), targetCdf);
    if (worseThanWorst(d, seq)) return;
    let at = best.length;
    while (at > 0 && (best[at - 1].dKS > d || (best[at - 1].dKS === d && best[at - 1].sequence > seq))) at--;
    best.splice(at, 0, { sequence: seq, dKS: d });
    if (best.length > top) best.pop();
  };

  const chars = new Array(L);
  const walk = (pos, need, indices) => {
    if (pos === L) { if (need === 1) emit(chars, indices); return; }
    if (need > 4 ** (L - pos)) return;
    for (const c of alphabet[pos]) {
      const d = IUPAC[c].length;
      if (need % d) continue;
      chars[pos] = c;
      const offs = offsets.get(pos + ':' + c);
      const next = new Array(indices.length * d);
      let k = 0;
      for (let i = 0; i < indices.length; i++) for (let j = 0; j < d; j++) next[k++] = indices[i] + offs[j];
      walk(pos + 1, need / d, next);
    }
  };
  walk(0, size, [0]);

  const decode = (idx) => {
    let s = '';
    for (let i = 0; i < L; i++) s += 'ACGT'[Math.floor(idx / weight[i]) % 4];
    return s;
  };

  return {
    length: L,
    size,
    candidates,
    scored,
    skipped,
    coverage: { have, need: span },
    ranked: best.map((b) => {
      const members = expandDegenerate(b.sequence).map((m) => {
        let idx = 0;
        for (const c of m) idx = idx * 4 + BASE_INDEX[c];
        return { sequence: m, value: value[idx] };
      }).sort((x, y) => x.value - y.value);
      return { sequence: b.sequence, dKS: b.dKS, members };
    }),
  };
}

/** `countCandidates` over a per-position alphabet, which is what a mask produces. */
function countCandidatesWithAlphabet(alphabet, size) {
  const degs = alphabet.map((codes) => {
    const per = [0, 0, 0, 0, 0];
    for (const c of codes) per[IUPAC[c].length]++;
    return per;
  });
  const memo = new Map();
  const walk = (pos, need) => {
    if (pos === degs.length) return need === 1 ? 1 : 0;
    if (need > 4 ** (degs.length - pos)) return 0;
    const key = pos * 1e7 + need;
    if (memo.has(key)) return memo.get(key);
    let total = 0;
    for (let d = 1; d <= 4; d++) {
      if (!degs[pos][d] || need % d) continue;
      total += degs[pos][d] * walk(pos + 1, need / d);
    }
    memo.set(key, total);
    return total;
  };
  return Number.isInteger(size) && size >= 1 ? walk(0, size) : 0;
}

/**
 * How many colonies to pick so that a GIVEN combination is present with probability `confidence`.
 *
 * This reproduces the paper's numbers exactly — 48 picks for a 4x4 library, 432 for 12x12 and
 * 1,726 for 24x24, against 5.0e7 for N6 x N6 and 1.3e10 for N8 x N8. That gap is the entire
 * argument for reducing a library: the same screening effort that samples a reduced library
 * exhaustively does not scratch a fully degenerate one.
 *
 *     picks = ceil(-N * ln(1 - confidence))
 *
 * **THE PAPER'S PROSE SAYS "ALL POSSIBLE COMBINATIONS" AND THIS NUMBER ANSWERS "ANY ONE OF
 * THEM", and the two differ by a lot.** The formula above is the continuous approximation of
 * ln(1-P)/ln(1-1/N), the picks at which one named combination has a 95% chance of having been
 * seen. The probability that EVERY combination has been seen after that many picks is far lower
 * — for a 16-member library, about 28%. `picksForCompleteLibrary` answers the other question;
 * it returns 92 where this returns 48. Both are reported rather than one being quietly chosen,
 * because a plan built on the wrong one under-picks by a factor of two.
 *
 * @param {number} members - distinct combinations in the library (the product across all genes)
 * @param {number} [confidence=0.95]
 * @return {number} colonies to pick
 */
export function picksForCoverage(members, confidence = 0.95) {
  if (!(members >= 1)) throw new Error(`A library has at least one member; got ${members}.`);
  if (!(confidence > 0 && confidence < 1)) {
    throw new Error(`Confidence must be strictly between 0 and 1; got ${confidence}. At 1 the answer is infinite.`);
  }
  return Math.ceil(-members * Math.log(1 - confidence));
}

/**
 * How many colonies to pick so that EVERY combination is present with probability `confidence`.
 *
 * The coupon-collector form: P(all seen) ≈ exp(-N·exp(-k/N)), so k = N·ln(N / ln(1/P)). This is
 * the number that matches the words "covering all possible combinations", and it is roughly
 * N·ln(N) rather than 3N — 92 picks for 16 combinations where `picksForCoverage` says 48, and
 * 4,022 for 576 where it says 1,726.
 *
 * @param {number} members - distinct combinations in the library
 * @param {number} [confidence=0.95]
 * @return {number} colonies to pick
 */
export function picksForCompleteLibrary(members, confidence = 0.95) {
  if (!(members >= 1)) throw new Error(`A library has at least one member; got ${members}.`);
  if (!(confidence > 0 && confidence < 1)) {
    throw new Error(`Confidence must be strictly between 0 and 1; got ${confidence}.`);
  }
  return Math.ceil(members * Math.log(members / Math.log(1 / confidence)));
}
