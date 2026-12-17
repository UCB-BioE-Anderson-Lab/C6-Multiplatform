/**
 * The front page's wiring. The demos themselves are in `docs/site/demos/`, one file each, and
 * every one of them runs this repository's own source in the reader's browser: the imports are
 * the same files Node and the `bin/c6-*` commands load, served straight from the checkout by
 * GitHub Pages. Nothing reimplements C6 and there is no bundle to fall out of date. The plate and
 * gel tools are Python working on pixels and have no demo here at all: the image analysis section
 * near the foot of the page shows recorded runs of them, wired by `docs/site/images.js`.
 *
 * A DEMO RUNS WHEN IT IS SCROLLED TO, NOT BEFORE. For a long time nothing ran until a button was
 * pressed, because a page that opens with eight finished results reads as a screenshot: a reader
 * cannot tell a computed result from a typed one. A reviewer put the other half of it plainly:
 * eight empty output boxes do not show what the software does either. So a demo runs the moment
 * it comes into view, in front of the reader, with its strokes and counts arriving as they are
 * computed, and its button becomes "Run it again". A reader who never scrolls past the first
 * screen still downloads nothing.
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
const quiet = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    section.scrollIntoView({ behavior: quiet() ? 'auto' : 'smooth', block: 'start' });
  },
};

/** Load a demo's module and wire it; gives back its run function. */
async function load(section) {
  const name = section.dataset.demo;
  if (!loaded.has(name)) {
    loaded.set(name, import(`./demos/${name}.js${VERSION}`).then((m) => m.init(section, ctx))
      .catch((err) => { loaded.delete(name); throw err; }));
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
    if (button) {
      button.disabled = false;
      button.textContent = button.dataset.again && was !== button.dataset.again
        ? button.dataset.again : was;
    }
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
  watchDemos();
  watchRail();
}

/**
 * Run each demo once, when it is scrolled into view.
 *
 * The margin keeps it off the very edge of the screen: a demo that starts while it is one pixel
 * tall finishes before the reader sees anything move, which is the screenshot problem again. A
 * browser without IntersectionObserver gets the old behaviour, a button nobody has pressed yet.
 */
function watchDemos() {
  if (!('IntersectionObserver' in window)) return;
  const seen = new WeakSet();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting || seen.has(e.target)) continue;
      seen.add(e.target);
      io.unobserve(e.target);
      const button = $('[data-run]', e.target);
      track('demo_auto', { demo: e.target.dataset.demo });
      start(e.target)
        .then(() => { if (button) button.dataset.ran = '1'; })
        .catch(() => {});
    }
  }, { rootMargin: '-12% 0px -25% 0px', threshold: 0.01 });
  for (const section of $$('[data-demo]')) io.observe(section);
}

/**
 * The rail says which demo you are in. Its own observer, not the one above: that one fires once
 * per demo and then stops watching, which is right for running a demo and wrong for a marker
 * that has to keep up as the reader scrolls back.
 */
function watchRail() {
  const links = $$('.demo-rail a[href^="#"]');
  if (!links.length || !('IntersectionObserver' in window)) return;
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const link = byId.get(e.target.id);
      if (link) link.classList.toggle('is-here', e.isIntersecting);
    }
  }, { rootMargin: '-45% 0px -45% 0px' });
  for (const unit of $$('.demo-unit')) io.observe(unit);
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
    const target = document.getElementById(btn.dataset.shows);
    if (target) {
      btn.setAttribute('aria-controls', btn.dataset.shows);
      btn.setAttribute('aria-expanded', String(!target.hidden));
    }
    btn.addEventListener('click', () => {
      if (!target) return;
      const opening = target.hidden;
      target.hidden = !opening;
      btn.setAttribute('aria-expanded', String(opening));
      btn.textContent = opening ? (btn.dataset.hide || 'Hide the prompt')
        : (btn.dataset.show || 'A prompt for your LLM');
      if (opening) track('prompt_opened', { prompt: target.dataset.prompt || target.id });
    });
  }
}

/**
 * ONE PLACE PER DEMO WHERE A RESULT IS ANNOUNCED.
 *
 * Pressing Simulate rewrites a panel of tables, and a screen reader says nothing at all: the
 * result is a change in content, not a message anyone is told about (WCAG 4.1.3). Reading the
 * whole panel aloud on every press would be worse than silence, so each demo gets one empty
 * live region that exists from the start, and `badge()` in demos/_ui.js writes the one line the
 * demo already shows as its summary: "simulated, 2 products", "counted, 24 colonies".
 */
function wireStatus() {
  for (const section of $$('[data-demo]')) {
    if (section.querySelector('.demo-live')) continue;
    const live = document.createElement('p');
    live.className = 'demo-live sr-only';
    live.setAttribute('role', 'status');
    section.append(live);
  }
}

wireStatus();
wireDemos();
wireCopy();
wireDisclosures();
wireCode();
