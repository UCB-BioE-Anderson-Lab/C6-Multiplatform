import { describe, it, expect } from 'vitest';
import { toGenbank } from 'src/models/genbank/write.js';
import { annotateCircular } from 'src/verbs/annotate.js';
import { parseGenbank } from 'src/models/genbank/read.js';

/**
 * A GenBank feature table is a COLUMN FORMAT, not a space-separated one: the key sits in columns
 * 6 to 20 and the location starts at column 22. The writer padded the key to 16 characters, which
 * leaves the separating space for every key of 15 characters or fewer, and `restriction_site` is
 * exactly 16. It was written as `restriction_site91..106`, with no space at all.
 *
 * That is not a cosmetic fault. The reader takes the rest of the line as the location, finds
 * nothing it can use, and the qualifiers that follow attach to whatever it read last: every label
 * after the first restriction site slides onto the wrong feature, and some features are lost. A
 * map drawn from that file names its parts wrongly and says nothing about it. The site's own hero
 * drew a plasmid through this round trip, which is how it was found.
 */
describe('the GenBank writer keeps the location in its own field', () => {
  const seq = 'ACGT'.repeat(40);

  it('leaves a space after a 16 character key', () => {
    const gb = toGenbank({
      name: 'test',
      sequence: seq,
      features: [{ type: 'restriction_site', label: 'BsmBI', start: 90, end: 105 }],
    });
    const line = gb.split('\n').find((l) => l.includes('restriction_site'));
    expect(line).toMatch(/^ {5}restriction_site \d+\.\.\d+$/);
  });

  it('still starts the location at column 22 for an ordinary key', () => {
    const gb = toGenbank({
      name: 'test',
      sequence: seq,
      features: [{ type: 'CDS', label: 'amilGFP', start: 0, end: 29 }],
    });
    const line = gb.split('\n').find((l) => l.includes('CDS'));
    expect(line.indexOf('1..29')).toBe(21);
  });

  it('reads every feature back, with each label on its own feature', () => {
    const features = [
      { type: 'restriction_site', label: 'BsmBI', start: 4, end: 19 },
      { type: 'CDS', label: 'amilGFP', start: 24, end: 59 },
      { type: 'terminator', label: 'T2', start: 64, end: 79 },
    ];
    const back = parseGenbank(toGenbank({ name: 'test', sequence: seq, features })).data.features;
    expect(back.map((f) => f.qualifiers.label)).toEqual(['BsmBI', 'amilGFP', 'T2']);
    expect(back.map((f) => f.qualifiers.location)).toEqual(['5..19', '25..59', '65..79']);
  });

  it('round trips a real annotation without losing a feature', () => {
    // amilGFP, two restriction sites and a promoter, each where the annotator put it.
    const db = [
      { Name: 'amilGFP', Sequence: 'ATGTCTTATTCAAAGCATGGCATCGTACAAGAAATG', Type: 'CDS', Color: '#ffef13' },
      { Name: 'BsmBI', Sequence: 'CGTCTC', Type: 'restriction_site', Color: '#9ac688' },
    ];
    const dna = `TTGACGGCTAGCTCAGTCCTAGGTACTGTGCTAGC${db[0].Sequence}GGGCCGTCTCAAAGGTTTACAGCTAGCTCAGTCC`;
    const hits = annotateCircular(dna, db, true);
    expect(hits.map((h) => h.label)).toContain('amilGFP');
    const back = parseGenbank(toGenbank({ name: 'test', sequence: dna, features: hits })).data.features;
    expect(back.length).toBe(hits.length);
    expect(back.map((f) => f.qualifiers.label)).toEqual(hits.map((h) => h.label));
    expect(back.every((f) => /^(complement\()?\d+\.\.\d+\)?$/.test(f.qualifiers.location))).toBe(true);
  });
});
