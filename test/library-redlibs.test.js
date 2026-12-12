/**
 * RedLibs: rationally reduced degenerate libraries.
 *
 * **THE PAPER PUBLISHED NUMBERS, SO THE PAPER IS THE FIXTURE.** Jeschek, Gerngross & Panke
 * (Nat Commun 7:11163, 2016) report how many candidate sub-libraries their algorithm evaluated
 * for mCherry at three target sizes, how many colonies each library needs to be covered, and the
 * degenerate sequences their libraries came out as. Those are checks nobody here invented and
 * nobody here can quietly adjust: if this enumerates a different space from RedLibs, the counts
 * diverge immediately.
 *
 * The ranking itself is checked against an independent brute force written in the test, because
 * a search that has only ever been watched returning something is a claim rather than a search.
 */
import { describe, it, expect } from 'vitest';
import {
  IUPAC, ALL_CODES, degeneracy, memberCount, expandDegenerate,
  ksDistance, uniformCdf, gaussianCdf,
  countCandidates, reduceLibrary,
  picksForCoverage, picksForCompleteLibrary,
} from '../src/verbs/library/redlibs.js';
import { rbslib, DEFAULT_RBS_PATTERN } from '../src/C6-Oligos.js';

/** A 4 nt window with a smoothly skewed value landscape, standing in for a TIR prediction set. */
function synthetic() {
  const data = [];
  for (const a of 'ACGT') for (const b of 'ACGT') for (const c of 'ACGT') for (const d of 'ACGT') {
    const s = a + b + c + d;
    let v = 0;
    [...s].forEach((ch, i) => { v += 'ACGT'.indexOf(ch) * 4 ** (3 - i); });
    data.push({ sequence: s, value: Math.exp(v / 60) });
  }
  return data;
}

describe("the paper's own numbers", () => {
  it('evaluates the same candidate space RedLibs does', () => {
    // "RedLibs had to evaluate 4.3, 25.7 and 70.2 million different possible sub-libraries"
    // for mCherry at target sizes 4, 12 and 24 over an 8 nt window.
    expect(countCandidates(8, 4)).toBe(4259840);
    expect(countCandidates(8, 12)).toBe(25690112);
    expect(countCandidates(8, 24)).toBe(70189056);
  });

  it('reproduces the published picking effort, reduced against fully degenerate', () => {
    // 4x4, 12x12 and 24x24 libraries: "48, 432 and 1,726 picks would be necessary to achieve a
    // statistical likelihood of >95%".
    expect(picksForCoverage(4 * 4)).toBe(48);
    expect(picksForCoverage(12 * 12)).toBe(432);
    expect(picksForCoverage(24 * 24)).toBe(1726);
    // "the fully degenerate libraries would require approximately 5.0e7 (N6 x N6) and 1.3e10
    // (N8 x N8) picks to reach the same coverage" — the gap that is the argument for reducing.
    expect(picksForCoverage(4 ** 6 * 4 ** 6) / 5.0e7).toBeCloseTo(1, 1);
    expect(picksForCoverage(4 ** 8 * 4 ** 8) / 1.3e10).toBeCloseTo(1, 1);
  });

  it('the published libraries have the member counts the paper states', () => {
    expect(memberCount('YVRGGRGG')).toBe(24);   // Fig. 3, the 24-member XFP library
    expect(memberCount('VRGGAGGN')).toBe(24);   // Fig. 4b, vioC
    expect(memberCount('VRGGRGGW')).toBe(24);   // Fig. 4b, vioD
    expect(memberCount('DAGGRGGN')).toBe(24);   // Fig. 4b, vioE
    expect(memberCount('AGGGRRGS')).toBe(8);    // Fig. 5b, the fine-tuned vioC library
    expect(memberCount('RRGGRGGT')).toBe(8);    // Fig. 5b, the fine-tuned vioD library
  });

  it('expands a published library to the explicit sequences the paper lists beside it', () => {
    const members = expandDegenerate('YVRGGRGG');
    expect(members).toHaveLength(24);
    for (const m of ['CCAGGAGG', 'CAAGGGGG', 'TGGGGGGG', 'TAGGGAGG']) expect(members).toContain(m);
    expect(new Set(members).size).toBe(24);
  });

  it('states the combinatorial explosion the whole method exists to avoid', () => {
    expect((4 ** 6) ** 3 / 6.9e10).toBeCloseTo(1, 1);        // three genes, N6 each
    expect((4 ** 8) ** 3 / 2.8e14).toBeCloseTo(1, 1);        // three genes, N8 each
    expect(15 ** 8 / 2.5e9).toBeCloseTo(1, 1);               // degenerate sequences over 8 nt
  });

  it('separates "any one combination" from "all of them", which the prose conflates', () => {
    // The paper's wording is "covering all possible combinations"; its number answers the
    // narrower question. Both are reported here so a plan is built on the one it meant.
    expect(picksForCoverage(16)).toBe(48);
    expect(picksForCompleteLibrary(16)).toBe(92);
    expect(picksForCompleteLibrary(576)).toBeGreaterThan(picksForCoverage(576) * 2);
  });
});

