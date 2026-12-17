/**
 * The tool pages: every area of C6, the commands that do a whole job, and every exported
 * function with a box to run it in.
 *
 * The page is drawn from `tools.json`, which `bin/c6-siteindex` generates out of `sharables/`.
 * Nothing about a function is written here: its description is its own JSDoc, its arguments are
 * the ones the generator read off its signature, and pressing Run builds the same call a reader
 * would write by hand and evaluates it in `worker.js` against this site's copy of `src/`. So the
 * page is a tutorial when the defaults are left alone and a tool when they are not.
 */
import { track } from './analytics.js';

const VERSION = new URL(import.meta.url).search;
const SITE = new URL('../../', import.meta.url).href;

/** A starting value for an argument, by what the argument is called. The demo, in other words. */
const DEFAULTS = [
  [/^(inseq|seq|sequence|dna|s|str|part|template)$/i, 'TCCCTATCAGTGATAGAGATTGACATCCCTATCAGTGATAGAGATACTGAGCAC'],
  [/^(enzyme|enzymename)$/i, 'BsaI'],
  [/^name$/i, 'EcoRI'],
  [/^(oligo|primer|fwd|forward)$/i, 'ccataAGATCTTCCCTATCAGTGATAGAG'],
  [/^(rev|reverse)$/i, 'catcaCTCGAGttaGGATCCGTGCTCAGTATCTCTATCAC'],
  [/^(temp|temperature|tm)$/i, '55'],
  [/^(well|wellname)$/i, 'A1'],
  [/^(box|boxname)$/i, 'TPcon6A'],
  [/^(n|i|index|length|count)$/i, '1'],
  [/^(iscircular|circular)$/i, 'true'],
  [/^(opts|cfg|spec|params)$/i, '{}'],
  [/^(id)$/i, 'pTP2'],
];

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v; else node.setAttribute(k, v);
  }
  for (const kid of kids) node.append(kid);
  return node;
};

function defaultFor(param) {
  if (param.object) return '{}';
  for (const [re, value] of DEFAULTS) if (re.test(param.name)) return value;
  return '';
}

/** A box's text as a JavaScript value: JSON when it parses as JSON, otherwise a string. */
function literal(text) {
  const trimmed = text.trim();
  if (!trimmed) return 'undefined';
  try { JSON.parse(trimmed); return trimmed; } catch { /* a bare word, a sequence, a name */ }
  return JSON.stringify(text);
}

function scriptFor(fn, values) {
  const args = values.map(literal);
  // An optional parameter left blank is left out of the call rather than passed as `undefined`,
  // so the function gets the default it declares.
  while (args.length && args[args.length - 1] === 'undefined'
    && fn.params[args.length - 1] && fn.params[args.length - 1].optional) args.pop();
  return `import { ${fn.fn} } from './${fn.module}';\n\n`
    + `const result = ${fn.fn}(${args.join(', ')});\nconsole.log(result);\n`;
}

function run(code, term, button) {
  term.textContent = '';
  button.disabled = true;
  const worker = new Worker(new URL(`./worker.js${VERSION}`, import.meta.url), { type: 'module' });
  const stop = () => { worker.terminate(); button.disabled = false; };
  const timer = setTimeout(() => { line(term, 'err', 'stopped after 20 seconds'); stop(); }, 20000);
  worker.onmessage = (event) => {
    const msg = event.data;
    if (msg.done) {
      if (!term.textContent) line(term, 'out', '(it returned nothing to print)');
      clearTimeout(timer); stop(); return;
    }
    line(term, msg.stream, msg.text);
  };
  worker.onerror = (event) => {
    line(term, 'err', event.message || 'the function could not be loaded');
    clearTimeout(timer); stop();
  };
  worker.postMessage({ code, base: SITE });
}

function line(term, stream, text) {
  const span = el('span', { class: stream === 'err' ? 'term-err' : 'term-out' });
  span.textContent = `${text}\n`;
  term.append(span);
  term.scrollTop = term.scrollHeight;
}

