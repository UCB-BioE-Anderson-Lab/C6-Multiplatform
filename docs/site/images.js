/**
 * The image analysis figures: pick one, zoom into it, switch the overlay on and off.
 *
 * Unlike the demos further up the page, nothing here computes anything. The plate and gel tools
 * are Python working on pixels and there is no browser build of them, so what this draws is a set
 * of real runs recorded by `docs/site/examples/make-image-examples.py` into
 * `docs/site/images.json`. Every picture in it came out of a tool in this repository.
 *
 * Each figure has one or two layers. Two means the plain photograph and the tool's overlay, the
 * same size, pixel for pixel, so the overlay can be switched off and what is underneath is the
 * untouched photo. The key is data rather than part of the picture, for the same reason.
 *
 * Zoom is a translate and a scale on the layer stack, kept so that the point you clicked stays
 * under the cursor and the picture never pulls away from the edge of its frame. Everything the
 * mouse can do, a button or a key can do too: the stage takes focus, the arrow keys pan, plus and
 * minus zoom, and the state is announced in a live region.
 */
import { track } from './analytics.js';

const VERSION = new URL(import.meta.url).search;
const DATA = `docs/site/images.json${VERSION}`;
const MAX = 8;

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) if (kid !== null && kid !== undefined) node.append(kid);
  return node;
};

export function init(root) {
  const host = root.querySelector('#imageviewer');
  if (!host) return;
  host.textContent = '';
  host.append(el('p', { class: 'out out-pending' }, 'Loading the runs…'));

  fetch(DATA).then((r) => {
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return r.json();
  }).then((doc) => build(host, doc)).catch((err) => {
    host.textContent = '';
    host.append(el('p', { class: 'out out-bad' },
      `The recorded runs could not be loaded (${err.message}). The picture below is the same run.`));
  });
}

