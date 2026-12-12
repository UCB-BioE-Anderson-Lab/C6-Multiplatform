/**
 * Annotate a plasmid against a feature library. A VERB: it reads a sequence and a library and
 * returns hits, and it knows nothing about any file format.
 *
 * It lived in the GenBank writer until the folders were sorted out, which put an algorithm inside
 * a serialiser and made `src/plasmids/` a folder of one file. The writer calls it, `rebuild` calls
 * it, and so does anything that wants a map's features without wanting a map.
 */
import { annotateSequence } from '../C6-Annotator.js';
import { annotateTolerant } from '../features/tolerant.js';

/**
 * Annotate a sequence against a feature library, including across the origin.
 *
 * `annotateSequence` scans a linear string, so on a circular plasmid it cannot see a feature that
 * runs off the end and continues at base 1 — the same blind spot that cost six of Cheese's
 * features when `sliceLocation` refused those locations. Here the sequence is extended by the
 * longest feature before scanning, and hits that begin beyond the real end are dropped as
 * duplicates of themselves.
 */
//
// TOLERANT BY DEFAULT (2026-10-29). A part carrying one substitution used to vanish from a
// rebuilt map; with `annotateTolerant` it is kept, marked `match: 'variant'` with its
// differences. `{ tolerant: false }` restores exact-only matching.
export function annotateCircular(sequence, featureDb, isCircular = true, { tolerant = true } = {}) {
  const seq = String(sequence).toUpperCase();
  const longest = featureDb.reduce((n, f) => Math.max(n, (f.Sequence || '').length), 0);
  const scan = isCircular && longest > 1 ? seq + seq.slice(0, Math.min(longest - 1, seq.length)) : seq;
  // COORDINATES COME BACK MIRRORED FOR THE REVERSE STRAND, and taking them at face value puts
  // every complement feature at the wrong place. `annotateSequence` scans `revcomp(sequence)` for
  // strand -1 and reports `start`/`end` as offsets into THAT string, so they must be reflected:
  // forward_start = len - reverse_end, forward_end = len - reverse_start.
  //
  // Nothing caught this until the cleaner was run over its own output and the feature set grew
  // from 105 to 242 with 54 conflicts — same name, same length, different sequence, which is what
  // a mirrored span looks like when you mine it back. A rebuild that is never re-mined cannot
  // tell you that its coordinates are wrong.
  const raw = tolerant ? annotateTolerant(scan, featureDb).features : annotateSequence(scan, featureDb);
  const hits = raw.map(h => h.strand === -1
      ? { ...h, start: scan.length - h.end, end: scan.length - h.start }
      : h)
    .filter(h => h.start < seq.length)
    .sort((a, b) => a.start - b.start);
  const seen = new Set();
  const out = [];
  for (const h of hits) {
    const key = `${h.start}:${h.end}:${h.strand}:${h.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
  }
  return out;
}