/** One function, folded away until somebody opens it. */
function functionRow(fn) {
  const row = el('div', { class: 'fn' });
  const head = el('button', { type: 'button', class: 'fn-head' },
    el('code', { class: 'fn-name' }, fn.fn),
    el('span', { class: 'fn-desc' }, fn.description || 'no description in its JSDoc'),
    el('code', { class: 'fn-mod' }, fn.module));
  row.append(head);

  const body = el('div', { class: 'fn-body', hidden: 'hidden' });
  row.append(body);
  let built = false;

  head.addEventListener('click', () => {
    const opening = body.hidden;
    body.hidden = !opening;
    row.classList.toggle('is-open', opening);
    if (!opening || built) return;
    built = true;
    build(fn, body);
    track('tool_opened', { fn: fn.id });
  });

  row.dataset.search = `${fn.fn} ${fn.id} ${fn.module} ${fn.description}`.toLowerCase();
  return row;
}

function build(fn, body) {
  if (!fn.runnable) {
    body.append(el('p', { class: 'small muted' },
      fn.command
        ? 'This one is not callable from a page: '
        : 'The generator could not read this one’s arguments off its signature, so the page '
          + 'cannot build the call. '),
      fn.command ? el('code', {}, fn.command) : '');
    return;
  }

  const fields = el('div', { class: 'fn-args' });
  const inputs = fn.params.map((param) => {
    const input = el('input', { type: 'text', value: defaultFor(param), spellcheck: 'false',
      'aria-label': param.optional ? `${param.name}, optional` : param.name });
    fields.append(el('label', {}, el('span', { class: 'arg-name' }, param.name,
      param.optional ? el('span', { class: 'arg-opt' }, 'optional') : ''), input));
    return input;
  });
  if (!fn.params.length) fields.append(el('p', { class: 'small muted' }, 'It takes no arguments.'));
  body.append(fields);

  const pre = el('pre', { class: 'fn-script' });
  const term = el('pre', { class: 'term' }, 'Press Run.');
  const runBtn = el('button', { type: 'button', class: 'btn-run' }, 'Run');
  const values = () => inputs.map((i) => i.value);
  const redraw = () => { pre.textContent = scriptFor(fn, values()); };
  for (const input of inputs) input.addEventListener('input', redraw);
  redraw();

  body.append(el('div', { class: 'fn-bar' },
    el('span', { class: 'small muted' }, 'the call this builds'), el('span', { class: 'spacer' }), runBtn));
  body.append(pre, term);

  runBtn.addEventListener('click', () => {
    // An empty box would be passed as `undefined`, and most of these functions answer that with
    // something confusing rather than an error. Say what is missing instead.
    //
    // ONLY THE ONES THAT ARE REQUIRED. A parameter written with a default, and an options bag,
    // are both things the caller may leave out, and demanding all of them left ninety five boxes
    // across the catalogue that had to be filled before anything would run at all.
    const missing = fn.params
      .filter((p, i) => !p.optional && !values()[i].trim()).map((p) => p.name);
    if (missing.length) {
      term.textContent = '';
      line(term, 'err', `give it a value for ${missing.join(' and ')}, then press Run`);
      return;
    }
    run(scriptFor(fn, values()), term, runBtn);
    track('tool_run', { fn: fn.id });
  });
}

function capabilityCard(cap) {
  const card = el('div', { class: 'cap' });
  card.append(el('div', { class: 'cap-head' },
    el('code', {}, cap.command || cap.id),
    cap.language === 'python' ? el('span', { class: 'chip-mark' }, 'python') : ''));
  card.append(el('p', { class: 'cap-desc' }, cap.description));
  if (cap.phrases.length) {
    const list = el('ul', { class: 'cap-phrases' });
    for (const phrase of cap.phrases) list.append(el('li', {}, `“${phrase}”`));
    card.append(el('p', { class: 'small muted' }, 'Things to say to an LLM pointed at the repo'), list);
  }
  card.dataset.search = `${cap.id} ${cap.command} ${cap.description} ${cap.phrases.join(' ')}`.toLowerCase();
  return card;
}

