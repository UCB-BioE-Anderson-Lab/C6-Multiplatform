/**
 * The multi-template loop's own claims — docs/PCR-MULTITEMPLATE-SPEC.md.
 *
 * The CFS corpus (test/pcr-corpus.test.js) says SOE, PCA and Klenow produce the right thing.
 * What it cannot say is what the loop does when there is NO product or MORE THAN ONE, and those
 * are the two decisions the spec makes that CFS does not. A check that has never been seen to
 * fail is a claim, not an enforcer.
 */
import { describe, it, expect } from 'vitest';
import { PCR, MAX_CYCLES } from 'src/C6-Sim.js';
import { dsDNA, plasmid, oligo, comparePolynucleotides } from 'src/C6-Seq.js';

// Built so each primer has exactly ONE site on each fragment: the pool's ambiguity check fires
// on a repeated site, and a fixture with a repeat would test that instead of what is meant here.
const LEFT  = 'AATGGACCATGAAGGCTGAAGTCAGGCCTGATTAAGG';
const RIGHT = 'CGTTACGGATCCAAGCTTGGCATCGTACCATTTGAGACCTAAC';
const FWD = 'ccaaaGGTCTCaAATGGACCATGAAGGCTGAAGTCA';
const REV = 'cagttGGTCTCaGTTAGGTCTCAAATGGTACGATGC';
const MID = 'ACGTACGTACGTAAAACCCCGGGGTTTTACGATCAGCTTACGGATTCCAAG';

describe('one linear template reaches the same answer down both paths', () => {
  // The spec says a single template keeps the rotation path and a list enters the pool. If the
  // two disagreed, every SOE would be built on a rule the ordinary PCR case does not obey.
  it('a one-element list is the bare template', () => {
    const t = dsDNA(LEFT + MID + RIGHT);
    expect(comparePolynucleotides(PCR(oligo(FWD), oligo(REV), t),
                                  PCR(oligo(FWD), oligo(REV), [t]))).toBe(true);
  });
});

describe('a pool with no product says so', () => {
  it('two fragments that do not overlap', () => {
    // SOE needs the fragments to share ends. These do not: the forward primer's site is on one
    // and the reverse primer's on the other, and nothing joins them, so no strand ever carries
    // both primers. "No product" and "a product" must not render the same.
    const a = dsDNA(LEFT + MID);
    const b = dsDNA('TTTGCACGAGCTTCAGGTACCGATCGTTACGGATTTAAGCTT' + RIGHT);
    expect(() => PCR(oligo(FWD), oligo(REV), [a, b]))
      .toThrow(/No product.*none of them carries both primers/s);
  });
});

describe('a pool with two products is an error, not a first-one-wins', () => {
  it('two templates with the same ends and different middles give two bands', () => {
    // A real reaction here gives two bands on a gel. CFS would return whichever it found first.
    const short = dsDNA(LEFT + MID + RIGHT);
    const long  = dsDNA(LEFT + MID + 'GGATCCTTAAGGCCAATTCGGCCAATTCC' + RIGHT);
    expect(() => PCR(oligo(FWD), oligo(REV), [short, long]))
      .toThrow(/More than one product/);
  });
});

describe('a circular template never enters the pool', () => {
  it('because extension along a circle does not terminate', () => {
    expect(() => PCR(oligo(FWD), oligo(REV), [plasmid(LEFT + MID + RIGHT), dsDNA(LEFT + MID + RIGHT)]))
      .toThrow(/circular template cannot go in the multi-template pool/);
  });
});

describe('the guards are real numbers, not sentences', () => {
  it('MAX_CYCLES is finite', () => {
    expect(MAX_CYCLES).toBeGreaterThan(0);
    expect(Number.isFinite(MAX_CYCLES)).toBe(true);
  });
});
