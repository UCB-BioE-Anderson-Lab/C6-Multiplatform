/**
 * The annealing index convention, from CFS's ExtensionSimulator.
 *
 * NOTE ON THE SOURCE. The plan said to port "ExtensionSimulatorTest's two
 * index-convention cases". In ConstructionFileSimulator at commit 0e5cbb5 all
 * THREE @Test methods in ExtensionSimulatorTest.java (testPositiveAnneals,
 * testNegativeAnneals, testExceptionCases) are EMPTY STUBS: there is nothing
 * there to port. The convention they were meant to pin down survives only as
 * the javadoc on ExtensionSimulator.run(oligo, template):
 *
 *   - returns the index on the template of the optimal 3'-end position
 *   - returns -1 if no annealing site has Tm > 40 C
 *   - returns -2 if more than one annealing site has Tm > 55 C
 *   - throws on error
 *   - the seed is an exact match of the LAST 6 bp of the oligo, and the first
 *     site it will consider starts at index 11 (so index + 6 = 17)
 *
 * So the cases below are written from that documented contract, not copied from
 * a Java test. They are the acceptance spec for stage 3's src/C6-Anneal.js,
 * whose findAnnealSite(oligo, template, opts) returns {index, tm, tail, anneal}
 * or null. Every case is expected-fail for one reason: that module does not
 * exist yet. The import is lazy so each case fails on its own rather than the
 * file failing to load.
 */
import { describe, it, expect } from 'vitest';

/** Lazy so a missing module fails each case, not the file's collection. */
async function findAnnealSite(oligoSeq, templateSeq, opts) {
  let mod;
  try {
    mod = await import('src/C6-Anneal.js');
  } catch (e) {
    throw new Error(
      'src/C6-Anneal.js not implemented yet (stage 3 of the PCR port): ' + e.message
    );
  }
  return mod.findAnnealSite(oligoSeq, templateSeq, opts);
}

// Stage 3 added src/C6-Anneal.js; all five now pass against it. The Tm floor is
// 45 C, not CFS's 40 C, re-derived against the nearest-neighbour model (see
// docs/PCR-ANNEAL-SPEC.md), and the ambiguity threshold is the floor.
describe('ExtensionSimulator index convention (stage 3 spec)', () => {
  // A clean single site: the oligo's 3' end sits at the end of its match.
  it('testPositiveAnneals: one good site returns its 3-prime index', async () => {
    const template = 'TTTTTTTTTTTTTCCCTATCAGTGATAGAGATTGACATCCCTATCAGTGATAGAGATACTGAGCAC';
    const oligo = 'GACTTGAATTCGCGGCCGCTTCTAGAGTCCCTATCAGTGATAGAG';
    const site = await findAnnealSite(oligo, template, {});
    expect(site).not.toBeNull();
    // The 3' end of the oligo lands on the last base of its match in template.
    expect(site.index).toBe(template.indexOf('TCCCTATCAGTGATAGAG') + 18 - 1);
    expect(site.tm).toBeGreaterThan(40);
    // The 5' tail is the part of the oligo that does not anneal.
    expect(site.anneal + site.tail.length).toBeTruthy();
    expect(oligo.endsWith(site.anneal)).toBe(true);
    expect(site.tail + site.anneal).toBe(oligo);
  });

  // No site above the 40 C floor: CFS returns -1, C6 returns null.
  it('testNegativeAnneals: no site above the Tm floor returns null', async () => {
    const template = 'ACACACACACACACACACACACACACACACACACACACACACACACACACACACACACACACAC';
    const oligo = 'GGGGTTTTGGGGTTTTGGGGTTTTGGGG';
    const site = await findAnnealSite(oligo, template, {});
    expect(site).toBeNull();
  });

  // The 6 bp seed must be exact; a mismatch in the last 6 bp means no site.
  it('testNegativeAnneals: a mismatch inside the 6 bp 3-prime seed kills the site', async () => {
    const template = 'TTTTTTTTTTTTTCCCTATCAGTGATAGAGATTGACATCCCTATCAGTGATAGAGATACTGAGCAC';
    const oligo = 'GACTTGAATTCGCGGCCGCTTCTAGAGTCCCTATCAGTGATAGTG'; // last 6 bp mutated
    const site = await findAnnealSite(oligo, template, {});
    expect(site).toBeNull();
  });

  // Two sites above the 55 C ambiguity threshold: CFS returns -2, C6 throws.
  it('testExceptionCases: more than one site above the ambiguity threshold throws', async () => {
    const unit = 'TCCCTATCAGTGATAGAGATTGACAT';
    const template = unit + 'GGGGGGGGGGGGGGGGGGGGGGGGGGGGGG' + unit;
    const oligo = 'GACTTGAATTCGCGGCCGCT' + unit;
    await expect(findAnnealSite(oligo, template, {})).rejects.toThrow(
      /more than one|ambiguous|multiple/i
    );
  });

  // The first site considered has its seed at MIN_SEED_START, so the 3' end
  // sits at index 17. CORRECTED AT STAGE 3: this case was written at stage 1
  // from ExtensionSimulator's javadoc ("the first site it will consider starts
  // at index 11") and asserted index > 17, i.e. that a 3' end at 17 is too
  // early. The Java CODE says otherwise - its scan starts at 11 and searches
  // from index + 1, so a seed at 12 is admitted - and so does C6's own
  // long-standing PCR case in test/C6-Sim.test.js, whose intended site is
  // exactly this one. A seed EARLIER than 12 is what is not reported.
  it('testExceptionCases: the earliest site is a seed at MIN_SEED_START', async () => {
    const match = 'TCCCTATCAGTGATAGAG';
    const template = match + 'TTGACATCCCTATCAGTGATAGAGATACTGAGCAC';
    const oligo = 'GACTTGAATTCGCGGCCGCT' + match;
    const site = await findAnnealSite(oligo, template, {});
    expect(site).not.toBeNull();
    expect(site.index).toBe(17);   // seed at 12, 3' end at 12 + 6 - 1
  });

  // A site whose seed falls before MIN_SEED_START is not reported at all.
  it('testExceptionCases: a seed before the minimum start index is not reported', async () => {
    const seedOnly = 'GAGCAC';
    const template = 'TT' + seedOnly + 'TTTTTTTTTTTTTTTTTTTT';  // seed at index 2
    const oligo = 'GACTTGAATTCGCGGCCGCTTCTAGAGT' + seedOnly;
    expect(await findAnnealSite(oligo, template, {})).toBeNull();
  });

  // docs/PCR-ANNEAL-SPEC.md step 4: the scored duplex is the hottest 3'-anchored stretch.
  // The tail TCTC shares alternate bases with the template's TATT, so Smith-Waterman pulls it
  // into the alignment, and scoring the whole alignment put this exact 18-mer (44.7 C) at
  // 36.4 C, under the floor. The historic case it reproduces is pLys20#1.
  it('a tail the alignment pulls in does not cool an exact 3-prime duplex', async () => {
    const match = 'TCCCTATCAGTGATAGAG';
    const template = 'GGGGGGGGGGGGGGGG' + 'AAAAATAGTATT' + match + 'ACTGAGCAC';
    const oligo = 'CCCCCAGCTCTC' + match;
    const site = await findAnnealSite(oligo, template, {});
    expect(site).not.toBeNull();
    expect(site.tm).toBeGreaterThanOrEqual(44.7);
    expect(oligo.endsWith(site.anneal)).toBe(true);
    expect(site.anneal.length).toBeGreaterThanOrEqual(match.length);
    expect(site.tail + site.anneal).toBe(oligo);
  });
});