function areaSection(area, i) {
  const section = el('section', { id: area.id, class: i % 2 ? 'alt' : '' });
  const wrap = el('div', { class: 'wrap' });
  section.append(wrap);

  // A CAPABILITY IS NOT A COMMAND. These are the records at the top of `sharables/`, each one a
  // thing the toolkit can be asked for; the commands are the thirty files in `bin/`. Calling both
  // "commands" put two different counts under one word on two pages that link to each other.
  wrap.append(el('p', { class: 'kicker' }, `${area.capabilities.length} capabilit${
    area.capabilities.length === 1 ? 'y' : 'ies'} · ${area.functions.length} function${
    area.functions.length === 1 ? '' : 's'}`));
  const title = el('h2', { class: 'measure' }, area.title);
  wrap.append(title);
  wrap.append(el('p', { class: 'lede measure' }, area.blurb));
  if (area.demo) {
    wrap.append(el('p', { class: 'small' },
      el('a', { href: `index.html#${area.demo}` }, 'The demo for this area is on the front page →')));
  }

  if (area.capabilities.length) {
    const caps = el('div', { class: 'caps' });
    for (const cap of area.capabilities) caps.append(capabilityCard(cap));
    wrap.append(caps);
  }

  if (area.functions.length) {
    wrap.append(el('h3', { class: 'demo-sub', style: 'margin-top:1.6rem' }, 'The functions'));
    const list = el('div', { class: 'fns' });
    for (const fn of area.functions) list.append(functionRow(fn));
    wrap.append(list);
  }
  return section;
}

function wireSearch(index) {
  const box = document.getElementById('tool-search');
  const count = document.getElementById('tool-count');
  const total = index.areas.reduce((t, a) => t + a.functions.length, 0);
  const caps = index.areas.reduce((t, a) => t + a.capabilities.length, 0);
  const say = (n) => { count.textContent = n === null
    ? `${caps} commands and ${total} functions, in ${index.areas.length} areas`
    : `${n} match${n === 1 ? '' : 'es'}`; };
  say(null);

  box.addEventListener('input', () => {
    const q = box.value.trim().toLowerCase();
    if (!q) {
      for (const node of document.querySelectorAll('[data-search]')) node.hidden = false;
      for (const section of document.querySelectorAll('#tool-areas section')) section.hidden = false;
      say(null);
      return;
    }
    let hits = 0;
    for (const section of document.querySelectorAll('#tool-areas section')) {
      let shown = 0;
      for (const node of section.querySelectorAll('[data-search]')) {
        const match = node.dataset.search.includes(q);
        node.hidden = !match;
        if (match) { shown += 1; hits += 1; }
      }
      section.hidden = shown === 0;
    }
    say(hits);
  });
}

async function load() {
  const host = document.getElementById('tool-areas');
  let index;
  try {
    const res = await fetch(`docs/site/tools.json${VERSION}`);
    if (!res.ok) throw new Error(`tools.json came back ${res.status}`);
    index = await res.json();
  } catch (err) {
    host.innerHTML = '';
    host.append(el('section', {}, el('div', { class: 'wrap' },
      el('p', { class: 'fail-note' }, `The index could not be loaded: ${err.message}`))));
    return;
  }

  host.innerHTML = '';
  index.areas.forEach((area, i) => host.append(areaSection(area, i)));

  const nav = document.getElementById('area-nav');
  const first = nav.firstElementChild;
  for (const area of [...index.areas].reverse()) {
    // the first word of the title, except where the first word is not the subject: 'The rest'
    // put a nav item reading 'The' on the page, which names nothing
    const short = area.nav || area.title.split(' ')[0];
    nav.insertBefore(el('a', { href: `#${area.id}`, class: 'optional' }, short), first);
  }

  wireSearch(index);
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

load();
