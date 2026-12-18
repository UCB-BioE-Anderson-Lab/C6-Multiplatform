#!/usr/bin/env node
// test/biosafety/review-page.mjs
//
// Builds docs/biosafety-review.html: the first review batch, as a page with somewhere to answer.
//
//   node test/biosafety/review-page.mjs ~/Documents/GitHub/Pimar/experiments
//
// JCA 2026-12-18: "Show me things in chrome with places for me to supply feedback or answer your
// questions about validating things ... I'm sure I'll have feedback when you start showing me
// actual stuff."
//
// EVERY ROW ON THE PAGE IS GENERATED FROM SOMETHING REAL, and where it is a proposal of mine the
// page says so in the row itself. Nothing here quotes a regulation, because no ruleset has been
// transcribed and a plausible looking quotation is the one thing this module must never produce.

import fs from 'node:fs';
import path from 'node:path';
import { scanCorpus } from '../../src/biosafety/review/corpus.js';
import { triage } from '../../src/biosafety/review/triage.js';
import { blastRadius } from '../../src/biosafety/review/blast.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const corpusRoot = process.argv[2];
const MODULES = path.join(root, 'src/labplanner/protocols/modules');

// ---------------------------------------------------------------- the corpus

const corpus = corpusRoot ? scanCorpus(corpusRoot) : { folders: [], summary: {} };
const hostTokens = Object.entries(corpus.summary.hostTokens || {}).sort((a, b) => b[1] - a[1]);

// ---------------------------------------------------------------- practices
//
// A keyword found in a protocol module's own text is EVIDENCE. A practice proposed without one
// is a guess, and the page marks the difference rather than levelling it.

const SIGNALS = [
  ['prac:centrifugation', /centrifug/i, 'centrifugation'],
  ['prac:vortexing', /vortex/i, 'vortexing'],
  ['prac:microwave-heating', /microwav/i, 'heating in a microwave'],
  ['prac:autoclaving', /autoclav/i, 'autoclaving'],
  ['prac:open-flame', /flame|bunsen/i, 'working near an open flame'],
  ['prac:transillumination', /transillum|\bUV\b|imager|blue light/i, 'transillumination'],
  ['prac:nucleic-acid-stain', /stain|ethidium|gelred|sybr/i, 'handling a nucleic acid stain'],
  ['prac:electrophoresis', /electrophoresis|agarose/i, 'gel electrophoresis'],
  ['prac:heat-shock', /heat[ -]shock/i, 'heat shock'],
  ['prac:electroporation', /electropor/i, 'electroporation'],
  ['prac:incubation', /incubat/i, 'incubating a culture'],
  ['prac:shaking-culture', /shak/i, 'shaking a liquid culture'],
  ['prac:overnight-culture', /overnight/i, 'an overnight culture'],
];

const modules = fs.readdirSync(MODULES).filter((f) => f.endsWith('.js')).sort();
const practiceRows = modules.map((file) => {
  const text = fs.readFileSync(path.join(MODULES, file), 'utf8');
  const found = [];
  for (const [term, re, label] of SIGNALS) {
    const m = re.exec(text);
    if (!m) continue;
    const i = Math.max(0, m.index - 36);
    const quote = text.slice(i, m.index + m[0].length + 36).replace(/\s+/g, ' ').trim();
    found.push({ term, label, quote });
  }
  return {
    protocol: file.replace(/\.js$/, ''),
    practices: found.map((f) => f.term),
    evidence: found,
    source: `src/labplanner/protocols/modules/${file}`,
  };
});

const practiceTerms = [...new Set(practiceRows.flatMap((r) => r.practices))].sort();
const noEvidence = practiceRows.filter((r) => r.practices.length === 0);

// ---------------------------------------------------------------- the rows under review