describe('the IUPAC alphabet', () => {
  it('has 15 codes with the degeneracies the counting relies on', () => {
    expect(ALL_CODES).toHaveLength(15);
    expect(ALL_CODES.filter((c) => degeneracy(c) === 1)).toHaveLength(4);
    expect(ALL_CODES.filter((c) => degeneracy(c) === 2)).toHaveLength(6);
    expect(ALL_CODES.filter((c) => degeneracy(c) === 3)).toHaveLength(4);
    expect(ALL_CODES.filter((c) => degeneracy(c) === 4)).toHaveLength(1);
    for (const c of ALL_CODES) expect(IUPAC[c]).toMatch(/^[ACGT]+$/);
  });

  it('refuses a letter that is not a code, by name', () => {
    expect(() => degeneracy('X')).toThrow(/"X" is not an IUPAC nucleotide code/);
    expect(() => memberCount('ACGX')).toThrow(/"X"/);
  });

  it('refuses to enumerate a library past screening size rather than filling memory', () => {
    expect(() => expandDegenerate('N'.repeat(12))).toThrow(/stands for 16,777,216 sequences/);
    expect(memberCount('N'.repeat(12))).toBe(4 ** 12);   // the number itself is still free
  });
});

describe('the Kolmogorov-Smirnov distance', () => {
  const F = uniformCdf({ min: 0, max: 100 });

  it('is near zero for values that already lie where the target says', () => {
    // Four values at the midpoints of four equal quarters is as uniform as four values get.
    expect(ksDistance([12.5, 37.5, 62.5, 87.5], F)).toBeCloseTo(0.125, 6);
  });

  it('is large for values piled in one corner, which is the fully degenerate case', () => {
    expect(ksDistance([1, 2, 3, 4], F)).toBeGreaterThan(0.9);
  });

  it('takes the supremum on both sides of each step', () => {
    // All four values at the top: the deviation just BELOW the step is 0.96, and the paper's
    // strictly-less form is the side that sees it. Just above it is 0.04. Reporting only the
    // upper side would call this library a near-perfect match for a uniform target.
    expect(ksDistance([96, 96, 96, 96], F)).toBeCloseTo(0.96, 6);
  });

  it('refuses an empty distribution rather than calling it 0 or 1', () => {
    expect(() => ksDistance([], F)).toThrow(/is not 0 and not 1 — it is undefined/);
  });

  it('ranks a Gaussian target around a value', () => {
    const G = gaussianCdf({ mean: 50, sd: 10 });
    expect(G(50)).toBeCloseTo(0.5, 6);
    expect(G(60)).toBeCloseTo(0.8413, 3);
    expect(G(30)).toBeCloseTo(0.0228, 3);
    // Values clustered on the mean match a tight Gaussian better than a spread-out set does.
    expect(ksDistance([45, 48, 52, 55], G)).toBeLessThan(ksDistance([5, 25, 75, 95], G));
  });

  it('refuses a target with no width, where every library would score the same', () => {
    expect(() => uniformCdf({ min: 7, max: 7 })).toThrow(/has no width/);
    expect(() => gaussianCdf({ mean: 0, sd: 0 })).toThrow(/positive sd/);
  });
});

