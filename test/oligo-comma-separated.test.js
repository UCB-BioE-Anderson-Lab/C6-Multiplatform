import { describe, it, expect } from 'vitest';
import { readOligoLine, readOligoFile } from '../src/models/oligo.js';

// WHY. `isOligoFile` has always accepted `.csv`, and `readOligoLine` has always split on tab
// only, so a comma separated ordering sheet passed the name check and then parsed as zero
// oligos. The failure is silent: `projectSequences` reports no oligos, `simCF` says the
// sequence data is missing, and nothing says the file was read and not understood.
//
// Found 2026-12-16 on a 140L submission whose ordering sheet was exported from a spreadsheet as
// `Name, Sequence, Scale, Purification, Description`, which is the shape a person gets by
// saving the IDT sheet as CSV. The maps in the same folder resolved; only the oligos vanished.
describe('comma separated oligo rows', () => {
  it('reads a row written with commas and spaces', () => {
    const r = readOligoLine('GB5F, ccataGGTCTCaGCTTTGATCGATTCAACCTCTGATCA, 25nm, STD, Backbone Forward');
    expect(r).toBeTruthy();
    expect(r.name).toBe('GB5F');
    expect(r.sequence).toBe('ccataGGTCTCaGCTTTGATCGATTCAACCTCTGATCA');
    expect(r.scale).toBe('25nm');
    expect(r.purification).toBe('STD');
  });

  it('still prefers tabs when a line has them', () => {
    const r = readOligoLine('G00101\tgctcactcaaaggcggtaat\t25nm\tSTD\tSequencing, verification');
    expect(r.name).toBe('G00101');
    expect(r.sequence).toBe('gctcactcaaaggcggtaat');
    expect(r.description ?? '').not.toContain('verification, ');
  });

  it('does not turn prose or a construction file line into an oligo', () => {
    expect(readOligoLine('We designed primers, ordered them, and ran the PCR')).toBeNull();
    expect(readOligoLine('PCR, GB5F, GB5R, pLYC72, back72')).toBeNull();
  });

  it('reads a whole comma separated sheet, header and all', () => {
    const text = [
      'Name, Sequence, Scale, Purification, Description',
      'GB5F, ccataGGTCTCaGCTTTGATCGATTCAACCTCTGATCA, 25nm, STD, Backbone Forward (BsaI/GCTT)',
      'GB5R, cagttGGTCTCtAGTACCTCTAAACACAACGACAACAG, 25nm, STD, Backbone Reverse (BsaI/TACT)',
      'G00101, gctcactcaaaggcggtaat, 25nm, STD, Sequencing Primer',
    ].join('\n');
    const { records } = readOligoFile('lycopene34 - Oligos.txt', text);
    expect(records.map(r => r.name)).toEqual(['GB5F', 'GB5R', 'G00101']);
  });
});
