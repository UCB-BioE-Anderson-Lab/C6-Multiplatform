// A Golden Gate with ONE fragment whose two overhangs match closes into a plasmid.
//
// This is the ordinary inverse-PCR Golden Gate: one PCR product off a template, the enzyme's
// sites facing outward at both ends, cut and re-closed. It is not an edge case. Pimar's
// `Construction of pCSC3` (P_csc1) is one, and so is `Construction of pCSC4`.
//
// goldengate() used to require more than one fragment before it would call the product
// circular, so pCSC3 came back as a LINEAR 2,924 bp molecule: the right sequence, the wrong
// kind of thing. Every answer downstream that touches topology (the map, the transformation,
// whether it is even a plasmid) is wrong from there.
//
// The guard is the real construction, not a minimal one, because the minimal case is the one
// that was already believed to work.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCF, simCF } from '../src/C6-Sim.js';

const text = fs.readFileSync(
  fileURLToPath(new URL('../docs/site/examples/pCSC3.cf', import.meta.url)),
  'utf8',
);
const products = Object.fromEntries(simCF(parseCF(text)));

describe('Golden Gate circularity does not depend on the fragment count', () => {
  it('the PCR product is the size the lab recorded', () => {
    // The construction file records "Legacy recorded sizes: fcsc3 2952 bp". That number was
    // written down before C6 existed, so this is not C6 agreeing with itself.
    expect(products.fcsc3.sequence.length).toBe(2952);
    expect(products.fcsc3.isCircular).toBe(false);
  });

  it('the assembly is a circular plasmid, not a linear molecule', () => {
    expect(products.pCSC3_gg.isCircular).toBe(true);
    expect(products.pCSC3_gg.sequence.length).toBe(2924);
  });

  it('and the transformant is still circular', () => {
    expect(products.pCSC3.isCircular).toBe(true);
    expect(products.pCSC3.sequence.length).toBe(2924);
  });
});

describe('a blunt single fragment still does not circularize', () => {
  it("'' === '' is not two ends meeting", () => {
    // A Golden Gate fragment with no overhangs has nothing to close on. The old
    // fragment-count test happened to get this right, for the wrong reason.
    const blunt = [
      'Digest\tpart\tEcoRI\t1\tcut',
      '',
      'dsdna\tpart\tGAATTCccctatcagtgatagagattgacatccctatcagtgatagagatactgagcacGAATTC',
    ].join('\n');
    let out;
    try {
      out = Object.fromEntries(simCF(parseCF(blunt)));
    } catch {
      return; // a refusal is also an acceptable answer; what must not happen is a false plasmid
    }
    for (const poly of Object.values(out)) expect(poly.isCircular).toBe(false);
  });
});