describe('the reduced-library search', () => {
  const data = synthetic();

  it('finds the same optimum as a brute force written independently', () => {
    const map = new Map(data.map((d) => [d.sequence, d.value]));
    const F = uniformCdf({
      min: Math.min(...data.map((d) => d.value)),
      max: Math.max(...data.map((d) => d.value)),
    });
    let bestD = Infinity, bestS = null;
    for (const a of ALL_CODES) for (const b of ALL_CODES) for (const c of ALL_CODES) for (const d of ALL_CODES) {
      const s = a + b + c + d;
      if (memberCount(s) !== 4) continue;
      const dks = ksDistance(expandDegenerate(s).map((x) => map.get(x)), F);
      if (dks < bestD - 1e-12 || (Math.abs(dks - bestD) < 1e-12 && s < bestS)) { bestD = dks; bestS = s; }
    }

    const r = reduceLibrary(data, { size: 4, top: 3 });
    expect(r.ranked[0].sequence).toBe(bestS);
    expect(r.ranked[0].dKS).toBeCloseTo(bestD, 12);
    expect(r.candidates).toBe(countCandidates(4, 4));
    expect(r.scored).toBe(r.candidates);
    expect(r.skipped).toBe(0);
    expect(r.coverage).toEqual({ have: 256, need: 256 });
  });

  it('returns a library of exactly the size asked for, ranked best first', () => {
    const r = reduceLibrary(data, { size: 6, top: 5 });
    expect(r.ranked).toHaveLength(5);
    for (const lib of r.ranked) {
      expect(memberCount(lib.sequence)).toBe(6);
      expect(lib.members).toHaveLength(6);
      expect(new Set(lib.members.map((m) => m.sequence)).size).toBe(6);
    }
    const scores = r.ranked.map((x) => x.dKS);
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);
    // and members come back ordered by value, which is how a library is read
    const vals = r.ranked[0].members.map((m) => m.value);
    expect([...vals].sort((a, b) => a - b)).toEqual(vals);
  });

  it('spreads a library across the range instead of piling it where the data piles', () => {
    // The synthetic landscape is exponential, so its members pile up at the bottom — the same
    // DIRECTION as the skew the paper reports for mCherry, where >99.5% of an N8 library falls
    // below 10% of the accessible range, though nothing that extreme. What is asserted is the
    // claim the method makes: the reduced library is less skewed than the pool it came out of.
    const lo = Math.min(...data.map((d) => d.value));
    const hi = Math.max(...data.map((d) => d.value));
    const bottomDecile = (v) => v < lo + 0.1 * (hi - lo);
    const poolShare = data.filter((d) => bottomDecile(d.value)).length / data.length;
    expect(poolShare).toBeGreaterThan(0.4);

    const best = reduceLibrary(data, { size: 4, top: 1 }).ranked[0];
    const libShare = best.members.filter((m) => bottomDecile(m.value)).length / best.members.length;
    expect(libShare).toBeLessThanOrEqual(0.25);
    expect(libShare).toBeLessThan(poolShare);
  });

  it('targets a sub-range, which is how the second round is designed from the first', () => {
    // The paper's fine-tuned violacein library: uniform over the LOWER part of the range for
    // VioC and the UPPER part for VioD, because the best first-round clones all had VioD > VioC.
    const lo = Math.min(...data.map((d) => d.value));
    const hi = Math.max(...data.map((d) => d.value));
    const mid = lo + (hi - lo) / 2;
    const lower = reduceLibrary(data, { size: 4, top: 1, target: uniformCdf({ min: lo, max: mid }) });
    const upper = reduceLibrary(data, { size: 4, top: 1, target: uniformCdf({ min: mid, max: hi }) });
    const maxOf = (r) => Math.max(...r.ranked[0].members.map((m) => m.value));
    const minOf = (r) => Math.min(...r.ranked[0].members.map((m) => m.value));
    expect(maxOf(lower)).toBeLessThan(mid * 1.2);
    expect(minOf(upper)).toBeGreaterThan(mid * 0.8);
    expect(lower.ranked[0].sequence).not.toBe(upper.ranked[0].sequence);
  });

  it('returns the same answer every time, which evolutionary search does not', () => {
    const a = reduceLibrary(data, { size: 8, top: 4 });
    const b = reduceLibrary(data, { size: 8, top: 4 });
    expect(a.ranked.map((x) => x.sequence)).toEqual(b.ranked.map((x) => x.sequence));
    // ties broken by sequence, so the order is total rather than whatever the walk reached first
    for (let i = 1; i < a.ranked.length; i++) {
      if (a.ranked[i].dKS === a.ranked[i - 1].dKS) {
        expect(a.ranked[i].sequence > a.ranked[i - 1].sequence).toBe(true);
      }
    }
  });

  it('honours a mask, which is how a real window is made searchable', () => {
    const r = reduceLibrary(data, { size: 2, mask: '.GG.', top: 3 });
    for (const lib of r.ranked) {
      expect(lib.sequence[1]).toBe('G');
      expect(lib.sequence[2]).toBe('G');
      for (const m of lib.members) expect(m.sequence.slice(1, 3)).toBe('GG');
    }
    expect(r.candidates).toBeLessThan(countCandidates(4, 2));
  });

  it('restricts the alphabet when asked', () => {
    const r = reduceLibrary(data, { size: 4, codes: ['A', 'C', 'G', 'T', 'N'], top: 5 });
    for (const lib of r.ranked) expect(lib.sequence).toMatch(/^[ACGTN]+$/);
  });
});

