/**
 * The hero film: seven panels of one job, shown one at a time.
 *
 * The panels are in `comic.svg`, built by `bin/c6-sitecomic`: seven scenes of one person doing
 * the work, traced line art, with output composited into three of them. The file she is writing
 * is on her screen, a real gel and a real plate out of this repository's test sets are inside the
 * phone she is holding, and the sequence over the junction is on the strip the sequencer hands
 * back. This file decides which panel is showing and what is said about it.
 *
 * NOTHING HERE DRAWS. A player that nudged a coordinate would be a second answer to "where is
 * this feature", which is the rule the views are built on (C11 § 7.7). It adds and removes
 * classes, and reads the captions off the panels.
 *
 * THE CAPTION IS NOT IN THE PICTURE. Text baked into artwork cannot be selected, searched, read
 * aloud or corrected, and the storyboard's own lettering named tubes this lab does not have. So
 * the caption is HTML under the frame: one line, and a link to the demo that runs the same thing.
 *
 * MOTION STILL CARRIES THE MEANING. The panels dissolve into each other: one job, carried from
 * the request to the file on disk, with nothing cutting across it. Inside that dissolve the
 * panel's own layers come up a beat apart, so it reads as drawn rather than switched on, and
 * the last of them lands with the dissolve: nobody waits for the picture.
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
  const motionQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  let quiet = motionQ.matches;
  const NS = 'http://www.w3.org/2000/svg';
  const frames = [];
  const dots = [];
  let at = 0;
  let timer = null;
  let spots = [];
  let done = false;
  let paused = false;
  const clearSpots = () => { spots.forEach(clearTimeout); spots = []; };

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
    CAP.innerHTML = '';
    CAP.append(el('p', { class: 'film-step' },
      `${String(i + 1).padStart(2, '0')} / ${String(frames.length).padStart(2, '0')}`
      + `${f.dataset.stage ? ` · ${f.dataset.stage}` : ''}`));
    // ONE LINE, and a link where the same thing can be run. The caption used to carry a title,
    // a subtitle of figures and a line naming the source file, which is three sentences under a
    // picture that is already showing the figures.
    const line = el('p', { class: 'film-title' }, f.dataset.title || '');
    if (f.dataset.demo) {
      line.append(document.createTextNode(' '));
      line.append(el('a', { href: f.dataset.demo }, 'Run it'));
    }
    CAP.append(line);
    narrate(f);
  }

  // WHAT THE PANEL DOES ONCE IT IS DRAWN. The drawing is up in half a second and the panel is on
  // screen for two and a half, so the rest of the hold is the narration: the panel says this is
  // the scientist, pauses, then says this is her reaching the keys, and only then turns over.
  // The plan is the artwork's, carried on the panel as `data-accents` from `beat-NN.parts.json`.
  //
  // IT IS A WASH OF PAPER AND NOT A DIMMING OF THE REST. The panel is built as a silhouette with
  // its holes painted back in paper, so fading everything but the subject would take the paper
  // down with it and the black underneath would come through: her face would go grey. A wash the
  // colour of the sheet, laid over everything and cut away around the subject, carries the same
  // meaning and cannot muddy a drawing it is painted on top of.
  //
  // THESE ARE THE ONLY TIMERS BESIDES THE ONE THAT TURNS THE PANEL, and `stop` clears them, so a
  // reader who presses Pause is not lit at from the panel they stopped on.
  function narrate(f) {
    clearSpots();
    const spot = f.querySelector('.fr-spot');
    if (!spot) return;
    spot.classList.remove('is-on');
    if (quiet || paused) return;
    for (const a of JSON.parse(f.dataset.accents || '[]')) {
      spots.push(setTimeout(() => aim(f, spot, a.on), a.at));
      spots.push(setTimeout(() => spot.classList.remove('is-on'), a.at + a.for));
    }
  }

  /** Open the wash around the named parts, in the panel's own coordinates. */
  function aim(f, spot, names) {
    const svg = f.querySelector('svg.comic');
    const box = svg && svg.viewBox.baseVal;
    if (!box) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const name of names) {
      const g = f.querySelector(`[data-part="${name}"]`);
      if (!g) continue;
      const b = g.getBBox();
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
    }
    if (!(x1 > x0)) return;
    const pc = (v, of_) => `${(100 * v / of_).toFixed(1)}%`;
    spot.style.setProperty('--cx', pc((x0 + x1) / 2, box.width));
    spot.style.setProperty('--cy', pc((y0 + y1) / 2, box.height));
    // the clear middle covers the subject, and the wash reaches full strength a little beyond it
    spot.style.setProperty('--rx', pc((x1 - x0) * 0.78, box.width));
    spot.style.setProperty('--ry', pc((y1 - y0) * 0.78, box.height));
    spot.classList.add('is-on');
  }

  const hold = (i) => Number(frames[i].dataset.hold) || 2600;

  // Every change is a dissolve: one job, carried from the request to the bench and back.
  const go = (next) => show(next);

  function tick() {
    if (at >= frames.length - 1) { stop(); done = true; replay.hidden = false; return; }
    go(at + 1);
    timer = setTimeout(tick, hold(at));
  }

  const play = () => {
    if (!quiet && !done && !paused && !timer) timer = setTimeout(tick, hold(at));
  };
  const stop = () => { clearTimeout(timer); timer = null; clearSpots(); };

  // A READER MUST BE ABLE TO STOP IT. The film starts itself and runs for about twenty five
  // seconds beside text somebody is trying to read, which is exactly what WCAG 2.2.2 is about.
  // Pressing a panel's button stopped it before, but nothing said so and nothing offered it: the
  // control has to be there, named, and reachable from the keyboard.
  const pause = el('button', { type: 'button', class: 'film-pause' }, 'Pause');
  const replay = el('button', { type: 'button', class: 'film-replay', hidden: 'hidden' },
    'Play it again');

  function sync() {
    pause.hidden = done || quiet;
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-label', paused ? 'Play the film' : 'Pause the film');
    replay.hidden = !done || quiet;
  }

  pause.addEventListener('click', () => {
    paused = !paused;
    if (paused) {
      stop();
      frames[at].querySelector('.fr-spot')?.classList.remove('is-on');
    } else {
      play();
      narrate(frames[at]);
    }
    sync();
  });
  replay.addEventListener('click', () => {
    done = false; paused = false; show(0); play(); sync();
  });

  // Asking for less motion part way through is answered, not only on the way in.
  motionQ.addEventListener('change', (e) => {
    quiet = e.matches;
    if (quiet) { stop(); done = true; }
    sync();
  });

  fetch(new URL(`comic.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`comic.svg: ${r.status}`))))
    .then((text) => {
      const sheet = new DOMParser().parseFromString(text, 'image/svg+xml');
      const panels = [...sheet.querySelectorAll('g.pn')];
      if (!panels.length) throw new Error('comic.svg: no panels');
      // Each panel carries its own clip path inside itself, so the clone brings it along. Copying
      // the sheet's other clip paths in as well would put seven elements with the same id in one
      // document, and `url(#hole-05)` resolves to the first of them, which belongs to another
      // frame: the data would be clipped away to nothing.

      for (const p of panels) {
        const w = Number(p.dataset.w), h = Number(p.dataset.h);
        const fr = el('div', { class: 'fr' });
        for (const k of ['title', 'demo', 'stage', 'hold', 'accents']) {
          if (p.dataset[k]) fr.dataset[k] = p.dataset[k];
        }
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('class', 'comic');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', p.dataset.title || '');
        const g = p.cloneNode(true);
        g.removeAttribute('transform');            // it was placed on the sheet, and not here
        // THE PANEL IS DRAWN IN FRONT OF THE READER, a part of the scene at a time, and the parts
        // are named in the artwork: `bin/c6-sitecomic` takes a traced beat apart into her hands,
        // the mug, the plant, the keys, and marks each group with the beat it arrives on. The
        // order is the panel's argument, which is why it is written down beside the drawing in
        // `beat-NN.parts.json` and not here: panel 01 ends on her eye because she is the one
        // having the idea, and panel 02 ends on the three lines she typed.
        // A PANEL THAT HAS NOT BEEN TAKEN APART still comes up in order, by its drawing layers:
        // the line art, then the blue subject, then the vermillion, then the lettering. It is a
        // weaker version of the same idea and it costs nothing, so the film does not wait for
        // every panel to be named before any of them can be drawn.
        // THE DELAYS ARE SPENT IN CSS, in milliseconds off the artwork's own timeline. A timer
        // per part would be fifteen more timers racing the one that changes the panel, and they
        // would carry on after a reader pressed Pause.
        const parts = g.querySelectorAll('[data-at]');
        if (parts.length) {
          for (const part of parts) {
            part.classList.add('pn-step');
            part.style.setProperty('--at', `${part.dataset.at}ms`);
          }
        } else {
          let beat = 0;
          for (const layer of g.children) {
            if (layer.tagName.toLowerCase() === 'clippath') continue;
            if (layer.classList.contains('pn-bg')) continue;
            layer.classList.add('pn-step');
            layer.style.setProperty('--at', `${beat * 45}ms`);
            beat += 1;
          }
        }
        svg.appendChild(g);
        fr.append(svg, el('div', { class: 'fr-spot', 'aria-hidden': 'true' }));
        HOST.append(fr);
        frames.push(fr);
      }

      // A GROUP OF BUTTONS, NOT TABS. They carried role="tab" without a tabpanel, without
      // aria-selected and without the arrow keys that role promises, so a screen reader
      // announced a tab strip that behaves like nothing of the kind. They are what they look
      // like: seven buttons that go to a panel, with the current one marked.
      const bar = el('div', { class: 'film-stages', role: 'group',
        'aria-label': 'the seven panels' });
      frames.forEach((f, i) => {
        const d = el('button', { type: 'button', class: 'film-dot',
          title: f.dataset.title || `panel ${i + 1}` });
        d.append(el('span', { class: 'sr-only' }, f.dataset.title || `panel ${i + 1}`));
        d.addEventListener('click', () => { stop(); done = true; show(i); sync(); });
        bar.append(d);
        dots.push(d);
      });
      CAP.after(bar);
      const controls = el('div', { class: 'film-controls' });
      controls.append(pause, replay);
      bar.after(controls);

      if (quiet) { show(2, { still: true }); done = true; sync(); return; }
      show(0);
      sync();
      play();
      document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
    })
    .catch(() => { HOST.closest('.film-stage')?.remove(); });
}
