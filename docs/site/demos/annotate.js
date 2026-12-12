/**
 * Demo: annotate a bare sequence, then read the central dogma off it.
 *
 * The input is a real plasmid with its annotations thrown away: only the bases. `annotateSequence`
 * finds the features again by matching a library of known parts, `inferTranscriptionalUnits` works
 * out what each promoter transcribes, and the last two steps say which proteins that implies and
 * which coding sequences are sitting in the construct doing nothing.
 *
 * THE FEATURE LIBRARY IS FETCHED, and it is the only thing on this page that is. It is the same
 * file `src/C6-Annotator.js` loads by default, from the public cloning-tutorials repository: a
 * list of known parts. Nothing of the reader's goes out with the request.
 */
import { annotateSequence, inferTranscriptionalUnits, inferExpressedProteins, findNonExpressedCDS }
  from '../../../src/C6-Annotator.js';
import { parseGenbank } from '../../../src/c6-server/parsers/genbank.js';
import { $, el, badge, table, fail, fetchText } from './_ui.js';

const PLASMID = 'docs/site/examples/pT33Pcon.gb';
const FEATURES = 'https://raw.githubusercontent.com/UCB-BioE-Anderson-Lab/cloning-tutorials/main/sequences/Default_Features.txt';

let db = null;

async function featureDb() {
  if (db) return db;
  const text = await fetchText(FEATURES);
  db = text.split('\n').filter((l) => l.trim()).map((line) => {
    const [Name, Sequence, Type, Color] = line.split('\t');
    return { Name, Sequence, Type, Color };
  });
  return db;
}

export function init(root) {
  const out = $('#ann-out', root);
  const input = $('#ann-in', root);
  let loaded = false;

  async function loadPlasmid() {
    if (loaded) return;
    const gb = await fetchText(PLASMID);
    // Only the bases: the point is that nothing in the GenBank annotation is used.
    input.value = parseGenbank(gb).data.sequence;
    loaded = true;
  }

  return async function run() {
    out.innerHTML = '';
    out.appendChild(el('p', { class: 'out out-pending' }, 'Reading the sequence and the feature library…'));
    try {
      await loadPlasmid();
      const seq = input.value;
      const features = annotateSequence(seq, await featureDb());
      const tus = inferTranscriptionalUnits(features);
      const proteins = inferExpressedProteins(tus);
      const silent = findNonExpressedCDS(features, proteins);

      out.innerHTML = '';
      badge(out, 'ok', 'annotated',
        `${features.length} feature${features.length === 1 ? '' : 's'} in ${seq.length} bp of bare sequence`);
      out.appendChild(table(['found', 'where'], features.slice(0, 40).map((f) => [
        `${f.label}`,
        `${f.type || 'feature'} · ${f.start + 1}..${f.end} · ${f.strand === -1 ? 'reverse' : 'forward'}`,
      ])));
      if (features.length > 40) {
        out.appendChild(el('p', { class: 'small muted', style: 'padding:0.6rem 0.9rem;margin:0' },
          `and ${features.length - 40} more`));
      }

      out.appendChild(el('p', { class: 'demo-sub' }, 'What that means it does'));
      const rows = [];
      tus.forEach((tu, i) => rows.push([
        `transcript ${i + 1}`,
        `${tu.promoter ? tu.promoter.label : 'promoter'} → ${
          (tu.features || []).map((f) => f.label).join(', ') || 'nothing annotated'}${
          tu.terminator ? ` → ${tu.terminator.label}` : ''}`,
      ]));
      for (const p of proteins) rows.push(['expressed protein', `${p.label} (from transcript ${p.tuIndex})`]);
      for (const s of silent) rows.push(['present but not expressed', s.label]);
      if (!rows.length) rows.push(['nothing inferred', 'no promoter and coding sequence pair was found']);
      out.appendChild(table(null, rows));
    } catch (err) {
      fail(out, err.message);
    }
  };
}
