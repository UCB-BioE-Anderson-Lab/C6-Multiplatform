/**
 * CFS TmCalculator calibration corpus: all 26 UPenn cases from
 * TmCalculatorTest.java, ported verbatim from ConstructionFileSimulator at
 * commit 0e5cbb5.
 *
 * C6-Multiplatform has NO Tm implementation today. Stage 2 of the PCR port adds
 * src/C6-Tm.js exporting tm(seqA, seqB) over two aligned strings, a verbatim
 * port of CFS's TmCalculator (including its 60.0 constant), so that these 26
 * cases transfer as a pass/fail check ON THE PORT rather than as a fresh
 * calibration exercise.
 *
 * So every case here is expected-fail for ONE reason: src/C6-Tm.js does not
 * exist. The import is lazy so that each case fails on its own rather than the
 * whole file failing to load. When C6-Tm.js lands, drop the `.fails`.
 *
 * CFS asserts a RANGE (result > lo && result < hi), not a point value; the
 * ranges are carried over exactly.
 */
import { describe, it, expect } from 'vitest';

/** Lazy so a missing module fails each case, not the file's collection. */
async function tm(seqA, seqB) {
  let mod;
  try {
    mod = await import('src/C6-Tm.js');
  } catch (e) {
    throw new Error('src/C6-Tm.js not implemented yet (stage 2 of the PCR port): ' + e.message);
  }
  return mod.tm(seqA, seqB);
}

// expected-fail, all 26: src/C6-Tm.js does not exist yet. Stage 2 of the port adds it.
describe('CFS TmCalculator UPenn corpus', () => {

  it.fails('UPenTest', async () => {
    const s1 = 'CCAAAAGATCTATGAGCGGCTTCCCCCGCAG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(72.0);
    expect(result).toBeLessThan(74.0);
  });

  it.fails('T7Promoter', async () => {
    const s1 = 'TAATACGACTCACTATAGGG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it.fails('T3Promoter', async () => {
    const s1 = 'CAATTAACCCTCACTAAAGG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it.fails('M13Forward_20', async () => {
    const s1 = 'GTAAAACGACGGCCAGTG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(53.0);
    expect(result).toBeLessThan(55.0);
  });

  it.fails('M13Forward_41', async () => {
    const s1 = 'GGTTTTCCCAGTCACGAC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(53.0);
    expect(result).toBeLessThan(55.0);
  });

  it.fails('M13Forward_27', async () => {
    const s1 = 'GGAAACAGCTATGACCATG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  it.fails('M13Forward_48', async () => {
    const s1 = 'AGCGGATAACAATTTCACAC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(50.0);
    expect(result).toBeLessThan(52.0);
  });

  it.fails('SP6Promoter', async () => {
    const s1 = 'TACGATTTAGGTGACACTATAG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(52.0);
    expect(result).toBeLessThan(54.0);
  });

  it.fails('pBluescriptSK', async () => {
    const s1 = 'CGCTCTAGAACTAGTGGATC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  it.fails('pBluescriptKS', async () => {
    const s1 = 'CTCGAGGTCGACGGTATCG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  it.fails('LambdaGt11Forward', async () => {
    const s1 = 'GGTGGCGACGACTCCTGGAGCCCG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(70.0);
    expect(result).toBeLessThan(72.0);
  });

  it.fails('LambdaGt11Reverse', async () => {
    const s1 = 'TTGACACCAGACCAACTGGTAATG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(58.0);
    expect(result).toBeLessThan(60.0);
  });

  it.fails('LambdaGt10Forward', async () => {
    const s1 = 'AGCAAGTTCAGCCTGGTTAAG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(55.0);
    expect(result).toBeLessThan(57.0);
  });

  it.fails('LambdaGt10Reverse', async () => {
    const s1 = 'CTTATGAGTATTTCTTCCAGGGTA';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  it.fails('pBR322Bam_HI_CW', async () => {
    const s1 = 'CACTATCGACTACGCGATCA';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(54.0);
    expect(result).toBeLessThan(56.0);
  });

  it.fails('pBR322Bam_HI_CCW', async () => {
    const s1 = 'ATGCGTCCGGCGTAGA';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  it.fails('pBR322Eco_RI_CW', async () => {
    const s1 = 'GTATCACGAGGCCCTT';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(49.0);
    expect(result).toBeLessThan(51.0);
  });

  it.fails('pBR322Eco_RI_CCW', async () => {
    const s1 = 'GATAAGCTGTCAAAC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  it.fails('pBR322HIND_III_CW', async () => {
    const s1 = 'GACAGCTTATCATCG';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  it.fails('pBR322HIND_III_CCW', async () => {
    const s1 = 'GCAATTTAACTGTGAT';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(41.0);
    expect(result).toBeLessThan(43.0);
  });

  it.fails('pBR322Pst_I_CW', async () => {
    const s1 = 'GCTAGAGTAAGTAGTT';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(43.0);
    expect(result).toBeLessThan(45.0);
  });

  it.fails('pBR322Pst_I_CCW', async () => {
    const s1 = 'AACGACGAGCGTGAC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(47.0);
    expect(result).toBeLessThan(49.0);
  });

  it.fails('pBR322Sal_I_CW', async () => {
    const s1 = 'ATGCAGGAGTCGCAT';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(45.0);
    expect(result).toBeLessThan(47.0);
  });

  it.fails('pBR322Sal_I_CCW', async () => {
    const s1 = 'AGTCATGCCCCGCGC';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(51.0);
    expect(result).toBeLessThan(53.0);
  });

  it.fails('RandomHexamer', async () => {
    const s1 = 'NNNNNN';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(57.0);
    expect(result).toBeLessThan(59.0);
  });

  it.fails('PolydT20', async () => {
    const s1 = 'TTTTTTTTTTTTTTTTTTTT';
    const result = await tm(s1, s1);
    expect(result).toBeGreaterThan(34.0);
    expect(result).toBeLessThan(36.0);
  });

});
