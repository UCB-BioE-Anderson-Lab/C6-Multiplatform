import { dsDNA, plasmid } from 'src/C6-Seq.js';
import { comparePolynucleotides } from 'src/C6-Seq.js';
import { describe, it, expect } from 'vitest';
import { goldengate } from 'src/C6-Sim.js';

// BseRI is GAGGAG(10/8): the TOP strand is cut 10 nt past the site and the BOTTOM strand 8 nt
// past it, so the overhang is the 2 bases at offsets 8..10 and it is a 3' extension. Every other
// Type IIS enzyme in the table cuts the other way round (cut5 < cut3, a 5' extension), and the
// digest used to assume that, taking the two overhang bases into the fragment body AND handing
// them back as the sticky end. They were then laid down twice per junction: +4 bp per junction,
// +8 bp on a two-piece circle, and a wrong sequence at every join.
//
// Each fragment below is built to a known geometry:
//   flank · GAGGAG · 8 nt spacer · 2 nt overhang · BODY · 2 nt overhang · 8 nt spacer · CTCCTC · flank
// so the circle the chemistry gives is exactly  ov · bodyA · ov · bodyB,  4 + 100 + 100 = 204 bp.

const BODY_A = 'ATGGGTAAACCGTTACGTGACTTCATCAAAGGTTCTCTGAACGACGAATTCCGTTAATAGCCTGACGTAACTGTCAGGCTTACGCAATGCCTAAGGTTCA';
const BODY_B = 'TTGACCAAATCCGGTCATTGCAAACGTTTGGCATCAGATCCTTAACGGTACCGAATTAGGCCATTACGTCAAAGGCTTTAACCGTTACAGGTCATAACCT';

const OV_A = 'AC';   // left end of A, right end of B
const OV_B = 'TG';   // right end of A, left end of B

const head = (ov) => 'ccaaa' + 'GAGGAG' + 'TTCAGTCA' + ov;
const tail = (ov) => ov + 'CATTGACT' + 'CTCCTC' + 'acgac';

describe('Golden Gate with a 3-prime cutter (BseRI)', () => {

  it('leaves each overhang once, not three times', () => {
    const fragA = dsDNA(head(OV_A) + BODY_A + tail(OV_B));
    const fragB = dsDNA(head(OV_B) + BODY_B + tail(OV_A));

    const result = goldengate([fragA, fragB], 'BseRI');
    const expected = plasmid(OV_A + BODY_A + OV_B + BODY_B);

    expect(result.sequence.length).toBe(204);
    expect(comparePolynucleotides(result, expected)).toBe(true);
  });

  it('still assembles a 5-prime cutter (BsaI) the way it always did', () => {
    const frag1 = dsDNA('ccaaaGGTCTCAGCTTTGATCGATTCAACCTACTTCCCCTTCATAATCGGTACTAGAGACCacgac');
    const frag2 = dsDNA('GGTCTCATACTCAAAATTTACTGACTGGACATGGTCACCACTTAAGTAAGCTTTGAGACC');
    const result = goldengate([frag1, frag2], 'BsaI');
    const expected = plasmid('GCTTTGATCGATTCAACCTACTTCCCCTTCATAATCGGTACTCAAAATTTACTGACTGGACATGGTCACCACTTAAGTAA');
    expect(comparePolynucleotides(result, expected)).toBe(true);
  });

});
