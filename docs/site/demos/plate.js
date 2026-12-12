/**
 * Demo: a photograph of a petri dish, read.
 *
 * THIS ONE DEMO DOES NOT RUN C6 IN THE BROWSER, AND THE PAGE SAYS SO. `bin/plate/` is numpy and
 * PIL working on pixels; there is no browser build of it and a reimplementation in JavaScript
 * would be a second answer to "how many colonies are on this plate", which is the one thing this
 * toolkit is built to avoid. So the detections below are a real run, made by
 * `docs/site/examples/make-plate-example.py` from photos and a preset that are both in this
 * repository, and the page draws that run.
 *
 * WHAT THE PAGE DOES COMPUTE is the call on each colony. `platekit.classify` names a colony green
 * at fluorescence z >= HI, white below LO, and intermediate between, and the two sliders re-apply
 * exactly that rule to each colony's recorded z. That is the dial the tuning loop turns, so
 * turning it here is the demonstration: the number is the algorithm's, and the algorithm is
 * somebody's settings, written down.
 */
import { $, el, badge, fail, fetchJson, tick } from './_ui.js';

const DATA = 'docs/site/examples/plate-tlib3u.json';

const RING = {
  green: '#2fb344',
  intermediate: '#a99011',
  white: '#c0398a',
  unresolved: '#ba3a13',
};

const SAYS = {
  green: 'glows under blue light',
  intermediate: 'glows weakly',
  white: 'does not glow',
  unresolved: 'not counted: irregular or oversized (glare, ink, condensation or contamination)',
};

/** The rule in `platekit.classify`, applied to one colony's recorded fluorescence. */
function phenotype(colony, HI, LO) {
  if (colony.phenotype === 'unresolved') return 'unresolved';   // shape, not fluorescence
  if (colony.fluorescence_z >= HI) return 'green';
  return colony.fluorescence_z < LO ? 'white' : 'intermediate';
}

export function init(root) {
  const host = $('#plate-host', root);
  const out = $('#plate-out', root);
  const hiIn = $('#plate-hi', root);
  const loIn = $('#plate-lo', root);
  let data = null;
  let drawn = false;

  function counts(HI, LO) {
    const c = { green: 0, intermediate: 0, white: 0, unresolved: 0 };
    for (const col of data.colonies) c[phenotype(col, HI, LO)] += 1;
    return c;
  }

  function report(HI, LO) {
    const c = counts(HI, LO);
    out.innerHTML = '';
    badge(out, 'ok', 'counted', `${c.green + c.intermediate + c.white} colonies on the plate`);
    const list = el('ul', { class: 'key' });
    for (const k of ['green', 'intermediate', 'white', 'unresolved']) {
      const li = el('li');
      li.appendChild(el('span', { class: 'key-dot', style: `border-color:${RING[k]}` }));
      li.appendChild(el('strong', {}, `${c[k]} ${k}`));
      li.appendChild(el('span', { class: 'muted' }, ` · ${SAYS[k]}`));
      list.appendChild(li);
    }
    out.appendChild(list);
    out.appendChild(el('p', { class: 'small muted' }, data.quality_line.replace(/^-\s*/, '')));
    out.appendChild(el('p', { class: 'small muted' },
      `Preset ${data.preset} (${data.preset_file}), toolkit at commit ${data.commit.slice(0, 7)}. `
      + `Its own thresholds are HI ${data.thresholds.HI}, LO ${data.thresholds.LO}.`));
  }

  /** Rings, drawn one at a time so the count climbs while you watch. */
  async function rings(HI, LO, animate) {
    const svg = $('svg', host);
    if (!svg) return;
    [...svg.querySelectorAll('circle')].forEach((n) => n.remove());
    const running = $('#plate-running', root);
    let n = 0;
    for (const col of data.colonies) {
      const kind = phenotype(col, HI, LO);
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', col.blue_x);
      c.setAttribute('cy', col.blue_y);
      c.setAttribute('r', Math.max(col.radius * 1.6, 7));
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', RING[kind]);
      c.setAttribute('stroke-width', 2.5);
      if (col.blue_only) c.setAttribute('stroke-dasharray', '4 3');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = `${kind} · fluorescence z ${col.fluorescence_z} · roundness ${col.roundness}`;
      c.appendChild(title);
      svg.appendChild(c);
      if (kind !== 'unresolved') n += 1;
      if (animate) {
        running.textContent = `${n}`;
        if (data.colonies.length < 200) await tick(28);
      }
    }
    running.textContent = `${n}`;
  }

  async function redraw(animate = false) {
    const HI = Number(hiIn.value);
    const LO = Number(loIn.value);
    $('#plate-hi-val', root).textContent = HI.toFixed(1);
    $('#plate-lo-val', root).textContent = LO.toFixed(1);
    await rings(HI, LO, animate);
    report(HI, LO);
  }

  for (const input of [hiIn, loIn]) {
    input.addEventListener('input', () => { if (drawn) redraw(false); });
  }

  return async function run() {
    out.innerHTML = '';
    out.appendChild(el('p', { class: 'out out-pending' }, 'Loading the photograph and the run…'));
    try {
      if (!data) {
        data = await fetchJson(DATA);
        hiIn.value = data.thresholds.HI;
        loIn.value = data.thresholds.LO;
      }
      const [w, h] = data.work_size[data.photos.blue];
      host.innerHTML = '';
      const fig = el('div', { class: 'plate-fig' });
      fig.innerHTML = `<svg viewBox="0 0 ${w} ${h}" class="plate-svg">`
        + `<image href="${data.photos.blue}" x="0" y="0" width="${w}" height="${h}"></image></svg>`;
      host.appendChild(fig);
      $('#plate-controls', root).hidden = false;
      drawn = true;
      await redraw(true);
    } catch (err) {
      fail(out, err.message);
    }
  };
}
