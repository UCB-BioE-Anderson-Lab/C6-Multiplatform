/**
 * CFS TmCalculator calibration corpus: all 26 UPenn cases from
 * TmCalculatorTest.java, ported verbatim from ConstructionFileSimulator at
 * commit 0e5cbb5. CFS asserts a RANGE (result > lo && result < hi); the
 * ranges are carried over exactly.
 *
 * These ranges are NOT the acceptance for tm(). They came from CFS's own
 * calibration, 11 of them fail on CFS's Java too, and their source is not
 * cited. Since plan 20261210T101833-4c0b (Chris msg 1a2612aa84e0258e) tm() is
 * the SantaLucia 1998 nearest-neighbour model with the Owczarzy 2004 Na+
 * correction at 50 mM Na+ and Ct 0.25 uM; its acceptance is
 * test/tm-nn.test.js. Here 3 of 26 fall in range (CFS's formula: 15). The NN
 * model sits below most ranges, which is the conservative direction he asked
 * for; no published constant was refitted to move them. The legacy formula
 * is still exported as tmCFS().
 */
import { describe, it, expect } from 'vitest';

import { tm } from 'src/C6-Tm.js';  // the NN model, the default since plan 20261210T101833-4c0b

describe('CFS TmCalculator UPenn corpus', () => {

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 67.70.
  it.fails('UPenTest', () => {
    const s1 = 'CCAAAAGATCTATGAGCGGCTTCCCCCGCAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(72.0);
    expect(result).toBeLessThan(74.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 45.70.
  it.fails('T7Promoter', () => {
    const s1 = 'TAATACGACTCACTATAGGG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 46.37.
  it.fails('T3Promoter', () => {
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

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 52.58.
  it.fails('M13Forward_41', () => {
    const s1 = 'GGTTTTCCCAGTCACGAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(53.0);
    expect(result).toBeLessThan(55.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 49.46.
  it.fails('M13Forward_27', () => {
    const s1 = 'GGAAACAGCTATGACCATG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 49.19.
  it.fails('M13Forward_48', () => {
    const s1 = 'AGCGGATAACAATTTCACAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 46.92.
  it.fails('SP6Promoter', () => {
    const s1 = 'TACGATTTAGGTGACACTATAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 50.71.
  it.fails('pBluescriptSK', () => {
    const s1 = 'CGCTCTAGAACTAGTGGATC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 56.89.
  it.fails('pBluescriptKS', () => {
    const s1 = 'CTCGAGGTCGACGGTATCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  it('LambdaGt11Forward', () => {
    const s1 = 'GGTGGCGACGACTCCTGGAGCCCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(70.0);
    expect(result).toBeLessThan(72.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 56.19.
  it.fails('LambdaGt11Reverse', () => {
    const s1 = 'TTGACACCAGACCAACTGGTAATG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 54.23.
  it.fails('LambdaGt10Forward', () => {
    const s1 = 'AGCAAGTTCAGCCTGGTTAAG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(55.0);
    expect(result).toBeLessThan(57.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 50.01.
  it.fails('LambdaGt10Reverse', () => {
    const s1 = 'CTTATGAGTATTTCTTCCAGGGTA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 52.91.
  it.fails('pBR322Bam_HI_CW', () => {
    const s1 = 'CACTATCGACTACGCGATCA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 55.89.
  it.fails('pBR322Bam_HI_CCW', () => {
    const s1 = 'ATGCGTCCGGCGTAGA';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  it('pBR322Eco_RI_CW', () => {
    const s1 = 'GTATCACGAGGCCCTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(49.0);
    expect(result).toBeLessThan(51.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 37.78.
  it.fails('pBR322Eco_RI_CCW', () => {
    const s1 = 'GATAAGCTGTCAAAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 40.75.
  it.fails('pBR322HIND_III_CW', () => {
    const s1 = 'GACAGCTTATCATCG';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 37.79.
  it.fails('pBR322HIND_III_CCW', () => {
    const s1 = 'GCAATTTAACTGTGAT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 37.83.
  it.fails('pBR322Pst_I_CW', () => {
    const s1 = 'GCTAGAGTAAGTAGTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 51.09.
  it.fails('pBR322Pst_I_CCW', () => {
    const s1 = 'AACGACGAGCGTGAC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(47.0);
    expect(result).toBeLessThan(49.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 48.93.
  it.fails('pBR322Sal_I_CW', () => {
    const s1 = 'ATGCAGGAGTCGCAT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(45.0);
    expect(result).toBeLessThan(47.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 59.21.
  it.fails('pBR322Sal_I_CCW', () => {
    const s1 = 'AGTCATGCCCCGCGC';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives -Infinity.
  it.fails('RandomHexamer', () => {
    const s1 = 'NNNNNN';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(57.0);
    expect(result).toBeLessThan(59.0);
  });

  // expected-fail: the NN model (SantaLucia 1998 + Owczarzy 2004) gives 32.49.
  it.fails('PolydT20', () => {
    const s1 = 'TTTTTTTTTTTTTTTTTTTT';
    const result = tm(s1, s1);
    expect(result).toBeGreaterThan(34.0);
    expect(result).toBeLessThan(36.0);
  });

});
