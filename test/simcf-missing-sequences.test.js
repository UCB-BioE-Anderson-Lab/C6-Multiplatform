import { describe, it, expect } from 'vitest';
import { parseCF, simCF } from '../src/C6-Sim.js';

// WHY THIS TEST EXISTS. `simCF` throws on every failure it has except one: a construction file
// with no sequences at all used to RETURN the error as a string. Callers iterate the return
// value as a table of [name, sequence] pairs, and iterating a string yields its characters, so
// `bin/c6-sim` printed the message one letter per line, each labelled "9 bp" — the length of
// the word UNDEFINED, which is what `String(undefined)` gives for the second element that a
// one-character string does not have.
//
// Found 2026-12-16 running c6-sim over a student submission whose construction file named a
// plasmid no file in the project defined. The detection was right and only the reporting was
// broken, which is the worst shape for a diagnostic: it hid a real finding behind forty lines
// of noise.
describe('simCF with no sequences', () => {
  const cf = [
    'PCR\tfwd\trev\ttemplate\tproduct',
    'Transform\tproduct\tMach1\tAmp\t37\tstrain',
  ].join('\n');

  it('throws rather than returning the error as a string', () => {
    const parsed = parseCF(cf);
    parsed.sequences = {};
    expect(() => simCF(parsed)).toThrow(/sequence data is missing/i);
  });

  it('never returns a value that iterates as characters', () => {
    const parsed = parseCF(cf);
    parsed.sequences = {};
    let out;
    try { out = simCF(parsed); } catch { out = null; }
    expect(typeof out).not.toBe('string');
  });
});
