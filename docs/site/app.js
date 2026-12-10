/**
 * The front page's demos. Every one of them runs this repository's own source in the reader's
 * browser: the imports below are the same files Node and the `bin/c6-*` commands load, served
 * straight from the checkout by GitHub Pages. Nothing here reimplements C6, and there is no
 * bundle to fall out of date — if a demo on this page is wrong, the library is wrong.
 *
 * C6's functions are pure, which is the only reason this works at all: no server, no database,
 * no key. The page hands text to a function and prints what comes back.
 */

import { parseCF, simCF } from '../../src/C6-Sim.js';
import { revcomp, gccontent, basebalance, maxrepeat, isPalindromic, translate, cleanup, dsDNA } from '../../src/C6-Seq.js';
import { bglbrick, biobrick, moclo, genejoin } from '../../src/C6-Oligos.js';
import { layout } from '../../src/views/dna-layout.js';
import { moleculeFrom, moleculeFromPolynucleotide, sequenceProblem } from '../../src/views/dna-input.js';
import { parseGenbank, looksLikeGenbank } from '../../src/c6-server/parsers/genbank.js';
import { parseSequence } from '../../src/c6-server/parsers/sequence.js';
import { renderDna } from './dna-view.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const T = '\t';

/* =========================================================== 1. simulate a construction */

