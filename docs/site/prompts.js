/**
 * The prompt gallery: what an assistant did when it was handed each prompt and this repository.
 *
 * The page draws `prompts.json`, which is a recording, not a design. Each run's strategy, calls,
 * answer and surprises are the agent's own report of a run that happened; the build script
 * `docs/site/examples/make-prompt-runs.py` says the three mechanical things it changed. Nothing
 * on this page is computed in the browser, and nothing claims to be: a reader who wants live
 * computation has the demos on the front page and the functions on the tool page.
 */
import { track } from './analytics.js';

const VERSION = new URL(import.meta.url).search;

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v; else node.setAttribute(k, v);
  }
  for (const kid of kids) node.append(kid);
  return node;
};

const DEMO_NAMES = {
  run: 'the simulation demo',
  design: 'the oligo design demo',
  annotate: 'the annotation demo',
  bench: 'the labsheet demo',
  freezer: 'the freezer demo',
  plate: 'the plate demo',
};

function copyButton(getText, label = 'Copy the prompt') {
  const btn = el('button', { type: 'button', class: 'btn-quiet' }, label);
  btn.addEventListener('click', async () => {
    const was = btn.textContent;
    try {
      await navigator.clipboard.writeText(getText());
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Could not copy';
    }
    setTimeout(() => { btn.textContent = was; }, 1600);
  });
  return btn;
}

function callsTable(run) {
  const table = el('table', { class: 'calls' });
  table.append(el('thead', {}, el('tr', {},
    el('th', {}, '#'), el('th', {}, 'tool'), el('th', {}, 'what it ran'), el('th', {}, 'why'))));
  const body = el('tbody');
  run.calls.forEach((call, i) => {
    const command = el('td', { class: 'call-cmd' });
    command.append(el('code', {}, call.command));
    if (call.cut) command.append(el('span', { class: 'small muted' }, ' (cut for length)'));
    body.append(el('tr', {},
      el('td', { class: 'call-n' }, String(i + 1)),
      el('td', { class: 'call-tool' }, call.tool),
      command,
      el('td', { class: 'call-why' }, call.why)));
  });
  table.append(body);
  return table;
}

function runSection(run, i, total) {
  const section = el('section', { id: run.id, class: i % 2 ? '' : 'alt' });
  const wrap = el('div', { class: 'wrap' });
  section.append(wrap);

  wrap.append(el('p', { class: 'kicker' },
    // `total` is passed in from the records and was being ignored for a literal 8, which stayed
    // 8 when a run was taken out and the page then advertised eight and showed seven.
    `Run ${i + 1} of ${total} · ${run.calls.length} tool call${run.calls.length === 1 ? '' : 's'}`));
  wrap.append(el('h2', { class: 'measure' }, run.title));

  const prompt = el('pre', {}, run.prompt);
  wrap.append(el('div', { class: 'prompt-shown' },
    el('div', { class: 'prompt-head' },
      el('h3', {}, 'What it was asked'),
      el('span', { class: 'spacer' }),
      copyButton(() => run.prompt)),
    prompt));

  wrap.append(el('h3', { class: 'demo-sub' }, 'The strategy it took'));
  wrap.append(el('p', { class: 'lede measure' }, run.strategy));

  wrap.append(el('h3', { class: 'demo-sub' }, 'What it called, in order'));
  wrap.append(callsTable(run));
  if (run.dropped) {
    wrap.append(el('p', { class: 'small muted' },
      `${run.dropped} further call${run.dropped === 1 ? '' : 's'} belonged to the operator's own `
      + 'assistant rather than to C6, and are not shown.'));
  }

  wrap.append(el('h3', { class: 'demo-sub' }, 'What it answered'));
  wrap.append(el('p', { class: 'answer-box' }, run.answer));

  if (run.surprises) {
    wrap.append(el('h3', { class: 'demo-sub' }, 'What went wrong, in its own words'));
    wrap.append(el('p', { class: 'surprise-box' }, run.surprises));
  }

  if (run.demo && DEMO_NAMES[run.demo]) {
    wrap.append(el('p', { class: 'small' },
      el('a', { href: `index.html#${run.demo}` }, `Press this one yourself in ${DEMO_NAMES[run.demo]} →`)));
  }
  return section;
}

async function load() {
  const host = document.getElementById('runs');
  let data;
  try {
    const res = await fetch(`docs/site/prompts.json${VERSION}`);
    if (!res.ok) throw new Error(`prompts.json came back ${res.status}`);
    data = await res.json();
  } catch (err) {
    host.innerHTML = '';
    host.append(el('section', {}, el('div', { class: 'wrap' },
      el('p', { class: 'fail-note' }, `The runs could not be loaded: ${err.message}`))));
    return;
  }
  host.innerHTML = '';
  data.runs.forEach((run, i) => host.append(runSection(run, i, data.runs.length)));
  track('prompt_runs_loaded', { runs: data.runs.length });
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

load();