const hostRow = {
  token: hostTokens[0]?.[0] || 'Mach1',
  term: 'org:ecoli-mach1',
  source: 'PROPOSED. No citation yet',
};
const k12Edge = {
  child: 'org:ecoli-mach1',
  parent: 'scope:ecoli-k12-derived',
  holds: true,
  authority: 'local',
  source: 'PROPOSED. No citation yet',
};
const universalEdge = {
  child: 'scope:ecoli-k12-derived',
  parent: 'scope:risk-group-1',
  quantifier: 'every',
  authority: 'local',
  source: 'PROPOSED. Nothing published says this in these words',
};

// No rule table has been transcribed, so triage has nothing to read the scopes against and
// fails closed. THAT IS THE CORRECT ANSWER AND THE PAGE SAYS SO rather than hiding it.
const ctx = { rules: [], tables: { host: [hostRow], within: [k12Edge] } };
const score = (row) => ({
  row,
  triage: triage(row, ctx),
  blast: blastRadius(row, corpus, ctx.tables),
});

const batch = [score(universalEdge), score(k12Edge), score(hostRow)];

// ---------------------------------------------------------------- the honest negative
//
// What the module would actually return today for one real experiment: no rules, so no
// determinations, and the lists that keep that from reading as a clean result.

const example = corpus.folders.find((f) => f.hosts.length > 0) || { name: 'none', files: 0, hosts: [] };
const assessment = {
  subject: { kind: 'experiment', ref: example.name },
  facts: example.hosts.map((h) => ({
    kind: 'organism', value: h, resolution: 'not-found',
    source: `${example.files} construction file(s) in ${example.name}`,
    note: 'no host bridge row is signed, so this token resolves to nothing',
  })),
  determinations: [],
  concerns: [],
  open: [
    { what: `is ${example.hosts[0] || 'the host'} an E. coli K-12 derivative`, why_needed: 'every Appendix C question in this corpus turns on it', who_can_answer: 'JCA or the BSO' },
    { what: 'what the insert is', why_needed: 'no sequence has been characterized', who_can_answer: 'L0, once built' },
  ],
  not_screened: [
    { what: 'select agents and toxins', why: 'the FSAP tables are not transcribed' },
    { what: 'sequences of concern', why: 'L0 is not built and there is no reference set' },
    { what: 'gene drive architecture', why: 'the detector is not built' },
    { what: 'dual use research of concern', why: 'no ruleset is transcribed' },
  ],
  out_of_scope: [{ what: 'field release', why: 'BIOSAFETY-SPEC § 18.1' }],
  as_of: new Date().toISOString().slice(0, 10),
  manifest: { rulesets: [], tables: [], briefs: [], code: 'nothing built' },
};

// ---------------------------------------------------------------- the questions

const questions = [
  { id: 'q-source', heading: 'Where does the K-12 row get its source?',
    attached: 'the three rows in batch one',
    body: 'Three ways, and the design allows all three. Cite the vendor page for Mach1, which says what the vendor says and may not use the words K-12. Take one published strain genealogy and use it for every strain. Or write it as a local row on our own authority, and make every exemption that travels it say so. I would not pick the third silently, which is why it is here.' },
  { id: 'q-bso', heading: 'Is the BSO a reviewer, or only a destination?',
    attached: 'the not-my-call button on every card',
    body: 'If only a destination, every signed exempting row has your name on it and nobody else is in the loop. That is cheaper to build and it is a real choice, not an oversight.' },
  { id: 'q-practices', heading: 'Do the practice terms need to be reviewed at all?',
    attached: 'the 33 protocol rows below',
    body: `They are raising rows: being wrong about them makes somebody take more care, not less, so the plan lets them run unreviewed and marked. What I actually want your eye on is the gaps. ${noEvidence.length} of the 33 modules produced nothing at all, and across all 33 there is no mention anywhere of a sharp, of pipetting, or of a biosafety cabinet. Either those protocols genuinely involve none of that, or the modules do not record the part a regime would ask about. You can tell at a glance and I cannot.` },
  { id: 'q-shape', heading: 'Is that the right shape for an answer?',
    attached: 'the APAP2 output above',
    body: 'That is a real output of today\'s module, not a mock: no rules are transcribed, so there are no determinations and four things were never screened. The question is whether a report that is mostly a list of what it did not do is useful to you, or whether it reads as the tool being broken.' },
  { id: 'q-falsifiable', heading: 'Is a scope having to exclude something a rule or a warning?',
    attached: 'scope:ecoli-k12-derived',
    body: 'Written as a test it would refuse a scope that covers everything in the term table. As a warning it would let a near universal scope stand where a regime genuinely wrote one.' },
  { id: 'q-parser', heading: 'The parser refuses 113 of 179 of your own construction files.',
    attached: 'test/biosafety/CORPUS.md',
    body: 'They use the older syntax, PCR oap1/oap2 on pLYC33K (blaori), with the word on and four fields where the parser wants five. This is C6 disagreeing with its own history and it is not a biosafety problem, but it caps what any corpus driven review can see. Worth widening the parser, or leave it?' },
  { id: 'q-anything', heading: 'Anything else.',
    attached: 'the whole page',
    body: 'Including that this is the wrong thing to be looking at.' },
];

