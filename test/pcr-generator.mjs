// pcr-generator.mjs - composes a PCR case from the dimensions of
// docs/design/pcr-test-scenarios.md, reproducibly.
//
// WHY A GENERATOR AND NOT MORE FIXTURES. The 46 existing cases are CFS's own
// examples, so passing them says the port agrees with CFS and nothing more
// (S1, docs/design/pcr-test-scenarios.md, "What a simulator can and cannot be
// right about"). A composed case has a knowable answer WITHOUT an oracle: given
// where a primer anneals, the product is forward primer + the template between
// the two 3' ends + revcomp(reverse primer), by arithmetic. That is what this
// file builds, together with the reason a case's answer is NOT knowable when it
// is not.
//
// SEEDED. Every case is a pure function of (seed, dimensions). The seed is
// returned on the case so a failure can print it and be replayed exactly.
//
// The case it returns:
//   {seed, label, dims, template, isCircular, forward, reverse, expect}
// where expect is
//   {mode: 'exact', product}          the product is knowable; assert it
//   {mode: 'refusal', why}            the call must throw/return nothing
//   {mode: 'either', why, product}    throw loudly, or give exactly `product`;
//                                     anything else is a silent wrong answer
// plus expect.runs / expect.tail / expect.spansOrigin for the invariants that
// hold in every mode.

const COMP = { A: 'T', C: 'G', G: 'C', T: 'A', N: 'N' };
export function rc(s) {
  return s.split('').reverse().map((c) => COMP[c] ?? c).join('');
}

/** mulberry32: 32 bits of state, same numbers everywhere, no dependency. */
export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random sequence whose GC content targets `gc` (0..1). */
export function randomSeq(next, len, gc) {
  let out = '';
  for (let i = 0; i < len; i++) {
    const strong = next() < gc;
    out += strong ? (next() < 0.5 ? 'G' : 'C') : (next() < 0.5 ? 'A' : 'T');
  }
  return out;
}

function mutate(next, base) {
  const others = ['A', 'C', 'G', 'T'].filter((b) => b !== base);
  return others[Math.floor(next() * 3) % 3];
}

function splice(seq, at, piece) {
  return seq.slice(0, at) + piece + seq.slice(at + piece.length);
}

/** Longest run of one base, the quantity D10 says must survive into a product. */
export function longestRun(seq) {
  let best = 0, run = 0, prev = '';
  for (const c of seq) {
    run = c === prev ? run + 1 : 1;
    prev = c;
    if (run > best) best = run;
  }
  return best;
}

function countOccurrences(hay, needle) {
  let n = 0, p = hay.indexOf(needle);
  while (p !== -1) { n++; p = hay.indexOf(needle, p + 1); }
  return n;
}

/**
 * THE DIMENSIONS, as named in docs/design/pcr-test-scenarios.md:
 *   topology   'linear' | 'circular'      D1, D3 (circular cases are rotated so
 *                                         the amplicon spans the origin)
 *   gc         0.2 | 0.5 | 0.8            D8, D9
 *   tail       0 | 5 | 25                 D19, D20, D21
 *   mismatch   null | {offset}            D24, D25 (offset < 6: in the seed),
 *                                         D26 (offset >= 6: a bubble)
 *   homopolymer 0 | 12                    D10
 *   repeat     false | true               D13 (a second exact copy of the
 *                                         forward site, outside the amplicon)
 */