const CF_EXAMPLES = {
  // The real one, straight out of the lab's records: Pimar, experiment P_csc1, the construction
  // of pCSC3. Loaded from the file rather than retyped here, so the page cannot drift from it.
  'pcsc3': {
    label: 'pCSC3 (real): a sucrose promoter driving amilGFP',
    note: 'An inverse-PCR Golden Gate, from the P_csc1 experiment. The primers carry BsmBI sites '
      + 'facing outward, so the whole plasmid is amplified, cut at both ends, and closed again on '
      + 'the new overhangs. The file records the PCR product as 2,952 bp, written down at the '
      + 'bench years before C6 existed; that is the number C6 gets.',
    file: 'docs/site/examples/pCSC3.cf',
  },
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
  'pcr-digest': {
    label: 'PCR, then cut the product',
    note: 'The primers carry restriction sites on their 5′ ends. C6 finds where each primer anneals, builds the product, then digests it and keeps the middle fragment.',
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
    note: 'The forward primer was designed against a different template. C6 does not return an empty product or a guess: it says which primer failed to anneal, and to what.',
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

let lastProduct = null;

function runCF() {
  const out = $('#cf-out');
  const text = $('#cf-in').value;
  let results;
  try {
    results = simCF(parseCF(text));
  } catch (err) {
    out.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'badge-row';
    head.innerHTML = '<span class="tag tag-bad">step failed</span>';
    const pre = document.createElement('pre');
    pre.className = 'out result-bad';
    pre.textContent = err.message;
    out.append(head, pre);
    lastProduct = null;
    $('#cf-draw').disabled = true;
    return;
  }

  out.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'badge-row';
  head.innerHTML = `<span class="tag tag-ok">simulated</span><span class="muted small">${results.length} product${results.length === 1 ? '' : 's'}</span>`;
  out.appendChild(head);

  const table = document.createElement('table');
  table.className = 'steps';
  table.innerHTML = '<thead><tr><th>product</th><th>what it is</th></tr></thead>';
  const body = document.createElement('tbody');
  for (const [name, poly] of results) {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = name;
    const td2 = document.createElement('td');
    td2.innerHTML = `<div>${describePoly(poly)}</div>`;
    const seq = document.createElement('div');
    seq.className = 'seq';
    seq.textContent = poly?.sequence || '';
    td2.appendChild(seq);
    tr.append(td1, td2);
    body.appendChild(tr);
  }
  table.appendChild(body);
  out.appendChild(table);

  const last = results[results.length - 1];
  lastProduct = last && last[1] && last[1].sequence ? { name: last[0], poly: last[1] } : null;
  $('#cf-draw').disabled = !lastProduct;
}

function initCF() {
  const sel = $('#cf-example');
  for (const [key, ex] of Object.entries(CF_EXAMPLES)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = ex.label;
    sel.appendChild(o);
  }
  const load = async () => {
    const ex = CF_EXAMPLES[sel.value];
    $('#cf-note').textContent = ex.note;
    if (ex.file) {
      // Kept as a file so the page shows the lab's record, not a copy of it that can rot.
      if (ex.text === undefined) {
        $('#cf-in').value = 'Loading…';
        try {
          const res = await fetch(ex.file);
          if (!res.ok) throw new Error(`the server answered ${res.status}`);
          ex.text = await res.text();
        } catch (err) {
          ex.text = null;
          $('#cf-in').value = `Could not fetch ${ex.file}: ${err.message}`;
          return;
        }
      }
      if (ex.text === null) return;
      $('#cf-in').value = ex.text;
    } else {
      $('#cf-in').value = asText(ex.text);
    }
    runCF();
  };
  sel.addEventListener('change', load);
  $('#cf-run').addEventListener('click', runCF);
  $('#cf-draw').addEventListener('click', () => {
    if (!lastProduct) return;
    showDna({ mol: moleculeFromPolynucleotide(lastProduct.poly), name: lastProduct.name });
    $('#see').scrollIntoView({ behavior: 'smooth' });
  });
  load();
}

/* ====================================================================== 2. see it */

/** The molecule on screen, in the shape `layout()` takes. */
let dnaMol = null;

function showDna(req = {}) {
  if (req.mol) dnaMol = { ...req.mol, name: req.name || req.mol.name || 'DNA' };
  const host = $('#dna-host');
  if (!dnaMol) { host.innerHTML = '<p class="loading-note">Nothing loaded yet.</p>'; return; }
  // Each control hands back a complete argument set, the same one the command line takes, and
  // asking again is a new request rather than a transform of the drawing already on screen.
  const payload = layout(dnaMol, { region: req.region, level: req.level, mark: req.mark });
  renderDna(payload, host, (next) => showDna(next));
}

/** Text -> the molecule, by the same route `bin/c6-dna` takes. Returns a problem string instead. */
function readText(text, name, origin) {
  const genbank = looksLikeGenbank(text);
  let parsed;
  try {
    parsed = genbank ? parseGenbank(text) : parseSequence(text, name);
  } catch (err) {
    return { problem: `it did not parse: ${err.message}` };
  }
  const mol = moleculeFrom(parsed, { genbank, origin });
  return mol ? { mol } : { problem: sequenceProblem(text, { genbank }) };
}

function drawOrSay(result, name) {
  if (result.problem) {
    $('#dna-host').innerHTML = '<p class="fail-note"></p>';
    $('.fail-note', $('#dna-host')).textContent = `Could not read ${name}: ${result.problem}`;
    return;
  }
  showDna({ mol: result.mol, name });
}

async function loadExampleDna(path, name) {
  const host = $('#dna-host');
  host.innerHTML = '<p class="loading-note">Loading…</p>';
  let text;
  try {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    text = await res.text();
  } catch (err) {
    host.innerHTML = '<p class="fail-note"></p>';
    $('.fail-note', host).textContent = `Could not fetch ${path}: ${err.message}`;
    return;
  }
  drawOrSay(readText(text, path, 'this file'), name);
}

// A real annotated plasmid out of the lab's records: KnockOne, pT33Pcon. 3,910 bp, 33 features.
const PLASMID = 'docs/site/examples/pT33Pcon.gb';

function initDna() {
  $('#dna-load-plasmid').addEventListener('click', () => loadExampleDna(PLASMID, 'pT33Pcon'));
  $('#dna-load-puc19').addEventListener('click', () => loadExampleDna('test/fixtures/dna/pUC19.annotated.gb', 'pUC19'));
  $('#dna-load-sticky').addEventListener('click', () => {
    // What a Golden Gate cut leaves behind: a 4-base 5' overhang carrying a phosphate. At this
    // length the layout draws the molecule itself — sugars, phosphates, base pairs and the ends.
    const cut = { ...dsDNA('ATGCAAAGGTACGTTTGATC'), ext5: 'AATT', mod_ext5: 'phos5' };
    showDna({ mol: moleculeFromPolynucleotide(cut), name: 'a cut end' });
  });
  $('#dna-paste').addEventListener('click', () => {
    const text = $('#dna-in').value.trim();
    if (!text) return;
    drawOrSay(readText(text, 'pasted text', 'pasted text'), 'pasted sequence');
  });
  loadExampleDna(PLASMID, 'pT33Pcon');
}

/* ================================================================= 3. design oligos */

const SCHEMES = {
  bglbrick: {
    label: 'BglBrick',
    note: 'BglII in front; BamHI, a stop codon and XhoI behind. Joining a BamHI end to a BglII end leaves a six-base scar that codes Gly-Ser.',
    run: (seq) => ({ Forward: bglbrick(seq, 'F'), Reverse: bglbrick(seq, 'R') }),
  },
  biobrick: {
    label: 'BioBrick (RFC10)',
    note: 'EcoRI, NotI and XbaI in front; SpeI, NotI and PstI behind. An XbaI end joined to a SpeI end leaves a scar neither enzyme can cut again.',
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

function runOligos() {
  const scheme = SCHEMES[$('#oligo-scheme').value];
  const seq = cleanup($('#oligo-in').value);
  const out = $('#oligo-out');
  $('#oligo-note').textContent = scheme.note;
  $('#oligo-second-wrap').hidden = $('#oligo-scheme').value !== 'genejoin';
  try {
    const res = scheme.run(seq, cleanup($('#oligo-second').value));
    out.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'steps three-col';
    table.innerHTML = '<thead><tr><th>oligo</th><th>sequence</th><th>length</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const [name, s] of Object.entries(res)) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${name}</td><td class="seq"></td><td>${s.length} nt</td>`;
      $('.seq', tr).textContent = s;
      body.appendChild(tr);
    }
    table.appendChild(body);
    out.appendChild(table);
  } catch (err) {
    out.innerHTML = `<pre class="out result-bad"></pre>`;
    $('pre', out).textContent = err.message;
  }
}

function initOligos() {
  const sel = $('#oligo-scheme');
  for (const [key, s] of Object.entries(SCHEMES)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = s.label;
    sel.appendChild(o);
  }
  $('#oligo-in').value = DEMO_PART;
  $('#oligo-second').value = DEMO_ORF;
  sel.addEventListener('change', runOligos);
  $('#oligo-run').addEventListener('click', runOligos);
  runOligos();
}

/* ================================================================ 4. sequence bench */

const BENCH = [
  ['reverse complement', (s) => revcomp(s)],
  ['GC content', (s) => `${(gccontent(s) * 100).toFixed(1)}%`],
  ['base balance', (s) => `${basebalance(s).toFixed(3)} (1.000 is all four bases equally)`],
  ['longest repeat', (s) => String(maxrepeat(s))],
  ['palindromic?', (s) => (isPalindromic(s) ? 'yes' : 'no')],
  ['translation', (s) => translate(s)],
];

function runBench() {
  const raw = $('#bench-in').value;
  const out = $('#bench-out');
  out.innerHTML = '';
  let seq;
  try {
    seq = cleanup(raw);
  } catch (err) {
    out.innerHTML = '<pre class="out result-bad"></pre>';
    $('pre', out).textContent = err.message;
    return;
  }
  const table = document.createElement('table');
  table.className = 'steps';
  const body = document.createElement('tbody');
  for (const [name, fn] of BENCH) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td></td><td class="seq"></td>';
    tr.children[0].textContent = name;
    try { tr.children[1].textContent = String(fn(seq)); }
    catch (err) { tr.children[1].textContent = err.message; tr.children[1].classList.add('result-bad'); }
    body.appendChild(tr);
  }
  table.appendChild(body);
  out.appendChild(table);
}

function initBench() {
  $('#bench-in').value = 'ATGAGTAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATT';
  $('#bench-in').addEventListener('input', runBench);
  runBench();
}

/* ======================================================================== prompts */

function initPrompts() {
  for (const btn of $$('.copy')) {
    btn.addEventListener('click', async () => {
      const text = $('pre', btn.closest('.prompt')).textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
        const was = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = was; }, 1400);
      } catch {
        btn.textContent = 'Select it and copy';
      }
    });
  }
}

/* =========================================================================== boot */

function boot() {
  try {
    initCF();
    initDna();
    initOligos();
    initBench();
    initPrompts();
  } catch (err) {
    const note = document.createElement('p');
    note.className = 'fail-note';
    note.textContent = `The demos could not start: ${err.message}`;
    document.body.prepend(note);
    throw err;
  }
}

boot();