describe('the search fails closed', () => {
  const data = synthetic();

  it('refuses a size no product of degeneracies can reach, and says why', () => {
    expect(() => reduceLibrary(data, { size: 7 })).toThrow(/No degenerate sequence of this shape has exactly 7 members/);
    expect(() => reduceLibrary(data, { size: 7 })).toThrow(/Sizes like 5, 7 and 11 are unreachable/);
    expect(countCandidates(8, 7)).toBe(0);
    expect(countCandidates(4, 1000)).toBe(0);   // past 4^4, unreachable at this length
  });

  it('refuses a search too large to run, before running any of it', () => {
    const wide = [];
    for (let i = 0; i < 4 ** 8; i++) {
      let s = '', n = i;
      for (let k = 0; k < 8; k++) { s = 'ACGT'[n % 4] + s; n = Math.floor(n / 4); }
      wide.push({ sequence: s, value: i });
    }
    expect(() => reduceLibrary(wide, { size: 24 })).toThrow(/70,189,056 candidate libraries/);
    expect(() => reduceLibrary(wide, { size: 24 })).toThrow(/Nothing has been run/);
    // and a mask is the way through, exactly as the paper's own libraries are shaped
    const r = reduceLibrary(wide, { size: 24, mask: '..GG.GG.', top: 2 });
    expect(r.ranked[0].sequence.slice(2, 4)).toBe('GG');
    expect(memberCount(r.ranked[0].sequence)).toBe(24);
  });

  it('refuses a mask of the wrong length', () => {
    expect(() => reduceLibrary(data, { size: 4, mask: '.GG' })).toThrow(/is 3 long but the window is 4/);
  });

  it('refuses a degenerate entry in the input set', () => {
    const bad = [...data.slice(0, 10), { sequence: 'ACGN', value: 1 }];
    expect(() => reduceLibrary(bad, { size: 2 })).toThrow(/"N" is not A, C, G or T/);
  });

  it('refuses an input set of mixed window lengths', () => {
    const bad = [{ sequence: 'ACGT', value: 1 }, { sequence: 'ACG', value: 2 }];
    expect(() => reduceLibrary(bad, { size: 2 })).toThrow(/not all the same length/);
  });

  it('refuses a value that is not a number', () => {
    const bad = [{ sequence: 'ACGT', value: null }];
    expect(() => reduceLibrary(bad, { size: 2 })).toThrow(/has no finite value/);
  });

  it('skips and COUNTS a library whose members nobody has a value for', () => {
    // Partial input is legitimate — measured data is never complete — but a library scored on the
    // members that happen to be present is not a ranking of that library.
    const partial = data.filter((d) => !d.sequence.startsWith('T'));
    const r = reduceLibrary(partial, { size: 4, top: 3 });
    expect(r.coverage).toEqual({ have: 192, need: 256 });
    expect(r.skipped).toBeGreaterThan(0);
    expect(r.scored + r.skipped).toBe(r.candidates);
    for (const lib of r.ranked) for (const m of lib.members) expect(m.sequence.startsWith('T')).toBe(false);
  });

  it('refuses an empty input set', () => {
    expect(() => reduceLibrary([], { size: 4 })).toThrow(/nothing to rank/);
  });

  it('refuses a confidence of 1, where the answer is infinite', () => {
    expect(() => picksForCoverage(16, 1)).toThrow(/strictly between 0 and 1/);
    expect(() => picksForCompleteLibrary(16, 0)).toThrow(/strictly between 0 and 1/);
  });

  it('takes the input in any of the shapes a caller has it in', () => {
    const asPairs = data.map((d) => [d.sequence, d.value]);
    const asMap = new Map(asPairs);
    const asObject = Object.fromEntries(asPairs);
    const base = reduceLibrary(data, { size: 4, top: 1 }).ranked[0].sequence;
    for (const shape of [asPairs, asMap, asObject]) {
      expect(reduceLibrary(shape, { size: 4, top: 1 }).ranked[0].sequence).toBe(base);
    }
  });
});

