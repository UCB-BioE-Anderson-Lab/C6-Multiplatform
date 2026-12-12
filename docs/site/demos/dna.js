/**
 * Demo: draw a molecule, at the level of detail asked for.
 *
 * `layout()` decides every coordinate and `renderDna` turns those coordinates into SVG, exactly as
 * the command line and the Python view do. Each control hands back a complete argument set: a new
 * request, not a transform of the drawing already on screen.
 */
import { dsDNA } from '../../../src/C6-Seq.js';
import { layout } from '../../../src/views/dna/layout.js';
import { moleculeFrom, moleculeFromPolynucleotide, sequenceProblem } from '../../../src/views/dna/input.js';
import { parseGenbank, looksLikeGenbank } from '../../../src/models/genbank/read.js';
import { parseSequence } from '../../../src/models/sequence.js';
import { renderDna } from '../../../src/views/dna/render.js';
import { $, el, fetchText } from './_ui.js';

// A real annotated plasmid out of the lab's records: KnockOne, pT33Pcon. 3,910 bp, 33 features.
const PLASMID = 'docs/site/examples/pT33Pcon.gb';
const PUC19 = 'test/fixtures/dna/pUC19.annotated.gb';

export function init(root, ctx) {
  const host = $('#dna-host', root);
  let mol = null;

  function show(req = {}) {
    if (req.mol) mol = { ...req.mol, name: req.name || req.mol.name || 'DNA' };
    if (!mol) { host.innerHTML = ''; host.appendChild(el('p', { class: 'loading-note' }, 'Nothing loaded yet.')); return; }
    renderDna(layout(mol, { region: req.region, level: req.level, mark: req.mark }), host,
      (next) => show(next));
  }

  /** Text -> a molecule, by the same route `bin/c6-dna` takes. A problem comes back as words. */
  function read(text, name, origin) {
    const genbank = looksLikeGenbank(text);
    let parsed;
    try {
      parsed = genbank ? parseGenbank(text) : parseSequence(text, name);
    } catch (err) {
      return { problem: `it did not parse: ${err.message}` };
    }
    const m = moleculeFrom(parsed, { genbank, origin });
    return m ? { mol: m } : { problem: sequenceProblem(text, { genbank }) };
  }

  function drawOrSay(result, name) {
    if (result.problem) {
      host.innerHTML = '';
      host.appendChild(el('p', { class: 'fail-note' }, `Could not read ${name}: ${result.problem}`));
      return;
    }
    show({ mol: result.mol, name });
  }

  async function loadFile(path, name) {
    host.innerHTML = '';
    host.appendChild(el('p', { class: 'loading-note' }, 'Reading the file…'));
    let text;
    try {
      text = await fetchText(path);
    } catch (err) {
      host.innerHTML = '';
      host.appendChild(el('p', { class: 'fail-note' }, err.message));
      return;
    }
    drawOrSay(read(text, path, 'this file'), name);
  }

  $('#dna-load-puc19', root).addEventListener('click', () => loadFile(PUC19, 'pUC19'));
  $('#dna-load-sticky', root).addEventListener('click', () => {
    // What a Golden Gate cut leaves behind: a 4-base 5' overhang carrying a phosphate. At this
    // length the layout draws the molecule itself: sugars, phosphates, base pairs and the ends.
    const cut = { ...dsDNA('ATGCAAAGGTACGTTTGATC'), ext5: 'AATT', mod_ext5: 'phos5' };
    show({ mol: moleculeFromPolynucleotide(cut), name: 'a cut end' });
  });
  $('#dna-paste', root).addEventListener('click', () => {
    const text = $('#dna-in', root).value.trim();
    if (!text) return;
    drawOrSay(read(text, 'pasted text', 'pasted text'), 'pasted sequence');
  });

  // Another demo asking for a molecule to be drawn comes in here.
  ctx.register('dna', { show });

  return async function run() {
    await loadFile(PLASMID, 'pT33Pcon');
  };
}
