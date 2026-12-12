/**
 * Demo: the oligos for a standard assembly.
 *
 * One call per scheme, because the standard has already made the decisions. These are the same
 * functions `bin/c6-oligos` calls.
 */
import { bglbrick, biobrick, moclo, genejoin } from '../../../src/C6-Oligos.js';
import { cleanup } from '../../../src/C6-Seq.js';
import { $, el, badge, table, fail } from './_ui.js';

const SCHEMES = {
  bglbrick: {
    label: 'BglBrick',
    note: 'BglII in front; BamHI, a stop codon and XhoI behind. Joining a BamHI end to a BglII end '
      + 'leaves a six-base scar that codes Gly-Ser.',
    run: (seq) => ({ Forward: bglbrick(seq, 'F'), Reverse: bglbrick(seq, 'R') }),
  },
  biobrick: {
    label: 'BioBrick (RFC10)',
    note: 'EcoRI, NotI and XbaI in front; SpeI, NotI and PstI behind. An XbaI end joined to a SpeI '
      + 'end leaves a scar neither enzyme can cut again.',
    run: (seq) => ({ Forward: biobrick(seq, true, 'F'), Reverse: biobrick(seq, true, 'R') }),
  },
  moclo: {
    label: 'MoClo, as a promoter',
    note: 'BsaI sites cutting outward, leaving the four-base fusion sites a promoter part must carry.',
    run: (seq) => ({ Forward: moclo(seq, 'P', 'F'), Reverse: moclo(seq, 'P', 'R') }),
  },
  genejoin: {
    label: 'Join two sequences',
    note: 'An oligo that spans the junction, for joining the sequence below to the ORF beneath it.',
    run: (seq, second) => ({ Forward: genejoin(seq, second, 'F'), Reverse: genejoin(seq, second, 'R') }),
  },
};

const DEMO_PART = 'TCCCTATCAGTGATAGAGATTGACATCCCTATCAGTGATAGAGATACTGAGCAC';
const DEMO_ORF = 'ATGAGTAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTTTCTGTC';

export function init(root) {
  const sel = $('#oligo-scheme', root);
  const out = $('#oligo-out', root);
  // The menu is in `index.html` so it is not empty before this module loads; these are the same
  // labels, and a scheme the page offers that this file does not have says so rather than failing.
  for (const [key, s] of Object.entries(SCHEMES)) {
    const option = [...sel.options].find((o) => o.value === key);
    if (option) option.textContent = s.label;
    else sel.appendChild(el('option', { value: key }, s.label));
  }
  for (const o of sel.options) {
    if (!SCHEMES[o.value]) o.textContent = `${o.textContent} (no longer available)`;
  }
  $('#oligo-in', root).value = DEMO_PART;
  $('#oligo-second', root).value = DEMO_ORF;

  const showSecond = () => { $('#oligo-second-wrap', root).hidden = sel.value !== 'genejoin'; };
  sel.addEventListener('change', showSecond);
  showSecond();

  return async function run() {
    const scheme = SCHEMES[sel.value];
    $('#oligo-note', root).textContent = scheme.note;
    showSecond();
    let res;
    try {
      res = scheme.run(cleanup($('#oligo-in', root).value), cleanup($('#oligo-second', root).value));
    } catch (err) {
      fail(out, err.message);
      return;
    }
    out.innerHTML = '';
    badge(out, 'ok', 'designed', scheme.label);
    out.appendChild(table(['oligo', 'sequence', 'length'],
      Object.entries(res).map(([name, s]) => [name, { text: s, class: 'seq' }, `${s.length} nt`]),
      'steps three-col'));
  };
}
