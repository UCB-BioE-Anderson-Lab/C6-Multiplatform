/**
 * Acceptance for the nearest-neighbour Tm in src/C6-Tm.js
 * (plan 20261210T101833-4c0b T2, Chris msg 1a2612aa84e0258e: defensible,
 * sourced from a paper, conservative).
 *
 * (a) every constant in the model cites its source;
 * (b) the transcribed SantaLucia 1998 Table 2 dH/dS reproduce the dG37 the
 *     paper prints in Table 1 (unified column), and Tm agrees with Biopython
 *     1.81 Tm_NN (DNA_NN3 = the same unified set, DNA_IMM1, saltcorr=6
 *     Owczarzy 2004, Na=50 mM, dnac1=dnac2=125 nM i.e. Ct/4 with Ct=0.25 uM),
 *     an independent implementation of the same published equations;
 *     and tm() reproduces the per-duplex Tm the four mismatch papers PRINT as
 *     their own predictions (read 2026-12-11 from the PDFs Chris supplied);
 * (d) a 3'-terminal mismatch lowers Tm;
 * (f) a penultimate mismatch, outside every IMM paper's data, is read both
 *     ways and the lower Tm kept (Chris msg 1a266475516b126c: consistent with
 *     the publications; Allawi & SantaLucia 1997 Biochemistry 36:10581).
 *
 * SantaLucia 1998 prints no per-duplex Tm (PMC19045 re-read 2026-12-11), and
 * SantaLucia & Hicks 2004 was not among the papers supplied; the mismatch
 * papers' printed predictions stand in for both.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { tm, tmCFS, NN, INIT_GC, INIT_AT, IMM } from 'src/C6-Tm.js';

describe('(a) every constant cites a paper', () => {
  it('each numeric const in the NN model has a sourced comment above it', () => {
    const src = readFileSync(new URL('../src/C6-Tm.js', import.meta.url), 'utf8');
    const model = src.split('// LEGACY')[0].split('\n');
    const cite = /(19|20)\d\d|SI definition|Chris msg/;
    const missing = [];
    model.forEach((line, i) => {
      if (!/^const [A-Z_]+ = [-\d[{]/.test(line)) return;
      // the comment block directly above (constants may share one block)
      let j = i - 1;
      while (j >= 0 && /^const /.test(model[j])) j--;
      let block = '';
      while (j >= 0 && /^\s*\/\//.test(model[j])) { block = model[j] + '\n' + block; j--; }
      if (!cite.test(block + line)) missing.push(line.trim());
    });
    expect(missing).toEqual([]);
  });
});

describe('(b) published values', () => {
  // SantaLucia 1998 PNAS 95:1460, Table 1, "Unified" column, dG37 kcal/mol.
  const dG37 = {
    'AA/TT': -1.00, 'AT/TA': -0.88, 'TA/AT': -0.58, 'CA/GT': -1.45,
    'GT/CA': -1.44, 'CT/GA': -1.28, 'GA/CT': -1.30, 'CG/GC': -2.17,
    'GC/CG': -2.24, 'GG/CC': -1.84,
  };
  for (const [k, g] of Object.entries(dG37)) {
    it(`Table 2 dH/dS reproduce Table 1 dG37 for ${k}`, () => {
      const [h, s] = NN[k];
      expect(Math.abs(h - 310.15 * s / 1000 - g)).toBeLessThan(0.05);
    });
  }
  it('initiation rows reproduce Table 1 dG37 (G.C 0.98, A.T 1.03)', () => {
    expect(Math.abs(INIT_GC[0] - 310.15 * INIT_GC[1] / 1000 - 0.98)).toBeLessThan(0.05);
    expect(Math.abs(INIT_AT[0] - 310.15 * INIT_AT[1] / 1000 - 1.03)).toBeLessThan(0.05);
  });

  // Biopython 1.81 Tm_NN, computed 2026-12-10 with the settings in the header.
  const S = 'CGTTCCAAAGATGTGGGCATGAGCTTAC';
  const ref = [
    ['UPenTest', 'CCAAAAGATCTATGAGCGGCTTCCCCCGCAG', null, 67.70],
    ['T7Promoter', 'TAATACGACTCACTATAGGG', null, 45.70],
    ['PolydT20', 'TTTTTTTTTTTTTTTTTTTT', null, 32.49],
    ['LambdaGt11Forward', 'GGTGGCGACGACTCCTGGAGCCCG', null, 71.24],
    ['28-mer perfect', S, S, 61.38],
    ['28-mer A.G internal', S, S.slice(0, 10) + 'C' + S.slice(11), 60.90],
    ['28-mer C.T internal', S, S.slice(0, 5) + 'T' + S.slice(6), 56.77],
  ];
  for (const [name, a, b, want] of ref) {
    it(`agrees with Biopython within 2 C: ${name}`, () => {
      expect(Math.abs(tm(a, b ?? a) - want)).toBeLessThan(2.0);
    });
  }

  // Tm PREDICTED and printed by the mismatch papers themselves (each one's
  // Table 1 or 2, "pred" column): 1 M NaCl, 4 x 10^-4 M total strand for
  // non-self-complementary duplexes (each table's footnote). Read from the PDFs
  // Chris supplied 2026-12-11 (msg 1a266187ac296c41). The mismatch is the
  // centre base (index 5) of each 11-mer, as the papers underline it; the third
  // field is the bottom-strand base opposite it. G.A and C.T reproduce to 0.1 C.
  // A.C and Peyret run 0.1 to 1.0 C under ours: their dH agrees to 0.1 kcal/mol
  // and their dS is 0.1-0.3 e.u. more negative, i.e. the Watson-Crick and
  // initiation set those two later papers used, not the mismatch table.
  const C = { A: 'T', C: 'G', G: 'C', T: 'A' };
  const printed = [
    // Allawi & SantaLucia 1998 Biochemistry 37:2170, Table 2
    ['G.A', 'CATGAAGCTAC', 'G', 50.2], ['G.A', 'CATGAGGCTAC', 'A', 51.8],
    ['G.A', 'CATGTAACTAC', 'G', 43.4], ['G.A', 'GATCAATGTAC', 'G', 47.6],
    ['G.A', 'GATCTATGTAC', 'G', 45.2], ['G.A', 'GATCTGTGTAC', 'A', 43.8],
    ['G.A', 'CCATCGCTACC', 'A', 52.5], ['G.A', 'CCATTGCTACC', 'A', 49.3],
    // Allawi & SantaLucia 1998 Nucleic Acids Res 26:2694, Table 2
    ['C.T', 'CACAGCAGGTC', 'T', 50.1], ['C.T', 'CATGACGCTAC', 'T', 46.8],
    ['C.T', 'CATGATGCTAC', 'C', 45.2], ['C.T', 'CATGTCACTAC', 'T', 40.3],
    ['C.T', 'CATGTTACTAC', 'C', 40.3], ['C.T', 'GAACGCTGTCC', 'T', 51.8],
    ['C.T', 'GACCTCCTGTG', 'T', 47.5],
    // Allawi & SantaLucia 1998 Biochemistry 37:9435, Table 2, pH 7.0
    ['A.C', 'CATGAAGCTAC', 'C', 43.9], ['A.C', 'GATCAATGTAC', 'C', 40.3],
    ['A.C', 'GATCTATGTAC', 'C', 38.8],
    // Peyret et al. 1999 Biochemistry 38:3468, Table 1
    ['A.A', 'CATGAAGCTAC', 'A', 46.5], ['A.A', 'CATGTAACTAC', 'A', 42.4],
    ['A.A', 'GATCTATGTAC', 'A', 41.0], ['C.C', 'CATGTCACTAC', 'C', 38.3],
    ['C.C', 'GATCTCTGTAC', 'C', 35.2], ['G.G', 'CATGAGGCTAC', 'G', 51.3],
    ['G.G', 'CATGTGACTAC', 'G', 43.8], ['G.G', 'CCATCGCTACC', 'G', 55.6],
    ['G.G', 'GATCTGTGTAC', 'G', 45.0], ['T.T', 'CATGATGCTAC', 'T', 47.6],
    ['T.T', 'CATGTTACTAC', 'T', 41.7], ['T.T', 'GATCTTTGTAC', 'T', 40.1],
  ];
  for (const [mm, s, opposite, want] of printed) {
    const tol = (mm === 'G.A' || mm === 'C.T') ? 0.06 : 1.05;
    it(`${mm} ${s}: the paper's printed predicted Tm ${want} C, within ${tol < 1 ? 0.1 : 1} C`, () => {
      const target = s.slice(0, 5) + C[opposite] + s.slice(6);
      expect(Math.abs(tm(s, target, { na: 1.0, ct: 4e-4 }) - want)).toBeLessThan(tol);
    });
  }
});

describe('(d) conservative direction', () => {
  const p = 'GTAAAACGACGGCCAGTG';
  it("a 3'-terminal mismatch lowers Tm below the matched duplex", () => {
    const matched = tm(p, p);
    for (const x of ['A', 'C', 'T']) {
      expect(tm(p, p.slice(0, -1) + x)).toBeLessThan(matched);
    }
  });
  it('an internal mismatch lowers Tm', () => {
    expect(tm(p, p.slice(0, 9) + 'T' + p.slice(10))).toBeLessThan(tm(p, p));
  });
  it('nothing pairable never anneals', () => {
    expect(tm('NNNNNN', 'NNNNNN')).toBe(-Infinity);
  });
  it('tmCFS stays the verbatim legacy form', () => {
    expect(tmCFS('NNNNNN', 'NNNNNN')).toBeCloseTo(-23.33, 2);
  });
});

// docs/PCR-ANNEAL-SPEC.md "What tm() refuses to score". Inputs found 2026-12-11
// by a random probe of mismatched duplexes; the first is the 402921 C decoy.
describe('(e) a duplex the model cannot represent is refused', () => {
  it('the 402921 C decoy: the refused segment is skipped, the best real one reported', () => {
    // its mismatched run is past the ceiling; a short exact stretch remains
    const t = tm('TGTAATAACCGACCGGTCATAC', 'TCTGAGTGCAGGGCGGTATTAC');
    expect(t).toBeGreaterThan(-273.15);
    expect(t).toBeLessThan(0);
  });
  const nonsense = [
    ['AAA', 'AGA'],                                         // 4595 C: dH > 0
    ['ACA', 'ATA'],                                         // -385527 C: below absolute zero
  ];
  for (const [a, b] of nonsense) {
    it(`${a} over ${b} gets no Tm`, () => {
      expect(tm(a, b)).toBe(-Infinity);
    });
  }
  it('no duplex reads hotter than the GG/CC polymer limit (128.9 C at 1 M)', () => {
    let seed = 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const B = 'ACGT';
    // 5000 seeded duplexes; before the fix 12 of these read above 128.9 C
    let hottest = -Infinity;
    for (let t = 0; t < 5000; t++) {
      const L = 8 + Math.floor(rnd() * 30), pm = rnd() * 0.5;
      let a = '', b = '';
      for (let i = 0; i < L; i++) a += B[Math.floor(rnd() * 4)];
      for (let i = 0; i < L; i++) b += rnd() < pm ? B[Math.floor(rnd() * 4)] : a[i];
      hottest = Math.max(hottest, tm(a, b));
    }
    expect(hottest).toBeLessThanOrEqual(128.9);
  });
  it('a single internal mismatch is still scored', () => {
    const p = 'GTAAAACGACGGCCAGTG';
    expect(tm(p, p.slice(0, 9) + 'T' + p.slice(10))).toBeGreaterThan(30);
  });
});

describe('(f) penultimate mismatch: the papers do not cover it, the lower Tm is kept', () => {
  const p = 'GTAAAACGACGGCCAGTG';
  const sub = (s, i, x) => s.slice(0, i) + x + s.slice(i + 1);
  // every position-1 and position-(n-2) substitution of a real primer
  for (const i of [1, p.length - 2]) {
    for (const x of 'ACGT'.replace(p[i], '')) {
      it(`${p} with ${x} at ${i}: no hotter than the frayed reading or the IMM reading`, () => {
        const t = tm(p, sub(p, i, x));
        const frayed = i === 1 ? tm(p.slice(2), p.slice(2)) : tm(p.slice(0, -2), p.slice(0, -2));
        expect(t).toBeLessThanOrEqual(frayed + 1e-9);
        expect(t).toBeLessThan(tm(p, p));
      });
    }
  }
  it('a stabilizing G.T stack at the penultimate position is not credited above fraying', () => {
    const a = 'AGCGTACGATCGAATCG', b = sub(a, 1, 'A');  // G over T at 1
    expect(tm(a, b)).toBeLessThanOrEqual(tm(a.slice(2), a.slice(2)) + 1e-9);
  });
  it('an interior mismatch two or more in is unchanged by the rule', () => {
    expect(tm(p, sub(p, 9, 'T'))).toBeGreaterThan(30);
  });
});

describe('(g) G.T values equal Allawi & SantaLucia 1997 Table 5', () => {
  // Biochemistry 36:10581, Table 5, read 2026-12-11 (Chris msg 1a266475516b126c)
  const table5 = {
    'AG/TT': [1.0, 0.9], 'AT/TG': [-2.5, -8.3], 'CG/GT': [-4.1, -11.7],
    'CT/GG': [-2.8, -8.0], 'GG/CT': [3.3, 10.4], 'GG/TT': [5.8, 16.3],
    'GT/CG': [-4.4, -12.3], 'GT/TG': [4.1, 9.5], 'TG/AT': [-0.1, -1.7],
    'TG/GT': [-1.4, -6.2], 'TT/AG': [-1.3, -5.3],
  };
  for (const [k, v] of Object.entries(table5)) {
    it(`${k} = ${v.join(', ')}`, () => expect(IMM[k]).toEqual(v));
  }
});
