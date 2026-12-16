/**
 * QuickChange: the acceptance tests.
 *
 * There is no CFS corpus to port — QuickChange is not in ConstructionFileSimulator either — so
 * these are built cases, one per decision in docs/QUICKCHANGE-SPEC.md. The letters match the
 * table in § 8 of that document, so a decision Chris overturns has one test to find.
 *
 * The template is generated from a fixed seed rather than written out, so it is reproducible,
 * long enough to be a plasmid, and free of the accidental repeats a hand-typed one would carry.
 */
import { describe, it, expect } from 'vitest';
import { simCF, quickchange } from '../src/C6-Sim.js';
import { plasmid, oligo, dsDNA, revcomp } from '../src/C6-Seq.js';

/**
 * A deterministic pseudo-random sequence. An LCG, so the fixture never moves.
 *
 * The multiplier is small on purpose: `1103515245 * x` for a 31-bit `x` exceeds 2^53, and in
 * JavaScript's doubles the low bits are then lost, which makes the low bits of the state (the
 * ones a `% 4` reads) all zero. The first draft of this file did that and produced 600 A's.
 */
function seq(n, seed = 12345) {
  const B = 'ACGT';
  let x = seed, out = '';
  for (let i = 0; i < n; i++) {
    x = (x * 48271) % 2147483647;
    out += B[(x >> 5) % 4];
  }
  return out;
}

const T = seq(600);
const P = 300;                      // the locus: the base at index P is what gets mutated
const other = (b) => ({ A: 'C', C: 'A', G: 'T', T: 'G' }[b]);

const qc = (f, r, t) => quickchange(oligo(f), oligo(r), t);

describe('QuickChange: substitution', () => {
  // (a)
  it('writes a point substitution and keeps the template length and origin', () => {
    const fwd = T.slice(P - 15, P) + other(T[P]) + T.slice(P + 1, P + 16);
    const rev = revcomp(fwd);
    const product = qc(fwd, rev, plasmid(T));

    const expected = T.slice(0, P) + other(T[P]) + T.slice(P + 1);
    expect(product.sequence).toBe(expected);
    expect(product.isCircular).toBe(true);
    expect(product.sequence.length).toBe(T.length);
  });

  // (i)
  it('accepts partially overlapping primers, the modern design', () => {
    const mut = other(T[P]);
    const fwd = T.slice(P - 15, P) + mut + T.slice(P + 1, P + 16);
    // The reverse primer is offset: it carries the same mutation but sits further 5' on the
    // other strand, so the two footprints overlap without coinciding.
    const revTop = T.slice(P - 25, P) + mut + T.slice(P + 1, P + 11);
    const product = qc(fwd, revcomp(revTop), plasmid(T));

    expect(product.sequence).toBe(T.slice(0, P) + mut + T.slice(P + 1));
  });

  // (k)
  it('handles a locus straddling the template origin', () => {
    // Rotate the template so the locus sits 5 bases before index 0.
    const rot = T.slice(P - 5) + T.slice(0, P - 5);     // the mutated base is now at index 5
    const mut = other(rot[5]);
    const fwd = rot.slice(rot.length - 10) + rot.slice(0, 5) + mut + rot.slice(6, 21);
    const product = qc(fwd, revcomp(fwd), plasmid(rot));

    const expected = rot.slice(0, 5) + mut + rot.slice(6);
    expect(product.sequence.length).toBe(rot.length);
    // The footprint straddles the origin, so the product is the same circle at another origin.
    expect((expected + expected).includes(product.sequence)).toBe(true);
  });
});

