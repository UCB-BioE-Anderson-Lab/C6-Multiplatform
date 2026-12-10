import { describe, it, expect } from 'vitest';
import { runFunction } from '../../src/c6-server/registry.js';
import { PCR } from '../../src/C6-Sim.js';
import { oligo, dsDNA } from '../../src/C6-Seq.js';

// The Apps Script / API entry point for PCR. It used to pass only args[0]
// to Sim.PCR(forward, reverse, template), so every call threw a TypeError.
const FWD = 'gacttGAATTCgcggccgctTCTAGAgTCCCTATCAGTGATAGAG';
const REV = 'catcaACTAGTaGTGCTCAGTATCTCTATCAC';
const TMPL = 'tccctatcagtgatagagattgacatccctatcagtgatagagatactgagcac';

describe('registry pcr', () => {
  it('passes forward, reverse and template through from sequence strings', () => {
    const expected = PCR(oligo(FWD), oligo(REV), dsDNA(TMPL));
    const result = runFunction('pcr', [FWD, REV, TMPL]);
    expect(result.sequence).toBe(expected.sequence);
  });

  it('accepts Polynucleotides as well as strings', () => {
    const expected = PCR(oligo(FWD), oligo(REV), dsDNA(TMPL));
    const result = runFunction('pcr', [oligo(FWD), oligo(REV), dsDNA(TMPL)]);
    expect(result.sequence).toBe(expected.sequence);
  });

  it('refuses a call that is missing an argument', () => {
    expect(() => runFunction('pcr', [FWD, REV])).toThrow(/pcr needs 3 arguments/);
  });
});