export function generateCase({ seed, topology, gc, tail, mismatch, homopolymer, repeat }) {
  const next = rng(seed);
  const LEN = 320;
  // THE PRIMER IS DESIGNED, NOT FIXED-LENGTH. A 22 nt primer at 20% GC scores
  // below the 40 C floor under the nearest-neighbour model, and a bench
  // designer lengthens an AT-rich primer rather than ordering one that will
  // not prime. Holding the length fixed would have tested the generator's
  // naivety, not the simulator. (S2: the first run refused 10 AT-rich cases
  // for exactly this reason.)
  const ANNEAL = gc <= 0.3 ? 32 : 22;
  const FWD_START = 60;
  const REV_END = 220;          // index of the reverse primer's rightmost base

  let body = randomSeq(next, LEN, gc);

  if (homopolymer) {
    // Inside the amplicon, clear of both primer sites: D10 asks that the run
    // comes through the product with its length unchanged.
    body = splice(body, 140, 'A'.repeat(homopolymer));
  }

  let fwdAnneal = body.slice(FWD_START, FWD_START + ANNEAL);
  const revFootprint = body.slice(REV_END - ANNEAL + 1, REV_END + 1);

  if (repeat) {
    // A second exact copy of the forward site, downstream of the reverse site
    // so it is outside the legal amplicon. D13: either the call throws as
    // ambiguous, or it returns the ONE legal product. Never the other band.
    body = splice(body, REV_END + 30, fwdAnneal);
  }

  const fwdTail = tail ? randomSeq(next, tail, 0.5) : '';
  const revTail = tail ? randomSeq(next, tail, 0.5) : '';

  let fwdAnnealPrimer = fwdAnneal;
  if (mismatch) {
    const i = ANNEAL - 1 - mismatch.offset;
    fwdAnnealPrimer = splice(fwdAnnealPrimer, i, mutate(next, fwdAnnealPrimer[i]));
  }
  const forward = fwdTail + fwdAnnealPrimer;
  const reverse = revTail + rc(revFootprint);

  // The product, by arithmetic: the whole forward primer, the template between
  // the two 3' ends, then the whole reverse primer reverse-complemented.
  const middle = body.slice(FWD_START + ANNEAL, REV_END - ANNEAL + 1);
  const product = forward + middle + rc(reverse);

  // Rotate a circle so the amplicon crosses index 0 (D3): the forward site then
  // sits near the end of the string and the reverse site near its start.
  const isCircular = topology === 'circular';
  const rotation = isCircular ? REV_END + 20 : 0;
  const template = isCircular ? body.slice(rotation) + body.slice(0, rotation) : body;

  // IS THE ANSWER KNOWABLE? Three things make it not:
  //  - a mismatch inside the 3' seed is not extendable, so the call must refuse;
  //  - an accidental second copy of a primer's 3' end (likely at 80% GC) makes
  //    which site is used a property of the template, not of the simulator;
  //  - a mismatch on an AT-rich duplex may legitimately fall under the Tm floor.
  const searchSpace = (isCircular ? template + template : template);
  const bothStrands = searchSpace + '#' + rc(searchSpace);
  const fwdProbe = fwdAnnealPrimer.slice(-18);
  const revProbe = rc(revFootprint).slice(-18);
  const fwdCopies = countOccurrences(bothStrands, fwdProbe);
  const revCopies = countOccurrences(bothStrands, revProbe);
  const expectedCopies = isCircular ? 2 : 1;   // a doubled circle shows each site twice
  const accidentalRepeat = !repeat
    && (fwdCopies > expectedCopies || revCopies > expectedCopies);

  let expect;
  if (mismatch && mismatch.offset < 6) {
    expect = {
      mode: 'refusal',
      why: `a mismatch ${mismatch.offset} nt from the 3' end is inside the ${6} nt seed: `
         + 'a 3\'-terminal mismatch is not extendable (D24/D25)',
    };
  } else if (gc >= 0.8) {
    // WHY GC-RICH CASES CANNOT ASSERT AN EXACT PRODUCT, and this is a corrected
    // invariant, not a loosened one (S2 run 1 threw on 3 of them): random DNA
    // at 80% GC carries near-copies of any 22 nt 3' end within a few hundred
    // bases - the first run found two sites 90 nt apart scoring above 50 C -
    // so WHICH site primes is a property of the template, not an error in the
    // simulator. Refusing loudly is the conservative, correct branch there.
    // What stays assertable, and is the whole point, is that it must not
    // quietly return a DIFFERENT product.
    expect = {
      mode: 'either',
      product,
      why: 'random DNA at 80% GC carries near-copies of the primer 3\' end, so a loud '
         + 'ambiguity refusal is as correct as the product (D8/D16)',
    };
  } else if (repeat || accidentalRepeat) {
    expect = {
      mode: 'either',
      product,
      why: repeat
        ? 'the forward site is planted twice, so the call must throw as ambiguous or '
          + 'return the one legal product (D13)'
        : 'the random template happens to carry a primer 3\' end more than once, so which '
          + 'site is used is not knowable (D13/D16)',
    };
  } else if (mismatch && gc <= 0.3) {
    expect = {
      mode: 'either',
      product,
      why: 'a mismatched duplex on an AT-rich template may legitimately fall below the '
         + 'Tm floor; refusing is correct, a different product is not (D9/D26)',
    };
  } else {
    expect = { mode: 'exact', product };
  }

  expect.designedProduct = product;
  expect.tail = fwdTail;
  expect.runs = homopolymer ? 'A'.repeat(homopolymer) : null;
  expect.spansOrigin = isCircular;

  return {
    seed,
    label: `${topology}/gc${Math.round(gc * 100)}/tail${tail}`
         + `/mm${mismatch ? mismatch.offset : 'none'}`
         + `/hp${homopolymer}/rep${repeat ? 1 : 0}`,
    dims: { topology, gc, tail, mismatch, homopolymer, repeat },
    template,
    isCircular,
    forward,
    reverse,
    expect,
  };
}

/** The bounded cross-product the suite runs. */
export const DIMENSIONS = {
  topology: ['linear', 'circular'],
  gc: [0.2, 0.5, 0.8],
  tail: [0, 5, 25],
  mismatch: [null, { offset: 0 }, { offset: 2 }, { offset: 10 }],
  homopolymer: [0, 12],
  repeat: [false, true],
};

export function allCases(baseSeed = 20261210) {
  const out = [];
  let i = 0;
  for (const topology of DIMENSIONS.topology)
    for (const gc of DIMENSIONS.gc)
      for (const tail of DIMENSIONS.tail)
        for (const mismatch of DIMENSIONS.mismatch)
          for (const homopolymer of DIMENSIONS.homopolymer)
            for (const repeat of DIMENSIONS.repeat)
              out.push(generateCase({
                seed: baseSeed + (i++ * 7919),   // one prime step per case, so the
                topology, gc, tail, mismatch,    // seed is a function of position
                homopolymer, repeat,
              }));
  return out;
}

export default { generateCase, allCases, DIMENSIONS, rc, rng, randomSeq, longestRun };
