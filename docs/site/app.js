/**
 * The front page's wiring. The demos themselves are in `docs/site/demos/`, one file each, and
 * every one of them runs this repository's own source in the reader's browser: the imports are
 * the same files Node and the `bin/c6-*` commands load, served straight from the checkout by
 * GitHub Pages. Nothing reimplements C6 and there is no bundle to fall out of date. The one
 * exception is the plate demo, which draws a recorded run of a Python tool and says so on the
 * page, in its section and in its own source.
 *
 * NOTHING RUNS UNTIL SOMEBODY PRESSES A BUTTON. The page used to open with every demo already
 * simulated, which reads as a screenshot: a reader cannot tell a result that was computed from
 * one that was typed in. So each demo loads its own module on the first press and runs it then,
 * which also means a reader who only wants the plate section never downloads the simulator.
 *
 * C6's functions are pure, which is the only reason any of this works: no server, no database,
 * no key. The page hands text to a function and prints what comes back.
 */
import { track } from './analytics.js';
import { wireCode } from './runner.js';

// Every asset the page pulls carries the same ?v= as the page's own script tag, so a deploy
// never serves a new index.html against a ten minute old cached module. Set by index.html.
const VERSION = new URL(import.meta.url).search;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Demos another demo can hand work to, once they have been loaded. */
const live = new Map();
const loaded = new Map();

const ctx = {
  register(name, api) { live.set(name, api); },
  /** Draw a molecule in the viewer section, loading that demo first if nobody has pressed it. */
  async showDna(req) {
    const section = document.querySelector('[data-demo="dna"]');
    if (!section) return;
    if (!live.has('dna')) await start(section, { silent: true });
    live.get('dna').show(req);
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
};

/** Load a demo's module and wire it; gives back its run function. */
async function load(section) {
  const name = section.dataset.demo;
  if (!loaded.has(name)) {
    loaded.set(name, import(`./demos/${name}.js${VERSION}`).then((m) => m.init(section, ctx)));
  }
  return loaded.get(name);
}

/** The press: load the module if this is the first time, then run it. */
async function start(section, { silent = false } = {}) {
  const button = $('[data-run]', section);
  const was = button ? button.textContent : '';
  if (button) { button.disabled = true; button.textContent = 'Running…'; }
  try {
    const run = await load(section);
    if (!silent) await run();
  } catch (err) {
    const out = $('[data-out]', section) || section;
    out.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'fail-note';
    p.textContent = `This demo could not run: ${err.message}`;
    out.appendChild(p);
    throw err;
  } finally {
    if (button) { button.disabled = false; button.textContent = was; }
  }
}

function wireDemos() {
  for (const section of $$('[data-demo]')) {
    const button = $('[data-run]', section);
    if (!button) continue;
    button.addEventListener('click', () => {
      track('demo_run', { demo: section.dataset.demo });
      start(section).catch(() => {});
    });
  }
}

/** Copy buttons: the prompt beside each demo, and the ones in the LLM section. */
function wireCopy() {
  for (const btn of $$('.copy')) {
    btn.addEventListener('click', async () => {
      const block = btn.closest('.prompt');
      const pre = block && $('pre', block);
      if (!pre) return;
      const text = pre.textContent.trim();
      const was = btn.textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied';
      } catch {
        // The clipboard refused (an insecure origin, or a browser that asks). Select it instead.
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        btn.textContent = 'Select and copy';
      }
      track('prompt_copied', { prompt: block.dataset.prompt || 'unnamed' });
      setTimeout(() => { btn.textContent = was; }, 1600);
    });
  }
}

/** The prompt that belongs to a demo stays folded away until somebody asks for it. */
function wireDisclosures() {
  for (const btn of $$('[data-shows]')) {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.shows);
      if (!target) return;
      const opening = target.hidden;
      target.hidden = !opening;
      btn.textContent = opening ? (btn.dataset.hide || 'Hide the prompt')
        : (btn.dataset.show || 'A prompt for your LLM');
      if (opening) track('prompt_opened', { prompt: target.dataset.prompt || target.id });
    });
  }
}

wireDemos();
wireCopy();
wireDisclosures();
wireCode();
