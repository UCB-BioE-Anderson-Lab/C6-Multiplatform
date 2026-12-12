/**
 * Demo: the freezer, drawn as the boxes it physically is, and then asked two questions.
 *
 * The grid is a VIEW, not the truth, and the same rule `bin/c6-box` and `bin/c6-boxview` are built
 * on holds here: a tube whose well is blank is in the box with its position untracked, and it gets
 * a line of its own rather than an invented cell.
 *
 * Everything below `parse` is C6's own inventory code: `choosePCRInputs` ranks the tubes a reaction
 * could use and says why it picked one, and `issue` chooses a free well for every tube an
 * experiment will produce and holds it, so two people planning the same afternoon do not meet at
 * the freezer door with the same well in mind.
 */
import { parse, ensureInventory } from '../../../src/models/inventory/io.js';
import { holds, wellNameIn } from '../../../src/models/inventory/inventory.js';
import { choosePCRInputs } from '../../../src/models/inventory/query.js';
import { issue } from '../../../src/labplanner/planning/issue.js';
import { $, el, badge, table, fail, fetchText } from './_ui.js';

const INVENTORY = 'test/fixtures/tlib3/inventory.txt';

export function init(root) {
  const grid = $('#freezer-grid', root);
  const out = $('#freezer-out', root);
  let inv = null;
  let marked = new Map();        // location key -> why it is lit up

  async function load() {
    if (inv) return inv;
    inv = ensureInventory(parse(await fetchText(INVENTORY)));
    return inv;
  }

  /** Draw every box. Lit cells carry `marked`'s reason as their tooltip. */
  function draw() {
    grid.innerHTML = '';
    const loose = [];
    for (const [name, box] of Object.entries(inv.boxes)) {
      const wrap = el('div', { class: 'box' });
      wrap.appendChild(el('div', { class: 'box-name' }, `${name} · ${box.rows}×${box.cols}`));
      const g = el('div', { class: 'box-grid', style: `grid-template-columns: repeat(${box.cols}, 1fr)` });
      for (let r = 0; r < box.rows; r++) {
        for (let c = 0; c < box.cols; c++) {
          const key = `${name}:${r}:${c}`;
          const sample = inv.samples[key];
          const held = (inv.holds || {})[key];
          const why = marked.get(key);
          const cell = el('div', {
            class: `well${sample ? ' is-full' : ''}${held ? ' is-held' : ''}${why ? ' is-lit' : ''}`,
            title: [wellNameIn(box, r, c), sample ? sample.construct : held ? `held for ${held.why}` : 'empty',
              sample?.concentration, why].filter(Boolean).join(' · '),
          }, sample ? sample.construct.slice(0, 6) : '');
          g.appendChild(cell);
        }
      }
      wrap.appendChild(g);
      grid.appendChild(wrap);
    }
    for (const s of Object.values(inv.samples)) {
      if (s.location && (s.location.row === undefined || s.location.row === null)) loose.push(s.construct);
    }
    if (loose.length) {
      grid.appendChild(el('p', { class: 'small muted' },
        `In a box with no well recorded: ${loose.join(', ')}. A grid cannot say that, so they are not drawn in one.`));
    }
  }

  // Which tubes the backbone PCR of the Tlib3 construction file needs.
  $('#freezer-pcr', root).addEventListener('click', async () => {
    try {
      await load();
      const chosen = choosePCRInputs(inv, { forwardName: 'pTP2_F', reverseName: 'pTP2_R', templateName: 'pTP2' });
      marked = new Map();
      const rows = [];
      for (const [role, pick] of [['forward oligo', chosen.forward], ['reverse oligo', chosen.reverse], ['template', chosen.template]]) {
        const best = pick.best;
        if (!best) { rows.push([role, { text: 'nothing in this freezer qualifies', class: 'result-bad' }]); continue; }
        const loc = best.sample ? best.sample.location : best.location;
        const key = `${loc.boxname}:${loc.row}:${loc.col}`;
        marked.set(key, role);
        const box = inv.boxes[loc.boxname];
        const tube = best.sample || best;
        rows.push([role, `${tube.construct} · ${loc.boxname} ${wellNameIn(box, loc.row, loc.col)}`
          + `${tube.concentration ? ` · ${tube.concentration}` : ''}`
          + `${best.reason ? ` · ${best.reason}` : ''}`
          + `${pick.ranked && pick.ranked.length > 1 ? ` · ranked first of ${pick.ranked.length}` : ''}`]);
      }
      for (const p of chosen.problems || []) rows.push(['problem', { text: p, class: 'result-bad' }]);
      draw();
      out.innerHTML = '';
      badge(out, chosen.problems.length ? 'bad' : 'ok', 'chosen', 'the tubes this PCR would be set up from');
      out.appendChild(table(null, rows));
    } catch (err) {
      fail(out, err.message);
    }
  });

  // Reserve a well for each of the 30 clones the characterization file says will be minipreped.
  $('#freezer-hold', root).addEventListener('click', async () => {
    try {
      await load();
      const needed = Array.from({ length: 30 }, (_, i) => ({
        sheet: 'miniprep', construct: `pTlib3A-${String(i + 1).padStart(2, '0')}`, box: 'TPcon6B',
      }));
      const result = issue(inv, needed, { by: 'the front page', since: new Date().toISOString().slice(0, 10) });
      inv = result.inventory;
      marked = new Map(Object.keys(inv.holds || {}).map((k) => [k, 'held for a clone not made yet']));
      draw();
      out.innerHTML = '';
      badge(out, result.problems.length ? 'bad' : 'ok', 'held',
        `${holds(inv).length} well${holds(inv).length === 1 ? '' : 's'} in TPcon6B are now spoken for`);
      out.appendChild(table(['tube', 'well'], result.assignments.slice(0, 8)
        .map((a) => [a.construct, `${a.box} ${a.well}`])));
      out.appendChild(el('p', { class: 'small muted', style: 'padding:0.6rem 0.9rem;margin:0' },
        result.assignments.length > 8
          ? `and ${result.assignments.length - 8} more, consecutive where the box allowed it. `
            + 'A held well is not available to the next experiment issued, which is the whole point.'
          : 'A held well is not available to the next experiment issued, which is the whole point.'));
      for (const p of result.problems) out.appendChild(el('p', { class: 'fail-note' }, p.message || String(p)));
    } catch (err) {
      fail(out, err.message);
    }
  });

  return async function run() {
    out.innerHTML = '';
    out.appendChild(el('p', { class: 'out out-pending' }, 'Reading the freezer…'));
    try {
      await load();
      marked = new Map();
      draw();
      out.innerHTML = '';
      const n = Object.keys(inv.samples).length;
      badge(out, 'ok', 'read', `${Object.keys(inv.boxes).length} boxes, ${n} tube${n === 1 ? '' : 's'}`);
      out.appendChild(table(['tube', 'where', 'what it is'], Object.values(inv.samples).map((s) => [
        s.construct,
        s.location && s.location.row !== undefined && s.location.row !== null
          ? `${s.location.boxname} ${wellNameIn(inv.boxes[s.location.boxname], s.location.row, s.location.col)}`
          : `${s.location?.boxname || '?'} (no well recorded)`,
        [s.concentration, s.culture, s.type].filter(Boolean).join(' · '),
      ])));
      out.appendChild(el('p', { class: 'small muted', style: 'padding:0.6rem 0.9rem;margin:0' },
        'Now ask it something: the two buttons above.'));
    } catch (err) {
      fail(out, err.message);
    }
  };
}
