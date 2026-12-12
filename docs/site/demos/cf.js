/**
 * Demo: simulate a construction file.
 *
 * `parseCF` and `simCF` are the same functions `bin/c6-sim` calls. Nothing is precomputed and
 * nothing is cached: pressing Simulate runs the simulator on whatever is in the box, here, now.
 */
import { parseCF, simCF } from '../../../src/C6-Sim.js';
import { moleculeFromPolynucleotide } from '../../../src/views/dna-input.js';
import { $, el, badge, table, fail, fetchText } from './_ui.js';

const T = '\t';

// The first one is also what `index.html` has in its box before anything is pressed: a reader must
// be able to read the input and press Simulate without the text changing under them.
const EXAMPLES = {
  'golden-gate': {
    label: 'Golden Gate: two fragments into a plasmid',
    note: 'A made-up minimal one, small enough to edit and watch. Two pieces, each carrying BsaI '
      + 'sites that cut outside themselves. C6 cuts them, finds the overhangs that match, joins '
      + 'them, and closes the circle.',
    text: [
      ['GoldenGate', 'frag1', 'frag2', 'BsaI', 'assembly'],
      ['Transform', 'assembly', 'amp', '37', 'pDemo'],
      [],
      ['dsdna', 'frag1', 'ccaaaGGTCTCAGCTTTGATCGATTCAACCTACTTCCCCTTCATAATCGGTACTAGAGACCacgac'],
      ['dsdna', 'frag2', 'GGTCTCATACTCAAAATTTACTGACTGGACATGGTCACCACTTAAGTAAGCTTTGAGACC'],
    ],
  },
  pcsc3: {
    label: 'pCSC3 (real): a sucrose promoter driving amilGFP',
    note: 'An inverse-PCR Golden Gate, from the lab’s P_csc1 experiment. The primers carry '
      + 'BsmBI sites facing outward, so the whole plasmid is amplified, cut at both ends, and '
      + 'closed again on the new overhangs. The file records the PCR product as 2,952 bp, written '
      + 'down at the bench years before C6 existed; that is the number C6 gets.',
    file: 'docs/site/examples/pCSC3.cf',
  },
  'pcr-digest': {
    label: 'PCR, then cut the product',
    note: 'The primers carry restriction sites on their 5′ ends. C6 finds where each primer '
      + 'anneals, builds the product, then digests it and keeps the middle fragment.',
    text: [
      ['PCR', 'fwd', 'rev', 'template', 'amplicon'],
      ['Digest', 'amplicon', 'EcoRI,SpeI', '1', 'insert'],
      [],
      ['oligo', 'fwd', 'gacttGAATTCgcggccgctTCTAGAgTCCCTATCAGTGATAGAG'],
      ['oligo', 'rev', 'catcaACTAGTaGTGCTCAGTATCTCTATCAC'],
      ['dsdna', 'template', 'tccctatcagtgatagagattgacatccctatcagtgatagagatactgagcac'],
    ],
  },
  'it-fails': {
    label: 'A design that does not work',
    note: 'The forward primer was designed against a different template. C6 does not return an '
      + 'empty product or a guess: it says which primer failed to anneal, and to what.',
    text: [
      ['PCR', 'fwd', 'rev', 'template', 'amplicon'],
      [],
      ['oligo', 'fwd', 'gacttGAATTCgcggccgctTCTAGAgTCCCTATCAGTGATAGAG'],
      ['oligo', 'rev', 'catcaACTAGTaGTGCTCAGTATCTCTATCAC'],
      ['dsdna', 'template', 'TTGACAGCTAGCTCAGTCCTAGGTATAATGCTAGCTACTAGAGAAAGAGGAGAAATACTAG'],
    ],
  },
};

const asText = (rows) => rows.map((r) => r.join(T)).join('\n');

function describePoly(p) {
  if (!p || typeof p !== 'object') return String(p);
  const bits = [];
  if (p.sequence) bits.push(`${p.sequence.length} bp`);
  bits.push(p.isCircular ? 'circular' : 'linear');
  if (p.isDoubleStranded === false) bits.push('single-stranded');
  if (p.ext5) bits.push(`5′ overhang ${p.ext5}`);
  if (p.ext3) bits.push(`3′ overhang ${p.ext3}`);
  return bits.join(' · ');
}

export function init(root, ctx) {
  const sel = $('#cf-example', root);
  const input = $('#cf-in', root);
  const out = $('#cf-out', root);
  const draw = $('#cf-draw', root);
  let lastProduct = null;

  // THE MENU IS IN `index.html`, NOT BUILT HERE. This module is not loaded until somebody presses
  // Simulate, and a menu that is empty until then reads as a broken page. These labels are the
  // same ones, and a mismatch is a page that offers something this file cannot run, so it says so.
  for (const [key, ex] of Object.entries(EXAMPLES)) {
    const option = [...sel.options].find((o) => o.value === key);
    if (option) option.textContent = ex.label;
    else sel.appendChild(el('option', { value: key }, ex.label));
  }
  for (const o of sel.options) {
    if (!EXAMPLES[o.value]) o.textContent = `${o.textContent} (no longer available)`;
  }
  // What `index.html` has in its box: the FIRST example, whatever the menu is set to now. If the
  // reader changed the menu before pressing anything, run() fetches that example first.
  let loadedKey = Object.keys(EXAMPLES)[0];

  async function load() {
    const ex = EXAMPLES[sel.value];
    $('#cf-note', root).textContent = ex.note;
    if (ex.file && ex.text === undefined) {
      input.value = 'Loading…';
      ex.text = await fetchText(ex.file);   // the lab's own file, not a copy of it that can rot
    }
    input.value = ex.file ? ex.text : asText(ex.text);
    loadedKey = sel.value;
  }

  sel.addEventListener('change', () => {
    load().then(() => { out.innerHTML = ''; out.appendChild(el('p', { class: 'out out-pending' },
      'Press Simulate.')); draw.disabled = true; })
      .catch((err) => fail(out, err.message));
  });

  draw.addEventListener('click', () => {
    if (!lastProduct) return;
    ctx.showDna({ mol: moleculeFromPolynucleotide(lastProduct.poly), name: lastProduct.name });
  });

  return async function run() {
    if (loadedKey !== sel.value) await load();
    const text = input.value;
    let results;
    try {
      results = simCF(parseCF(text));
    } catch (err) {
      fail(out, err.message);
      lastProduct = null;
      draw.disabled = true;
      return;
    }

    out.innerHTML = '';
    badge(out, 'ok', 'simulated',
      `${results.length} product${results.length === 1 ? '' : 's'}`);
    out.appendChild(table(['product', 'what it is'], results.map(([name, poly]) => [
      name,
      { html: `<div>${describePoly(poly)}</div><div class="seq"></div>`, class: '' },
    ])));
    // The sequence goes in as text, never as HTML.
    [...out.querySelectorAll('tbody tr')].forEach((tr, i) => {
      const seq = tr.querySelector('.seq');
      if (seq) seq.textContent = results[i][1]?.sequence || '';
    });

    const last = results[results.length - 1];
    lastProduct = last && last[1] && last[1].sequence ? { name: last[0], poly: last[1] } : null;
    draw.disabled = !lastProduct;
  };
}
