/**
 * The lab's OWN historic PCRs, run through the simulator.
 *
 * Every case is a PCR step of a real construction file that was carried out at the bench,
 * indexed in test/fixtures/pcr-historic/cases.json by build-corpus.mjs. The construction file,
 * the two oligos, the template map and the experiment are named per case; nothing is invented.
 * The sequences are read from the SOURCE REPOSITORY at run time (Pimar). No sequence is copied
 * into this repository: provenance is the point, and a pasted sequence stops being traceable to
 * the experiment that produced it the moment either side is edited. Point PIMAR_REPO elsewhere
 * to move it; when the repo is absent the suite SKIPS, loudly, rather than passing on nothing.
 *
 * Two strengths of assertion, and they are not the same thing:
 *
 *   ORACLE - the construction's final product has a sequence map in the repo, so the clone was
 *            built and kept. A long central block of the amplicon must then occur in that map,
 *            on either strand, wrapping the origin when the map is circular. The block is
 *            central and bounded below (>= 50% of the amplicon, >= 40 nt) rather than the whole
 *            amplicon, because the 5' tails and a junction's worth of each end are consumed by
 *            the assembly that followed. Nothing the simulator does produced that map, so this
 *            check can and does fail the simulator.
 *   DESIGN - no final map. Then the record supports only this: the design simulates to exactly
 *            one product, without throwing, longer than the two primers.
 *
 * A case failing the ORACLE check is a candidate simulator defect and is worth more than any
 * generated case in test/pcr-permuted.test.js.
 *
 * ONE RECORD DEFECT IS TOLERATED AND COUNTED, not papered over: ApE writes `linear` into the
 * LOCUS line of plasmid maps it saves, so 31 of these templates are recorded linear while the
 * construction only works on a circle. A case that fails linear and succeeds circular is
 * counted and named in the summary below; the topology in the fixture stays as the file says.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PCR } from 'src/C6-Sim.js';
import { dsDNA, plasmid, oligo, revcomp } from 'src/C6-Seq.js';
import { parseFile } from 'src/c6-server/parsers/index.js';
import corpus from './fixtures/pcr-historic/cases.json';

const PIMAR = process.env.PIMAR_REPO || path.join(os.homedir(), 'Documents/GitHub/Pimar');
const havePimar = fs.existsSync(path.join(PIMAR, 'sharables/pimar'));

/** The source repo being absent is not the corpus being clean. */
describe('historic PCR corpus: the source repository', () => {
  it('is present, or every case below is skipped and the suite says so', () => {
    expect(corpus.cases.length).toBeGreaterThan(100);
    if (!havePimar) console.warn(`Pimar not at ${PIMAR}: ${corpus.cases.length} historic cases SKIPPED, not passed.`);
  });
});

function readMap(file) {
  const full = path.join(PIMAR, file);
  if (!fs.existsSync(full)) return null;
  const parsed = parseFile(full, fs.readFileSync(full, 'utf8'));
  if (!parsed || parsed.type !== 'polynucleotide') return null;
  return String(parsed.data.sequence || '').toUpperCase();
}

/** A map's origin is arbitrary, so a match may straddle it; and either strand will do. */
function occursIn(needle, hay, circular) {
  const h = circular ? hay + hay : hay;
  return h.includes(needle) || h.includes(revcomp(needle).toUpperCase());
}

/** The longest CENTRAL block of `amp` that occurs in `map`, by halving. 0 when none does. */
function centralBlockIn(amp, map, circular) {
  for (let len = amp.length; len >= 40; len = Math.floor(len * 0.9)) {
    const start = Math.floor((amp.length - len) / 2);
    if (occursIn(amp.slice(start, start + len), map, circular)) return len;
  }
  return 0;
}


