/**
 * The hero film: six stages of this lab's work, shown one at a time.
 *
 * The drawings are in `film.svg`, built by `bin/c6-sitefilm` from the library's own output: the
 * protein is a real structure's backbone, the plasmid is the layout engine's drawing of a real
 * plasmid, the transcript is what the annotator infers from it, the colonies are the ones the
 * plate tool found on a photograph, the box is the wells a characterization file reserves. This
 * file decides which stage is showing and what is said about it.
 *
 * NOTHING HERE DRAWS. A player that nudged a coordinate would be a second answer to "where is
 * this feature", which is the rule the views are built on (C11 § 7.7). It adds and removes
 * classes, and reads the captions off the frames.
 *
 * MOTION CARRIES THE MEANING. Three grammars, named on the frames by the builder. Before the
 * bench, geometry is BUILT: it constructs itself stroke by stroke, because a design is something
 * we are making. The bench is a hard cut, with no fade, because what happened there happened
 * outside this software. After it, geometry is OBSERVED: the colonies do not draw themselves into
 * existence, they already existed, so their outlines appear in place and the fluorescence call
 * lands as a second pass. The freezer is RECORDED: the grid is there from the first instant and
 * wells become reserved. Nothing on screen says "the bench". The way things move says it.
 *
 * IT ENDS. A loop says the work goes round for ever; the sequence is design, evidence, record,
 * and it should arrive somewhere, so the last stage holds and a replay control appears. The
 * stages are also buttons, because an animation a reader cannot stop is an animation that reads
 * for them. In a background tab it does not run, and a reader who has asked for less motion gets
 * the plasmid, the stage buttons, and no movement at all.
 */
const HOST = document.getElementById('film-host');
const CAP = document.getElementById('film-cap');

