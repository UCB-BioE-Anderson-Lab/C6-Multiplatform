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
 * the request to the file on disk, with nothing cutting across it. Inside the panel the scene
 * builds from the back forwards, each object arriving hot and cooling to its own colour, so the
 * brightest thing in the panel is always the thing that just landed. The spacing and the cooling
 * are a rhythm, not a beat: the setting tumbles in and settles, and then the panel waits before
 * it shows you what it is about.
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
  let done = false;
  let paused = false;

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
  const stop = () => { clearTimeout(timer); timer = null; };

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
    if (paused) stop(); else play();
    sync();
  });
  replay.addEventListener('click', () => {
    done = false; paused = false; show(0); play(); sync();
  });

  // A PANEL HOLDS WHILE IT IS BEING LOOKED AT. The gel, the plate and the sequence are real
  // data, and somebody reading one of them should not be hurried off it by a timer. Pointing at
  // the film, or tabbing into it, stops the clock; leaving starts it again. It is not the pause
  // button and it does not touch it: the button is a decision the reader made, this is not.
  let held = false;
  const linger = (on) => {
    if (on === held || done || paused || quiet) return;
    held = on;
    if (on) stop(); else play();
  };
  HOST.addEventListener('mouseenter', () => linger(true));
  HOST.addEventListener('mouseleave', () => linger(false));
  HOST.addEventListener('focusin', () => linger(true));
  HOST.addEventListener('focusout', (e) => {
    if (!HOST.contains(e.relatedTarget)) linger(false);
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
        for (const k of ['title', 'demo', 'stage', 'hold']) {
          if (p.dataset[k]) fr.dataset[k] = p.dataset[k];
        }
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('class', 'comic');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', p.dataset.title || '');
        const g = p.cloneNode(true);
        g.removeAttribute('transform');            // it was placed on the sheet, and not here
        // THE PANEL IS BUILT IN FRONT OF THE READER, one object of the scene at a time, from the
        // back of the room forwards: `bin/c6-sitecomic` takes a traced beat apart into her hands,
        // the mug, the plant, the keys, and marks each with the millisecond it arrives on and how
        // long it takes to cool to its colour. That order is the panel's argument, which is why
        // it is written down beside the drawing in `beat-NN.parts.json` and not here: panel 01
        // ends on the keyboard she is about to use, panel 02 on the words she typed.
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
            if (part.dataset.warm) part.style.setProperty('--warm', `${part.dataset.warm}ms`);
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
        fr.append(svg);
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
