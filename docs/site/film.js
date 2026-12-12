/**
 * The hero film: twelve panels of one experiment, shown one at a time.
 *
 * The panels are in `comic.svg`, built by `bin/c6-sitecomic`. Six of them are not drawings: the
 * two maps are the layout engine's drawing of real plasmids, the oligos are matched against the
 * real template, the assembly is what simCF produces, the annotation is what the annotator
 * recovers from the bases alone, and the colonies are the ones the plate tool found on a
 * photograph. The rest is artwork, because a person at a bench is not something this library
 * computes. This file decides which panel is showing and what is said about it.
 *
 * NOTHING HERE DRAWS. A player that nudged a coordinate would be a second answer to "where is
 * this feature", which is the rule the views are built on (C11 § 7.7). It adds and removes
 * classes, and reads the captions off the panels.
 *
 * THE CAPTION IS NOT IN THE PICTURE. Text baked into artwork cannot be selected, searched, read
 * aloud or corrected, and two of these panels had to be corrected: the drawing names tubes this
 * lab's records do not have. So the title, the figure and the line naming where the output came
 * from are HTML under the frame, and the six that carry real output link to the demo further down
 * the page that runs the same thing.
 *
 * MOTION STILL CARRIES THE MEANING. The panels dissolve into each other, except at the bench,
 * which arrives as a hard cut, with no fade, because what happens there happens outside this
 * software. The colonies are OBSERVED rather than built: the plate appears first and the
 * fluorescence call lands as a second pass, because those colonies already existed and only the
 * reading of them is ours.
 *
 * IT ENDS. A loop says the work goes round for ever; the sequence is question, design, evidence,
 * record, and it should arrive somewhere, so the last panel holds and a replay control appears.
 * The panels are also buttons, because an animation a reader cannot stop is an animation that
 * reads for them. In a background tab it does not run, and a reader who has asked for less motion
 * gets one panel, the buttons, and no movement at all.
 */
const HOST = document.getElementById('film-host');
const CAP = document.getElementById('film-cap');

if (HOST && CAP) {
  const version = new URL(import.meta.url).search;
  const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NS = 'http://www.w3.org/2000/svg';
  const frames = [];
  const dots = [];
  let at = 0;
  let timer = null;
  let second = null;
  let done = false;

  const el = (name, attrs = {}, text) => {
    const n = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /** Put a panel on screen: the picture, its caption, and where the same thing can be run. */
  function show(i, { still = false } = {}) {
    at = i;
    frames.forEach((f, n) => f.classList.toggle('is-on', n === i));
    dots.forEach((d, n) => {
      d.classList.toggle('is-current', n === i);
      d.setAttribute('aria-current', n === i ? 'step' : 'false');
    });
    const f = frames[i];
    clearTimeout(second);
    frames.forEach((g) => g.classList.remove('is-classified'));
    // An observed panel arrives in one pass, then says the second thing: which colonies
    // fluoresced. The first pass is only what was there on the plate.
    if (still || f.dataset.motion !== 'observed') f.classList.add('is-classified');
    else second = setTimeout(() => f.classList.add('is-classified'), 700);

    CAP.innerHTML = '';
    CAP.append(el('p', { class: 'film-step' },
      `${String(i + 1).padStart(2, '0')} / ${String(frames.length).padStart(2, '0')}`
      + `${f.dataset.stage ? ` · ${f.dataset.stage}` : ''}`));
    const line = el('p', { class: 'film-title' });
    line.append(el('strong', {}, f.dataset.title || ''));
    if (f.dataset.sub) line.append(document.createTextNode(` · ${f.dataset.sub}`));
    CAP.append(line);
    const src = el('p', { class: 'film-source' }, f.dataset.source || '');
    if (f.dataset.demo) {
      if (f.dataset.source) src.append(document.createTextNode(' · '));
      src.append(el('a', { href: f.dataset.demo }, 'run it yourself'));
    }
    CAP.append(src);
  }

  const hold = (i) => Number(frames[i].dataset.hold) || 2600;

  function go(next) {
    // the bench: no dissolve. What happens there does not happen in this software.
    if (frames[next].dataset.cut === 'hard') {
      HOST.classList.add('is-cut');
      requestAnimationFrame(() => requestAnimationFrame(() => HOST.classList.remove('is-cut')));
    }
    show(next);
  }

  function tick() {
    if (at >= frames.length - 1) { stop(); done = true; replay.hidden = false; return; }
    go(at + 1);
    timer = setTimeout(tick, hold(at));
  }

  const play = () => { if (!quiet && !done && !timer) timer = setTimeout(tick, hold(at)); };
  const stop = () => { clearTimeout(timer); timer = null; };

  const replay = el('button', { type: 'button', class: 'film-replay', hidden: 'hidden' },
    'Play it again');
  replay.addEventListener('click', () => { done = false; replay.hidden = true; show(0); play(); });

  fetch(new URL(`comic.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`comic.svg: ${r.status}`))))
    .then((text) => {
      const sheet = new DOMParser().parseFromString(text, 'image/svg+xml');
      const panels = [...sheet.querySelectorAll('g.pn')];
      if (!panels.length) throw new Error('comic.svg: no panels');
      // Each panel carries its own clip path inside itself, so the clone brings it along. Copying
      // the sheet's other clip paths in as well would put twelve elements with the same id in one
      // document, and `url(#hole-05)` resolves to the first of them, which belongs to another
      // frame: the data would be clipped away to nothing.

      for (const p of panels) {
        const w = Number(p.dataset.w), h = Number(p.dataset.h);
        const fr = el('div', { class: 'fr' });
        for (const k of ['title', 'sub', 'source', 'demo', 'stage', 'hold', 'motion', 'cut']) {
          if (p.dataset[k]) fr.dataset[k] = p.dataset[k];
        }
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('class', 'comic');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', p.dataset.title || '');
        const g = p.cloneNode(true);
        g.removeAttribute('transform');            // it was placed on the sheet, and not here
        svg.appendChild(g);
        fr.append(svg);
        HOST.append(fr);
        frames.push(fr);
      }

      const bar = el('div', { class: 'film-stages', role: 'tablist',
        'aria-label': 'panels of the experiment' });
      frames.forEach((f, i) => {
        const d = el('button', { type: 'button', class: 'film-dot', role: 'tab',
          title: f.dataset.title || `panel ${i + 1}` });
        d.append(el('span', { class: 'sr-only' }, f.dataset.title || `panel ${i + 1}`));
        d.addEventListener('click', () => { stop(); done = true; replay.hidden = false; show(i); });
        bar.append(d);
        dots.push(d);
      });
      CAP.after(bar);
      bar.after(replay);

      if (quiet) { show(2, { still: true }); done = true; return; }
      show(0);
      play();
      document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
    })
    .catch(() => { HOST.closest('.film-stage')?.remove(); });
}
