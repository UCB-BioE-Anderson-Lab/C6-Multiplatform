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
 * (d) a 3'-terminal mismatch lowers Tm.
 *
 * Not met here: a Tm value PRINTED in SantaLucia 1998 or SantaLucia & Hicks
 * 2004 for a specific duplex. The PNAS text reached from this run (PMC19045)
 * prints no per-sequence Tm, its worked example (Fig. 1, CGTTGA) is an image,
 * and the Annual Reviews / ACS copies returned 403. Left as it.todo.
 *
 * Searched again 2026-12-11 (plan 20261211T075003-529e P2), still no printed Tm:
 *   - SantaLucia 1998, PMC19045 full text re-read for every "T M" / "°C": the only
 *     per-duplex Tm statement is that Breslauer's parameters mispredict
 *     CACAG.CTGTG by 31 C, an error and not a Tm. No table of Tm values.
 *   - SantaLucia & Hicks 2004 (10.1146/annurev.biophys.32.110601.141800):
 *     annualreviews.org PDF HTTP 403; Unpaywall lists no open copy; web
 *     search found no author or course copy.
 * The it.todo stays until somebody with library access reads the 2004 review.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { tm, tmCFS, NN, INIT_GC, INIT_AT } from 'src/C6-Tm.js';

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

  it.todo('a duplex Tm printed in SantaLucia 1998 or SantaLucia & Hicks 2004, within 2 C');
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