describe('a chosen pattern reaches an oligo', () => {
  const orf = 'ATGAGCAAAGGAGAAGAACTTTTCACTGGATAA';
  const utr = 'TTGACAATTAATCATCGGCTCGTATAATGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGAAACAGCT';

  it('still designs what it designed before a pattern could be passed', () => {
    expect(DEFAULT_RBS_PATTERN).toBe('NVWGGRD');
    expect(rbslib(orf, utr, 'F')).toContain('nvwggrd');
    expect(rbslib(orf, utr, 'F', DEFAULT_RBS_PATTERN)).toBe(rbslib(orf, utr, 'F'));
    expect(memberCount(DEFAULT_RBS_PATTERN)).toBe(144);
  });

  it('grafts in a pattern a reduced-library search chose', () => {
    const oligo = rbslib(orf, utr, 'F', 'VRGGAGGN');
    expect(oligo).toContain('vrggaggn');
    expect(oligo).not.toContain('nvwggrd');
    // the constant bases next to the start codon are untouched, which is the point of the graft
    expect(oligo).toContain('aacagct');
  });

  it('refuses a pattern that is not IUPAC rather than ordering it', () => {
    expect(() => rbslib(orf, utr, 'F', 'VRGGAGGX')).toThrow(/"X" is not an IUPAC nucleotide code/);
  });

  it('carries the pattern into every oligo form that contains the library', () => {
    for (const form of ['F', 'G', 'S']) {
      expect(rbslib(orf, utr, form, 'VRGGAGGN')).toContain('vrggaggn');
    }
    // the reverse oligo anneals in the ORF and carries no library at all
    expect(rbslib(orf, utr, 'R', 'VRGGAGGN')).not.toContain('vrggaggn');
  });
});