if (HOST) {
  const version = new URL(import.meta.url).search;
  const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frames = [];
  let dots = [];
  let at = 0;
  let timer = null;
  let done = false;

  const el = (name, attrs = {}, text) => {
    const n = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /** Put a stage on screen: the drawing, its caption, and where the same thing can be run. */
  function show(i, { draw = true } = {}) {
    at = i;
    frames.forEach((f, n) => {
      f.classList.toggle('is-on', n === i);
      if (n !== i) f.classList.remove('is-drawing');
    });
    dots.forEach((d, n) => {
      d.classList.toggle('is-current', n === i);
      d.setAttribute('aria-current', n === i ? 'step' : 'false');
    });
    const f = frames[i];
    const motion = f.dataset.motion || 'built';
    frames.forEach((g) => g.classList.remove('is-classified'));
    clearTimeout(second);
    if (draw) {
      // Taking the class off and putting it back is what restarts the stroke animation: without
      // the reflow between, the browser keeps the finished one and nothing draws a second time.
      f.classList.remove('is-drawing');
      void f.getBoundingClientRect();
      f.classList.add('is-drawing');
      // observed and recorded frames arrive in one pass, then say the second thing: which
      // colonies fluoresced, which wells are spoken for. The first pass is only what is there.
      if (motion !== 'built') second = setTimeout(() => f.classList.add('is-classified'), 760);
    } else {
      f.classList.add('is-drawn', 'is-classified');
    }
    CAP.innerHTML = '';
    const step = el('p', { class: 'film-step' },
      `${String(i + 1).padStart(2, '0')} / ${String(frames.length).padStart(2, '0')}`
      + `${f.dataset.stage ? ` \u00b7 ${f.dataset.stage}` : ''}`);
    CAP.append(step);
    const line = el('p', { class: 'film-title' });
    line.append(el('strong', {}, f.dataset.title || ''));
    if (f.dataset.sub) line.append(document.createTextNode(` · ${f.dataset.sub}`));
    CAP.append(line);
    const src = el('p', { class: 'film-source' }, f.dataset.source || '');
    if (f.dataset.demo) {
      src.append(document.createTextNode(' · '));
      const a = el('a', { href: f.dataset.demo }, 'run it yourself');
      src.append(a);
    }
    CAP.append(src);
  }

  const hold = (i) => Number(frames[i].dataset.hold) || 3000;
  let second = null;

  /* ------------------------------------------------------------------- the two real cuts */

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

  /** Run `fn(progress)` for `ms`, on frames, and resolve when it is done. */
  function over(ms, fn) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const beat = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        fn(ease(t));
        if (t < 1) requestAnimationFrame(beat); else resolve();
      };
      requestAnimationFrame(beat);
    });
  }

  /**
   * Leaving the parts frame for the plasmid: each glyph flies to the place on the map where its
   * feature actually is. The builder worked out where that is from the layout's own arc for that
   * feature; this only walks the numbers it was given.
   */
  function flyParts(from) {
    const parts = [...from.querySelectorAll('.part[data-fly]')];
    if (!parts.length) return Promise.resolve();
    const plan = parts.map((g) => ({ g, n: g.dataset.fly.split(' ').map(Number) }));
    return over(620, (t) => {
      for (const { g, n } of plan) {
        const [dx, dy, rot, scale, cx, cy] = n;
        const k = 1 + (scale - 1) * t;
        g.setAttribute('transform', `translate(${dx * t} ${dy * t}) `
          + `rotate(${rot * t} ${cx} ${cy}) `
          + `translate(${cx} ${cy}) scale(${k}) translate(${-cx} ${-cy})`);
        g.style.opacity = String(1 - t * 0.85);
      }
    }).then(() => {
      for (const { g } of plan) { g.removeAttribute('transform'); g.style.opacity = ''; }
    });
  }

  /**
   * Entering the freezer frame from the plate: the rim of the dish walks into the outline of the
   * box, point for point. Both outlines were sampled at the same count, in the same direction,
   * by the builder. The colonies do not move into wells: 30 reservations are not those 42
   * colonies, and an animation that put them there would say they were.
   */
  function morphOutline(to) {
    const path = to.querySelector('[data-morph-from]');
    if (!path) return Promise.resolve();
    const read = (d) => d.replace(/[MLZ]/g, ' ').trim().split(/\s+/)
      .map((p) => p.split(',').map(Number));
    const a = read(path.dataset.morphFrom);
    const b = read(path.getAttribute('d'));
    if (a.length !== b.length) return Promise.resolve();
    return over(560, (t) => {
      path.setAttribute('d', `M${a.map(([x, y], i) =>
        `${(x + (b[i][0] - x) * t).toFixed(1)},${(y + (b[i][1] - y) * t).toFixed(1)}`)
        .join(' L')} Z`);
    });
  }

  /**
   * The cut from one stage to the next. Two of the six are real cuts and the rest are dissolves,
   * which is deliberate: a cut that carries something across has to have something true to carry.
   */
  async function go(next) {
    const from = frames[at];
    const to = frames[next];
    if (from.id === 'fr-design' && to.id === 'fr-plasmid') await flyParts(from);
    // the bench: no dissolve. What happened there did not happen in this software.
    if (to.dataset.cut === 'hard') {
      HOST.classList.add('is-cut');
      requestAnimationFrame(() => requestAnimationFrame(() => HOST.classList.remove('is-cut')));
    }
    show(next);
    if (from.id === 'fr-colonies' && to.id === 'fr-box') await morphOutline(to);
  }

  function tick() {
    if (at >= frames.length - 1) { stop(); done = true; replay.hidden = false; return; }
    const next = at + 1;
    go(next).then(() => { if (!done) timer = setTimeout(tick, hold(at)); });
  }

  const play = () => { if (!quiet && !done && !timer) timer = setTimeout(tick, hold(at)); };
  const stop = () => { clearTimeout(timer); timer = null; };

  const replay = el('button', { type: 'button', class: 'film-replay', hidden: 'hidden' },
    'Play it again');
  replay.addEventListener('click', () => { done = false; replay.hidden = true; show(0); play(); });

  fetch(new URL(`film.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`film.svg: ${r.status}`))))
    .then((svg) => {
      HOST.innerHTML = svg;
      frames = [...HOST.querySelectorAll('.fr')];
      if (!frames.length) return;

      const bar = el('div', { class: 'film-stages', role: 'tablist',
        'aria-label': 'stages of the experiment' });
      frames.forEach((f, i) => {
        const d = el('button', { type: 'button', class: 'film-dot', role: 'tab',
          title: f.dataset.title || `stage ${i + 1}` });
        d.append(el('span', { class: 'sr-only' }, f.dataset.title || `stage ${i + 1}`));
          d.addEventListener('click', () => { stop(); done = true; replay.hidden = false; show(i); });
        bar.append(d);
        dots.push(d);
      });
      CAP.after(bar);
      bar.after(replay);

      if (quiet) { show(2, { draw: false }); done = true; replay.hidden = true; return; }
      show(0);
      play();
      document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
    })
    .catch(() => { HOST.closest('.film-stage')?.remove(); });
}
