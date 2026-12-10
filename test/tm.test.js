/**
 * CFS TmCalculator calibration corpus: all 26 UPenn cases from
 * TmCalculatorTest.java, ported verbatim from ConstructionFileSimulator at
 * commit 0e5cbb5.
 *
 * src/C6-Tm.js is a verbatim port of CFS's TmCalculator (60.0 constant
 * included). 15 cases pass. The other 11 are it.fails because CFS's OWN Java
 * TmCalculator.run puts them outside the asserted range too (checked 2026-12-10
 * by compiling TmCalculator.java and running it with -ea: UPenTest 67.68 vs
 * 72-74, RandomHexamer -23.33 vs 57-59). Whether to keep the CFS formula or
 * recalibrate it is the principal's decision; until then the port stays verbatim.
 *
 * CFS asserts a RANGE (result > lo && result < hi), not a point value; the
 * ranges are carried over exactly.
 */
import { describe, it, expect } from 'vitest';

import { tm } from 'src/C6-Tm.js';

describe('CFS TmCalculator UPenn corpus', () => {

  // expected-fail: CFS's own TmCalculator gives 67.68 here, outside the range.
  it.fails('UPenTest', () => {
    const s1 = 'CCAAAAGATCTATGAGCGGCTTCCCCCGCAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(72.0);
    expect(result).toBeLessThan(74.0);
  });

  it('T7Promoter', () => {
    const s1 = 'TAATACGACTCACTATAGGG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it('T3Promoter', () => {
    const s1 = 'CAATTAACCCTCACTAAAGG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it('M13Forward_20', () => {
    const s1 = 'GTAAAACGACGGCCAGTG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(53.0);
    expect(result).toBeLessThan(55.0);
  });

  it('M13Forward_41', () => {
    const s1 = 'GGTTTTCCCAGTCACGAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(53.0);
    expect(result).toBeLessThan(55.0);
  });

  it('M13Forward_27', () => {
    const s1 = 'GGAAACAGCTATGACCATG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  it('M13Forward_48', () => {
    const s1 = 'AGCGGATAACAATTTCACAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it('SP6Promoter', () => {
    const s1 = 'TACGATTTAGGTGACACTATAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  it('pBluescriptSK', () => {
    const s1 = 'CGCTCTAGAACTAGTGGATC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  it('pBluescriptKS', () => {
    const s1 = 'CTCGAGGTCGACGGTATCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  // expected-fail: CFS's own TmCalculator gives 69.92 here, outside the range.
  it.fails('LambdaGt11Forward', () => {
    const s1 = 'GGTGGCGACGACTCCTGGAGCCCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(70.0);
    expect(result).toBeLessThan(72.0);
  });

  // expected-fail: CFS's own TmCalculator gives 57.96 here, outside the range.
  it.fails('LambdaGt11Reverse', () => {
    const s1 = 'TTGACACCAGACCAACTGGTAATG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  it('LambdaGt10Forward', () => {
    const s1 = 'AGCAAGTTCAGCCTGGTTAAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(55.0);
    expect(result).toBeLessThan(57.0);
  });

  it('LambdaGt10Reverse', () => {
    const s1 = 'CTTATGAGTATTTCTTCCAGGGTA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  it('pBR322Bam_HI_CW', () => {
    const s1 = 'CACTATCGACTACGCGATCA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  // expected-fail: CFS's own TmCalculator gives 54.38 here, outside the range.
  it.fails('pBR322Bam_HI_CCW', () => {
    const s1 = 'ATGCGTCCGGCGTAGA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  // expected-fail: CFS's own TmCalculator gives 51.81 here, outside the range.
  it.fails('pBR322Eco_RI_CW', () => {
    const s1 = 'GTATCACGAGGCCCTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(49.0);
    expect(result).toBeLessThan(51.0);
  });

  // expected-fail: CFS's own TmCalculator gives 43.07 here, outside the range.
  it.fails('pBR322Eco_RI_CCW', () => {
    const s1 = 'GATAAGCTGTCAAAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  // expected-fail: CFS's own TmCalculator gives 45.8 here, outside the range.
  it.fails('pBR322HIND_III_CW', () => {
    const s1 = 'GACAGCTTATCATCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  it('pBR322HIND_III_CCW', () => {
    const s1 = 'GCAATTTAACTGTGAT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  it('pBR322Pst_I_CW', () => {
    const s1 = 'GCTAGAGTAAGTAGTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  // expected-fail: CFS's own TmCalculator gives 51.27 here, outside the range.
  it.fails('pBR322Pst_I_CCW', () => {
    const s1 = 'AACGACGAGCGTGAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(47.0);
    expect(result).toBeLessThan(49.0);
  });

  // expected-fail: CFS's own TmCalculator gives 48.53 here, outside the range.
  it.fails('pBR322Sal_I_CW', () => {
    const s1 = 'ATGCAGGAGTCGCAT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(45.0);
    expect(result).toBeLessThan(47.0);
  });

  // expected-fail: CFS's own TmCalculator gives 56.73 here, outside the range.
  it.fails('pBR322Sal_I_CCW', () => {
    const s1 = 'AGTCATGCCCCGCGC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  // expected-fail: CFS's own TmCalculator gives -23.33 here, outside the range.
  it.fails('RandomHexamer', () => {
    const s1 = 'NNNNNN';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(57.0);
    expect(result).toBeLessThan(59.0);
  });

  it('PolydT20', () => {
    const s1 = 'TTTTTTTTTTTTTTTTTTTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(34.0);
    expect(result).toBeLessThan(36.0);
  });

});