function build(host, doc) {
  const figures = doc.figures || [];
  if (!figures.length) return;

  // ---- the chooser -------------------------------------------------------------------------
  const tabs = el('div', { class: 'viewer-pick', role: 'group', 'aria-label': 'which picture' });
  const stage = el('div', { class: 'viewer-stage', tabindex: '0', role: 'img' });
  const zoomer = el('div', { class: 'viewer-zoom' });
  const base = el('img', { class: 'viewer-layer', alt: '', decoding: 'async' });
  const over = el('img', { class: 'viewer-layer viewer-over', alt: '', decoding: 'async' });
  zoomer.append(base, over);
  stage.append(zoomer);

  const overlayBtn = el('button', { type: 'button', class: 'btn-quiet', 'aria-pressed': 'false' },
    'Show what the tools found');
  const inBtn = el('button', { type: 'button', class: 'btn-quiet', 'aria-label': 'Zoom in' }, '+');
  const outBtn = el('button', { type: 'button', class: 'btn-quiet', 'aria-label': 'Zoom out' }, '−');
  const fitBtn = el('button', { type: 'button', class: 'btn-quiet' }, 'Fit');
  const tools = el('div', { class: 'viewer-tools' },
    overlayBtn, el('span', { class: 'spacer' }), inBtn, outBtn, fitBtn);

  const note = el('figcaption', { class: 'viewer-note measure' });
  const keyList = el('ul', { class: 'viewer-key' });
  const counts = el('p', { class: 'viewer-counts' });
  const facts = el('dl', { class: 'viewer-facts' });
  const live = el('p', { class: 'viewer-live sr-only', role: 'status' });

  host.textContent = '';
  host.append(tabs, el('figure', { class: 'viewer' }, stage, tools, note, counts, keyList, facts), live);

  // ---- state -------------------------------------------------------------------------------
  let fig = figures[0];
  let showOver = false;
  let z = 1, px = 0, py = 0;

  const stageW = () => stage.clientWidth;
  const stageH = () => stage.clientHeight;

  function clamp() {
    const w = stageW() * z, h = stageH() * z;
    px = Math.min(0, Math.max(stageW() - w, px));
    py = Math.min(0, Math.max(stageH() - h, py));
    if (z <= 1) { px = 0; py = 0; }
  }

  function paint() {
    clamp();
    zoomer.style.transform = `translate(${px}px, ${py}px) scale(${z})`;
    stage.classList.toggle('is-zoomed', z > 1);
    outBtn.disabled = z <= 1;
    fitBtn.disabled = z <= 1;
    inBtn.disabled = z >= MAX;
  }

  function zoomAt(factor, cx, cy) {
    const next = Math.min(MAX, Math.max(1, z * factor));
    if (next === z) return;
    const u = (cx - px) / (stageW() * z);
    const v = (cy - py) / (stageH() * z);
    z = next;
    px = cx - u * stageW() * z;
    py = cy - v * stageH() * z;
    paint();
    say(`zoom ${z.toFixed(1)} times`);
  }

  let said;
  function say(what) {
    clearTimeout(said);
    said = setTimeout(() => { live.textContent = what; }, 200);
  }

  function show(next) {
    fig = next;
    z = 1; px = 0; py = 0;
    const layers = fig.layers;
    base.src = layers[0].src;
    base.alt = layers[0].alt || '';
    stage.setAttribute('aria-label', `${fig.title}. ${layers[0].alt || ''}`);
    stage.style.setProperty('--ar', String(layers[0].w / layers[0].h));
    stage.style.setProperty('--nat', `${layers[0].w}px`);
    const pair = layers.length > 1;
    overlayBtn.hidden = !pair;
    if (pair) {
      over.src = layers[1].src;
      over.alt = '';
    } else {
      over.removeAttribute('src');
    }
    showOver = false;
    overlayBtn.setAttribute('aria-pressed', 'false');
    overlayBtn.textContent = pair ? `Show ${layers[1].label}` : '';
    over.hidden = true;

    note.textContent = fig.note || '';

    keyList.textContent = '';
    keyList.hidden = !(pair && fig.key && fig.key.length);
    for (const k of fig.key || []) {
      keyList.append(el('li', {},
        el('span', { class: 'viewer-swatch', style: `border-color:${k.colour}` }), k.text));
    }

    counts.textContent = '';
    counts.hidden = !fig.counts;
    if (fig.counts) {
      const said_ = Object.entries(fig.counts).filter(([, n]) => n)
        .map(([k, n]) => `${n} ${k}`).join(', ');
      counts.append(el('strong', {}, said_));
      if (fig.quality) counts.append(el('span', { class: 'small muted' }, ` · ${fig.quality}`));
    }

    facts.textContent = '';
    for (const [label, value] of fig.facts || []) {
      facts.append(el('dt', {}, label), el('dd', {}, el('code', {}, value)));
    }

    for (const b of tabs.children) {
      b.setAttribute('aria-pressed', String(b.dataset.id === fig.id));
    }
    paint();
    track('image_figure', { figure: fig.id });
  }

  for (const f of figures) {
    const b = el('button', { type: 'button', class: 'chip-btn', 'aria-pressed': 'false' }, f.title);
    b.dataset.id = f.id;
    b.addEventListener('click', () => show(f));
    tabs.append(b);
  }

  overlayBtn.addEventListener('click', () => {
    showOver = !showOver;
    over.hidden = !showOver;
    overlayBtn.setAttribute('aria-pressed', String(showOver));
    const label = fig.layers[1].label;
    overlayBtn.textContent = showOver ? `Hide ${label}` : `Show ${label}`;
    live.textContent = showOver ? `${label}, shown` : 'the photograph on its own';
  });

  const mid = (f) => zoomAt(f, stageW() / 2, stageH() / 2);
  inBtn.addEventListener('click', () => mid(2));
  outBtn.addEventListener('click', () => mid(0.5));
  fitBtn.addEventListener('click', () => { z = 1; px = 0; py = 0; paint(); say('fitted'); });

  // ---- mouse: click to zoom in, drag to pan --------------------------------------------------
  let drag = null, moved = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (z <= 1) return;
    drag = { x: e.clientX, y: e.clientY };
    moved = 0;
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    px += e.clientX - drag.x;
    py += e.clientY - drag.y;
    moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
    paint();
  });
  const stop = (e) => {
    if (!drag) return;
    drag = null;
    if (stage.hasPointerCapture?.(e.pointerId)) stage.releasePointerCapture(e.pointerId);
  };
  stage.addEventListener('pointerup', stop);
  stage.addEventListener('pointercancel', stop);
  stage.addEventListener('click', (e) => {
    if (moved > 6) { moved = 0; return; }
    const r = stage.getBoundingClientRect();
    zoomAt(z >= MAX ? 1 / MAX : 2, e.clientX - r.left, e.clientY - r.top);
  });

  // ---- keyboard ------------------------------------------------------------------------------
  stage.addEventListener('keydown', (e) => {
    const step = 60;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key] && z > 1) {
      px += moves[e.key][0];
      py += moves[e.key][1];
      paint();
      e.preventDefault();
    } else if (e.key === '+' || e.key === '=') { mid(2); e.preventDefault(); }
    else if (e.key === '-') { mid(0.5); e.preventDefault(); }
    else if (e.key === '0' || e.key === 'Escape') { z = 1; px = 0; py = 0; paint(); say('fitted'); }
  });

  window.addEventListener('resize', paint);
  show(figures[0]);
}

// This is an entry script, not one of app.js's lazily loaded demos: the section is pictures of
// runs, so it has nothing to wire into the demo machinery.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => init(document));
} else {
  init(document);
}
