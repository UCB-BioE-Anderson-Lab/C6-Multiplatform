/**
 * Demo: a construction file, a characterization file and a freezer, compiled into bench sessions.
 *
 * `planExperiment` is the whole of stage one of the lab planner, the body of `bin/c6-plan`, and it
 * is pure: files in, a plan out. The sheets it returns are what `bin/c6-packet` and the workbook
 * writer print; this page shows the plan itself rather than a rendered page of it, because the
 * plan is where the decisions are.
 *
 * The inputs are the Tlib3 fixture the test suite uses: a real subpool assembly, the characteri-
 * zation that follows it, and a small freezer holding three of its oligos and its template.
 */
import { planExperiment } from '../../../src/labplanner/planning/planExperiment.js';
import { parse, ensureInventory } from '../../../src/models/inventory/io.js';
import { readOligoFile } from '../../../src/models/oligo.js';
import { $, el, badge, table, fail, fetchText } from './_ui.js';

const DIR = 'test/fixtures/tlib3/';
const FILES = {
  cf: `${DIR}Construction of pTlib3A.txt`,
  chz: `${DIR}Characterization of pTlib3A.txt`,
  inv: `${DIR}inventory.txt`,
  // On the command line `projectSequences` walks the experiment's folder and finds these. A page
  // cannot walk a folder, so the demo names the two files instead. Everything downstream of them
  // is the same code: without sequences a PCR has no product size, so no program is chosen, and
  // the sheet says "still to decide" instead of naming a thermocycler program.
  oligos: `${DIR}Tlib3_oligos.txt`,
  seqs: `${DIR}Tlib3_sequences.tsv`,
};

/** What a sheet's operation is called on a bench. */
const CALLED = {
  dilution: 'Dilute the oligos',
  pcr: 'PCR',
  gel: 'Run a gel',
  zymo: 'Clean up the PCR',
  goldengate: 'Golden Gate assembly',
  transform: 'Transform',
  pick: 'Pick colonies',
  miniprep: 'Miniprep',
  sequencing: 'Send for sequencing',
  analysis: 'Read the results',
  culture: 'Culture',
  assay: 'Assay',
};

/** Every tube a sheet asks somebody to fetch, with where it is. */
function sourcesOf(sheet) {
  const rows = [];
  for (const s of sheet.samples || []) {
    for (const src of s.sources || []) {
      rows.push({
        name: src.name,
        kind: src.kind,
        status: src.status,
        where: src.where ? `${src.where.box} ${src.where.well}` : '',
        note: src.note || '',
      });
    }
  }
  for (const t of sheet.dilution?.targets || []) {
    rows.push({
      name: t.oligo, kind: 'oligo', status: t.located ? 'ready' : 'not in the freezer',
      where: t.located ? `${t.box} ${t.well}` : '', note: t.description || '',
    });
  }
  const seen = new Set();
  return rows.filter((r) => { const k = `${r.name}|${r.where}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export function init(root) {
  const out = $('#plan-out', root);
  const show = $('#plan-files', root);
  let files = null;

  async function read() {
    if (files) return files;
    const [cf, chz, inv, oligoText, seqText] = await Promise.all(
      [FILES.cf, FILES.chz, FILES.inv, FILES.oligos, FILES.seqs].map(fetchText));
    const oligos = {};
    for (const r of readOligoFile(FILES.oligos, oligoText).records) oligos[r.name] = r.sequence;
    const plasmids = {};
    for (const r of readOligoFile(FILES.seqs, seqText).records) plasmids[r.name] = r.sequence;
    files = { cf, chz, inv, sequences: { oligos, plasmids } };
    show.textContent = `${FILES.cf}\n${cf}\n${FILES.chz}\n${chz}\n${FILES.inv}\n${inv}`;
    return files;
  }

  return async function run() {
    out.innerHTML = '';
    out.appendChild(el('p', { class: 'out out-pending' }, 'Reading the three files…'));
    let plan;
    try {
      const f = await read();
      plan = planExperiment({
        cfs: [
          { name: 'pTlib3A', text: f.cf },
          { name: 'pTlib3A', characterization: true, text: f.chz },
        ],
        inventory: ensureInventory(parse(f.inv)),
        sequences: f.sequences,
      });
    } catch (err) {
      fail(out, err.message);
      return;
    }

    out.innerHTML = '';
    badge(out, plan.problems.length ? 'bad' : 'ok', 'planned',
      `${plan.sheets.length} bench session${plan.sheets.length === 1 ? '' : 's'}, in the order they must happen`);

    out.appendChild(table(['session', 'what is on it'], plan.sheets.map((s, i) => {
      const srcs = sourcesOf(s);
      const lines = [];
      for (const sample of s.samples || []) {
        if (sample.productBp) {
          lines.push(`${sample.output}: ${sample.productBp} bp`
            + `${sample.program ? `, program ${sample.program}` : ''}`
            + `${sample.chemistry ? `, ${sample.chemistry}` : ''}`);
        }
      }
      if (srcs.length) {
        lines.push(srcs.map((r) => (r.where
          ? `fetch ${r.name}: ${r.where}`
          : `${r.name}: ${r.status}`)).join('\n'));
      }
      for (const u of s.unresolved || []) lines.push(`still to decide: ${u.why}`);
      for (const o of s.open || []) lines.push(`still to decide: ${o}`);
      if (!lines.length) lines.push(`${(s.samples || []).length} reaction${(s.samples || []).length === 1 ? '' : 's'}`);
      return [
        `${i + 1}. ${CALLED[s.operation] || s.operation}`,
        { text: lines.join('\n'), class: 'wrapped' },
      ];
    })));

    if (plan.problems.length) {
      out.appendChild(el('p', { class: 'demo-sub' }, 'What it refuses to decide'));
      out.appendChild(table(null, plan.problems.map((p) => [p.code, { text: p.message, class: 'wrapped' }])));
    }
  };
}
