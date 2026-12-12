/**
 * Demo: the low tools, on whatever you type.
 *
 * Each row is one exported function. Once this demo has been run, it recomputes on every
 * keystroke, which is what makes the point that nothing here is a service call.
 */
import { revcomp, gccontent, basebalance, maxrepeat, isPalindromic, translate, cleanup } from '../../../src/C6-Seq.js';
import { $, el, badge, table, fail } from './_ui.js';

const ROWS = [
  ['reverse complement', (s) => revcomp(s)],
  ['GC content', (s) => `${(gccontent(s) * 100).toFixed(1)}%`],
  ['base balance', (s) => `${basebalance(s).toFixed(3)} (1.000 is all four bases equally)`],
  ['longest repeat', (s) => String(maxrepeat(s))],
  ['palindromic?', (s) => (isPalindromic(s) ? 'yes' : 'no')],
  ['translation', (s) => translate(s)],
];

export function init(root) {
  const input = $('#bench-in', root);
  const out = $('#bench-out', root);
  let live = false;

  function compute() {
    let seq;
    try {
      seq = cleanup(input.value);
    } catch (err) {
      fail(out, err.message);
      return;
    }
    out.innerHTML = '';
    badge(out, 'ok', 'live', 'recomputed on every keystroke');
    out.appendChild(table(null, ROWS.map(([name, fn]) => {
      try { return [name, { text: String(fn(seq)), class: 'seq' }]; }
      catch (err) { return [name, { text: err.message, class: 'seq result-bad' }]; }
    })));
  }

  return async function run() {
    if (!live) { input.addEventListener('input', compute); live = true; }
    compute();
  };
}