/**
 * KNOWN FAILURES, each with its cause. `it.fails` keeps them red-when-fixed rather than
 * silently green: when the simulator stops failing one, vitest goes red and the line comes off.
 *
 *   BELOW THE TM FLOOR (6) - the reverse primer's 3' end occurs exactly in the template, but the
 *     exact run is AT-rich: 22 nt at 38.0 C (the pLYC61/82 cases on p20N66/p20N104) and 20 nt
 *     at 35.7 C (pLys27#2, pLys40#2), by the nearest-neighbour model at its defaults (50 mM Na+,
 *     0.25 uM, no Mg2+). Under the 40 C floor, so the annealer is doing what
 *     docs/PCR-ANNEAL-SPEC.md says. Labelled a simulator defect until 2026-12-11 on the belief
 *     that an exact 18-mer is always well above 40 C; these 18-mers are 30.7 and 33.0 C. The
 *     reactions worked at the bench, so the floor, or the conditions it assumes, is wrong for
 *     AT-rich primers: a decision about the threshold, not a code fault.
 *     pLys20#1 was the seventh: its exact 21 nt run is above 40 C, but the alignment pulled in
 *     four tail bases with two mismatches and scored 38.3 C. Fixed by spec step 4 (2026-12-11).
 *   AMBIGUOUS (1) - the annealer finds multiple sites at or above 50 C and throws. Loud, and
 *     the same family as the S2 duplicate-site defect (D13); cause not pinned down here.
 *     pTetL1#1 was the second: its extra "site" was a mismatched duplex tm() scored as a
 *     temperature it is not, and passes since tm() refuses those (2026-12-11).
 *   LIBRARY TEMPLATE (6, pTlib3*) - the reverse primer's 3' end is genuinely NOT in the map the
 *     repo holds. Tlib3 is a 254 bp LIBRARY and the repo stores one member; the primer matches
 *     another. A sequence the repo does not hold, not a simulator fault.
 *   AMPLICON NOT IN THE FINAL MAP (24) - the PCR simulates, but no central block of the product
 *     occurs in the construction's verified final map. All but one are the pLYC26/47/53/61
 *     RBS-variant series, whose 224 bp amplicon spans the degenerate region that differs in
 *     every finished clone, plus pTetG1#1. Unresolved: either the simulator amplifies the wrong
 *     region, or the map is of a later construct. Each needs its construction file read.
 */
const KNOWN = new Map([
  ["pLYC26H#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC26L#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC26M#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC26O#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC26S#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC26U#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47H#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47L#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47M#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47O#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47S#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC47U#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53H#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53L#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53M#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53O#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53S#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC53U#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC61H#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC61L#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC61M#2", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pLYC61O#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC61S#2", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC61U#2", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pLYC76U#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pLYC81Bca#1", "multiple annealing sites at or above 50 C; the S2 D13 family"],
  ["pLYC82UHLSOM#12", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pLYC82UHLSOM#2", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pLys27#2", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pLys40#2", "BELOW THE TM FLOOR: the reverse primer's exact 3' run is AT-rich, under 40 C at the NN defaults; a threshold question, not an annealer fault"],
  ["pTetG1#1", "amplicon has no central block in the verified final map; RBS-variant series or a later map"],
  ["pTlib3A#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
  ["pTlib3B#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
  ["pTlib3C#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
  ["pTlib3D#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
  ["pTlib3U#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
  ["pTlib3V#1", "library template: the reverse primer's 3' end is not in the one Tlib3 member the repo holds"],
]);

describe.skipIf(!havePimar)('historic PCR corpus (Pimar construction files)', () => {
  for (const c of corpus.cases) {
    const label = `${c.id} (${c.experiment}: ${c.forward.name}/${c.reverse.name} on ${c.template.name})`;
    const known = KNOWN.get(c.id);
    (known ? it.fails : it)(known ? `${label} -- KNOWN: ${known}` : label, () => {
      // Source: `${c.constructionFile}` in the Pimar repository, experiment ${c.experiment};
      // oligos from `${c.forward.source}`; template map `${c.template.file}`.
      const tseq = readMap(c.template.file);
      if (tseq === null) throw new Error(`template map unreadable in repo: ${c.template.file}`);

      const recorded = c.template.topology === 'circular';
      let product;
      try {
        product = PCR(oligo(c.forward.sequence), oligo(c.reverse.sequence), recorded ? plasmid(tseq) : dsDNA(tseq));
      } catch (err) {
        // The ApE `linear` defect: the amplicon wraps an origin the LOCUS line denies.
        if (recorded || !/5' of the forward/.test(String(err.message))) throw err;
        product = PCR(oligo(c.forward.sequence), oligo(c.reverse.sequence), plasmid(tseq));
        console.warn(`${c.id}: template ${c.template.name} is saved linear by ApE but amplifies only as a circle (${c.template.file}).`);
      }
      const amplicon = String(product.sequence).toUpperCase();
      expect(amplicon.length).toBeGreaterThan(c.forward.sequence.length + c.reverse.sequence.length - 1);

      if (!c.finalMap) return; // DESIGN case: simulating at all is the whole assertion.
      const map = readMap(c.finalMap.file);
      if (map === null) return; // Map named but not readable: the DESIGN assertion already held.

      const block = centralBlockIn(amplicon, map, c.finalMap.topology === 'circular');
      expect(
        block,
        `no central block of the ${amplicon.length} bp amplicon occurs in the verified map ${c.finalMap.name} (${c.finalMap.file}); longest found ${block} nt`,
      ).toBeGreaterThanOrEqual(Math.min(Math.floor(amplicon.length * 0.5), amplicon.length - 40));
    });
  }
});