describe('QuickChange: insertion and deletion', () => {
  // (b)
  it('writes a 6 bp insertion', () => {
    const ins = 'GGATCC';
    const fwd = T.slice(P - 15, P) + ins + T.slice(P, P + 15);
    const product = qc(fwd, revcomp(fwd), plasmid(T));

    expect(product.sequence).toBe(T.slice(0, P) + ins + T.slice(P));
    expect(product.sequence.length).toBe(T.length + 6);
  });

  // (d)
  it('writes a 9 bp deletion', () => {
    const fwd = T.slice(P - 15, P) + T.slice(P + 9, P + 24);
    const product = qc(fwd, revcomp(fwd), plasmid(T));

    expect(product.sequence).toBe(T.slice(0, P) + T.slice(P + 9));
    expect(product.sequence.length).toBe(T.length - 9);
  });
});

describe('QuickChange: what it refuses', () => {
  // (c)
  it('refuses back-to-back primers and names the KLD route', () => {
    const fwd = T.slice(P, P + 25);                       // 3' end points right
    const rev = revcomp(T.slice(P - 25, P));              // 3' end points left, no overlap
    expect(() => qc(fwd, rev, plasmid(T)))
      .toThrow(/do not overlap[\s\S]*pcr \/ phosphorylate \/ ligate/);
  });

  // (e)
  it('refuses primers that spell different mutations', () => {
    const fwd = T.slice(P - 15, P) + 'A' + T.slice(P + 1, P + 16);
    const revTop = T.slice(P - 15, P) + 'C' + T.slice(P + 1, P + 16);
    expect(() => qc(fwd, revcomp(revTop), plasmid(T))).toThrow(/disagree about the product/);
  });

  // (f)
  it('refuses a template carrying the locus twice', () => {
    const dup = T + T.slice(P - 40, P + 40);
    const fwd = T.slice(P - 15, P) + other(T[P]) + T.slice(P + 1, P + 16);
    expect(() => qc(fwd, revcomp(fwd), plasmid(dup))).toThrow(/Multiple annealing sites/);
  });

  // (g)
  it('refuses a library template rather than dropping its slots', () => {
    const lib = { ...plasmid(T), slots: [{ start: 10, end: 16, bins: ['NNNNNN'] }] };
    const fwd = T.slice(P - 15, P) + other(T[P]) + T.slice(P + 1, P + 16);
    expect(() => qc(fwd, revcomp(fwd), lib)).toThrow(/library template is not simulated/);
  });

  // (h)
  it("refuses a primer with no 5' homology arm rather than guessing its footprint", () => {
    // The mutation sits 3 bases in from the forward primer's 5' end, so no candidate footprint
    // has 8 bases of exact 5' homology. The reverse primer is a sound offset design, so the
    // forward primer is the only thing wrong with this reaction.
    const mut = other(T[P]);
    const fwd = T.slice(P - 3, P) + mut + T.slice(P + 1, P + 25);
    const revTop = T.slice(P - 25, P) + mut + T.slice(P + 1, P + 11);
    expect(() => qc(fwd, revcomp(revTop), plasmid(T))).toThrow(/5' end on the template/);
  });

  // (j)
  it('refuses a linear template', () => {
    const fwd = T.slice(P - 15, P) + other(T[P]) + T.slice(P + 1, P + 16);
    expect(() => qc(fwd, revcomp(fwd), dsDNA(T)))
      .toThrow(/needs a circular template[\s\S]*pcr \/ phosphorylate \/ ligate/);
  });
});

describe('QuickChange: through a construction file', () => {
  // (l)
  it('parses and simulates from construction-file text', () => {
    const fwd = T.slice(P - 15, P) + other(T[P]) + T.slice(P + 1, P + 16);
    const input = {
      steps: [{ operation: 'QuickChange', forward_oligo: 'qcF', reverse_oligo: 'qcR',
                template: 'pTemplate', output: 'pMut' }],
      sequences: { qcF: oligo(fwd), qcR: oligo(revcomp(fwd)), pTemplate: plasmid(T) },
    };
    const out = simCF(input);
    const row = out.find((r) => r[0] === 'pMut');
    expect(row).toBeTruthy();
    expect(row[1].sequence).toBe(T.slice(0, P) + other(T[P]) + T.slice(P + 1));
    expect(row[1].isCircular).toBe(true);
  });
});