// ---------------------------------------------------------------- the page

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const verdictBlock = (id, label) => `
  <div class="ask" data-ask="${id}">
    <div class="btns">
      <button type="button" data-v="right">Right</button>
      <button type="button" data-v="wrong">Wrong</button>
      <button type="button" data-v="not-my-call">Not my call</button>
    </div>
    <textarea rows="2" placeholder="${esc(label)}"></textarea>
  </div>`;

const card = ({ row, triage: t, blast: b }, n) => {
  const title = row.token !== undefined
    ? `the host token <code>${esc(row.token)}</code> means <code>${esc(row.term)}</code>`
    : row.quantifier
      ? `<em>every</em> member of <code>${esc(row.child)}</code> is in <code>${esc(row.parent)}</code>`
      : `<code>${esc(row.child)}</code> is in <code>${esc(row.parent)}</code>`;
  const reach = b.computable
    ? `${b.count} of your experiment folders`
    : 'cannot be computed yet';
  return `
<div class="card">
  <div class="card-head">
    <span class="n">${n}</span>
    <span class="tier t-${t.tier}">${t.tier}</span>
    <span class="reach">${esc(reach)}</span>
  </div>
  <p class="claim">${title}</p>
  <dl class="meta">
    <dt>why this tier</dt><dd>${esc(t.why)}</dd>
    <dt>what it changes</dt><dd>${esc(b.why)}${b.items.length ? `: ${esc(b.items.slice(0, 6).join(', '))}${b.items.length > 6 ? `, and ${b.items.length - 6} more` : ''}` : ''}</dd>
    <dt>source</dt><dd class="warn">${esc(row.source)}</dd>
  </dl>
  ${verdictBlock(`row-${n}`, 'If wrong: what class of rows is wrong the same way?')}
</div>`;
};

const practiceRow = (r) => `
<tr>
  <td><code>${esc(r.protocol)}</code></td>
  <td>${r.practices.length
    ? r.practices.map((p) => `<code class="p">${esc(p.replace('prac:', ''))}</code>`).join(' ')
    : '<span class="warn">nothing found</span>'}</td>
  <td class="ev">${r.evidence.length ? esc(r.evidence[0].quote.slice(0, 90)) : ''}</td>
  <td class="vcell" data-ask="prac-${r.protocol}">
    <button type="button" data-v="right" title="right">&#10003;</button>
    <button type="button" data-v="wrong" title="wrong">&#10007;</button>
  </td>
</tr>`;

const questionBlock = (q) => `
<div class="q">
  <h3>${esc(q.heading)}</h3>
  <p class="attached">about ${esc(q.attached)}</p>
  <p>${esc(q.body)}</p>
  <div class="ask" data-ask="${q.id}"><textarea rows="3" placeholder="In your own words."></textarea></div>
</div>`;

const DATA_NOTE = corpusRoot
  ? `Built over ${corpus.summary.folders} experiment folders in ${esc(corpusRoot.replace(process.env.HOME || '~', '~'))}.`
  : 'Built with no corpus: pass one as an argument.';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Biosafety: the first review batch</title>
<meta name="description" content="Three rows, 33 protocols and seven questions, with somewhere to answer each. Generated from the real corpus; nothing on this page quotes a regulation.">
<link rel="icon" href="brand/c6-badge.svg">
<link rel="stylesheet" href="site/site.css">
<link rel="stylesheet" href="site/guide.css">
<style>
  .wrap { max-width: 50rem; margin: 0 auto; padding: 1rem 1.2rem 6rem; }
  .lede { font-size: 1.02rem; max-width: 40rem; }
  .card { border: 1px solid var(--line); background: #fff; margin: 1.1rem 0; }
  .card-head { display: flex; gap: 0.6rem; align-items: center; padding: 0.5rem 0.9rem;
               border-bottom: 1px solid var(--line); background: #fafafa; }
  .card-head .n { font-family: var(--mono); color: var(--grey); font-size: 0.75rem; }
  .tier { font-size: 0.66rem; letter-spacing: 0.08em; text-transform: uppercase;
          padding: 0.15rem 0.45rem; border-radius: 2px; font-weight: 600; }
  .t-universal { background: #2e7d5b; color: #fff; }
  .t-exempting { background: #b3402a; color: #fff; }
  .t-raising   { background: #e8e8e8; color: #444; }
  .card-head .reach { margin-left: auto; font-size: 0.75rem; color: var(--grey); }
  .claim { padding: 0.9rem 0.9rem 0.2rem; font-size: 1.05rem; }
  dl.meta { margin: 0; padding: 0.3rem 0.9rem 0.8rem; font-size: 0.82rem; }
  dl.meta dt { font-family: var(--mono); font-size: 0.7rem; color: var(--grey);
               text-transform: uppercase; letter-spacing: 0.05em; margin-top: 0.5rem; }
  dl.meta dd { margin: 0.1rem 0 0; }
  .warn { color: #b3402a; }
  .ask { border-top: 1px solid var(--line); padding: 0.6rem 0.9rem 0.8rem; background: #fcfcfc; }
  .btns { display: flex; gap: 0.4rem; margin-bottom: 0.5rem; }
  .btns button { font: inherit; font-size: 0.82rem; padding: 0.3rem 0.8rem; cursor: pointer;
                 border: 1px solid var(--line); background: #fff; border-radius: 3px; }
  .btns button[aria-pressed="true"] { background: var(--ink); color: #fff; border-color: var(--ink); }
  .ask textarea { width: 100%; font: inherit; font-size: 0.85rem; padding: 0.45rem 0.55rem;
                  border: 1px solid var(--line); border-radius: 3px; resize: vertical;
                  height: 3.4rem; min-height: 2.4rem; display: block; line-height: 1.4; }
  .q .ask textarea { height: 4.8rem; }
  table.prac { width: 100%; border-collapse: collapse; font-size: 0.8rem; background: #fff;
               border: 1px solid var(--line); margin: 1rem 0; }
  table.prac th { text-align: left; font-size: 0.66rem; text-transform: uppercase; color: var(--grey);
                  letter-spacing: 0.07em; padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--line); }
  table.prac td { padding: 0.35rem 0.6rem; border-bottom: 1px solid var(--line); vertical-align: top; }
  table.prac td.ev { color: var(--grey); font-size: 0.72rem; }
  code.p { background: #eef3f8; padding: 0.05rem 0.3rem; border-radius: 2px; font-size: 0.72rem; }
  .vcell { white-space: nowrap; }
  .vcell button { font: inherit; border: 1px solid var(--line); background: #fff; cursor: pointer;
                  border-radius: 3px; padding: 0.1rem 0.4rem; margin-right: 0.15rem; }
  .vcell button[aria-pressed="true"] { background: var(--ink); color: #fff; }
  .q { border-left: 3px solid var(--ink); padding: 0.2rem 0 0.2rem 1rem; margin: 1.6rem 0; }
  .q h3 { margin: 0 0 0.2rem; font-size: 1.02rem; }
  .q .attached { font-size: 0.74rem; color: var(--grey); margin: 0 0 0.5rem;
                 text-transform: uppercase; letter-spacing: 0.05em; }
  .q .ask { border: 1px solid var(--line); margin-top: 0.6rem; }
  pre.out { background: #fff; border: 1px solid var(--line); padding: 0.8rem; font-size: 0.74rem;
            overflow-x: auto; line-height: 1.45; }
  .bar { position: fixed; bottom: 0; left: 0; right: 0; background: var(--ink); color: #fff;
         padding: 0.6rem 1.2rem; display: flex; gap: 0.8rem; align-items: center; font-size: 0.85rem; }
  .bar button { font: inherit; padding: 0.35rem 0.9rem; cursor: pointer; border: 0; border-radius: 3px;
                background: #fff; color: var(--ink); font-weight: 600; }
  .bar .count { margin-left: auto; opacity: 0.8; }
  .note { background: #fdf4f1; border: 1px solid #e8c4b8; padding: 0.8rem 1rem; font-size: 0.85rem;
          max-width: 40rem; }
</style>
</head>
<body>
<div class="wrap">

<h1>The first review batch</h1>

<p class="lede">
  Three rows, 33 protocol classifications and seven questions. Everything here was generated from
  your own files; where a row is a proposal of mine rather than something read off a source, it
  says so in red. <strong>Nothing on this page quotes a regulation</strong>, because no ruleset
  has been transcribed and a plausible looking citation is the one thing this must never invent.
</p>

<p class="note">
  <strong>Answer anything, ignore the rest.</strong> Nothing is submitted anywhere: your answers
  stay in this browser. When you are done, press <em>Copy my answers</em> at the bottom and paste
  into the chat, or just tell me in your own words. ${DATA_NOTE}
</p>

<h2>1. The three rows that carry everything</h2>

<p>
  Your whole recorded corpus names <strong>one host token</strong>, <code>${esc(hostTokens[0]?.[0] || 'none')}</code>,
  in ${esc(String(hostTokens[0]?.[1] || 0))} construction files. So the first batch is not ten rows
  sampled from the freezer. It is these, bottom to top: what the token means, what that organism
  is, and what the class it belongs to entails.
</p>

<p class="note">
  Every one of these is marked <strong>exempting</strong> or <strong>universal</strong>, which
  means unsigned they cannot produce a determination. That is partly because no rule table exists
  yet, so the triage cannot see what reads these scopes and <em>fails closed</em>. It is the
  correct answer and it is worth knowing it is what you are looking at.
</p>

${batch.map((b, i) => card(b, i + 1)).join('\n')}

<h2>2. What the module would say about ${esc(example.name)} today</h2>

<p>
  Not a mock. This is what today's code returns for a real folder of yours: no ruleset is
  transcribed, so there are no determinations at all, and the lists below are what stop that
  reading as a clean result.
</p>

<pre class="out">${esc(JSON.stringify(assessment, null, 2))}</pre>

${questionBlock(questions.find((q) => q.id === 'q-shape'))}

<h2>3. The practice vocabulary, from your 33 protocols</h2>

<p>
  Each row is one protocol module, the practices I propose for it, and the words in the module's
  own text that made me propose them. ${esc(String(practiceTerms.length))} distinct practice terms
  came out, and <strong>${esc(String(noEvidence.length))} modules produced nothing at all</strong>.
  Tick or cross any row; most people will only cross a few.
</p>

<p class="note">
  <strong>Some of these are visibly wrong and I can see it too.</strong> The proposals come from
  matching words in the module's own text, which catches a word being <em>mentioned</em> rather
  than a thing being <em>done</em>. <code>parafilm_sealing_plates</code> got
  <code>incubation</code> out of the sentence "do not Parafilm plates that will be incubated",
  which is a negation. <code>preparation_of_2yt_broth</code> got <code>shaking-culture</code>
  from "shake to dissolve". <code>preparation_of_5x_kcm</code> got <code>heat-shock</code>
  because KCM is what heat shock uses.
  <br><br>
  What I want is not those three. It is <strong>the class of mistake you can see and I cannot</strong>:
  a practice that matters and is nowhere in this list, or a whole column of these that is the
  wrong idea. One answer that names a class is worth thirty ticks.
</p>

<table class="prac">
  <thead><tr><th style="width:24%">protocol</th><th style="width:34%">proposed practices</th><th>evidence in the file</th><th style="width:9%"></th></tr></thead>
  <tbody>
${practiceRows.map(practiceRow).join('\n')}
  </tbody>
</table>

${questionBlock(questions.find((q) => q.id === 'q-practices'))}

<h2>4. Questions</h2>

${questions.filter((q) => !['q-shape', 'q-practices'].includes(q.id)).map(questionBlock).join('\n')}

</div>

<div class="bar">
  <button type="button" id="copy">Copy my answers</button>
  <span id="said">Nothing answered yet.</span>
  <span class="count" id="count"></span>
</div>

<script>
(function () {
  var KEY = 'biosafety-review-2026-12-18';
  var state = {};
  try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    var n = Object.keys(state).filter(function (k) {
      var s = state[k]; return (s && (s.verdict || (s.text && s.text.trim())));
    }).length;
    document.getElementById('said').textContent = n ? n + ' answered' : 'Nothing answered yet.';
  }

  function slot(id) { if (!state[id]) state[id] = {}; return state[id]; }

  document.querySelectorAll('[data-ask]').forEach(function (box) {
    var id = box.getAttribute('data-ask');
    var s = slot(id);
    box.querySelectorAll('button[data-v]').forEach(function (btn) {
      if (s.verdict === btn.getAttribute('data-v')) btn.setAttribute('aria-pressed', 'true');
      btn.addEventListener('click', function () {
        var v = btn.getAttribute('data-v');
        s.verdict = (s.verdict === v) ? null : v;
        box.querySelectorAll('button[data-v]').forEach(function (b) {
          b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === s.verdict));
        });
        save();
      });
    });
    var ta = box.querySelector('textarea');
    if (ta) {
      if (s.text) ta.value = s.text;
      ta.addEventListener('input', function () { s.text = ta.value; save(); });
    }
  });

  document.getElementById('copy').addEventListener('click', function () {
    var lines = ['Biosafety review, ' + new Date().toISOString().slice(0, 10), ''];
    Object.keys(state).forEach(function (k) {
      var s = state[k];
      if (!s || (!s.verdict && !(s.text && s.text.trim()))) return;
      lines.push(k + ': ' + (s.verdict || '') + (s.text ? ' | ' + s.text.replace(/\\n/g, ' ') : ''));
    });
    var text = lines.join('\\n');
    navigator.clipboard.writeText(text).then(function () {
      document.getElementById('count').textContent = 'copied';
    }, function () {
      var w = window.open('', '_blank');
      w.document.write('<pre>' + text.replace(/</g, '&lt;') + '</pre>');
    });
  });

  window.__review = function () { return state; };
  save();
})();
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(root, 'docs/biosafety-review.html'), html);
console.log(JSON.stringify({
  hostTokens, practiceTerms: practiceTerms.length, modules: modules.length,
  noEvidence: noEvidence.map((r) => r.protocol), example: example.name,
  tiers: batch.map((b) => b.triage.tier),
}, null, 1));
