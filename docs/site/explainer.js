/**
 * The hero comic: seven scenes of one job, from a request in words to a checked construct.
 *
 * The drawing and all its timing are in `explainer.svg`, built by `art/comic/build.py`; this file
 * only puts it on the page and gives the reader the means to stop it.
 *
 * IT LIVES IN A SHADOW ROOT. The comic's own stylesheet names its objects `.o`, `.k1_3` and
 * `.slide`; inside a shadow root those names cannot meet the page's, in either direction.
 *
 * A READER MUST BE ABLE TO STOP IT (WCAG 2.2.2). It runs for about a minute and loops, beside
 * text somebody is trying to read, so there is a Pause button, named and reachable from the
 * keyboard. It also stops by itself while it is scrolled out of view, so it is not spending a
 * reader's battery on a picture nobody is looking at. A reader who has asked for less motion
 * gets the first scene, still: that rule is in the SVG itself.
 */
const HOST = document.getElementById('film-host');
const CAP = document.getElementById('film-cap');

if (HOST) {
  const version = new URL(import.meta.url).search;
  const motionQ = window.matchMedia('(prefers-reduced-motion: reduce)');

  fetch(new URL(`explainer.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`explainer.svg: ${r.status}`))))
    .then((text) => {
      const root = HOST.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>:host{display:block}svg{display:block;width:100%;height:auto}'
        + 'svg.is-paused .o{animation-play-state:paused!important}</style>' + text;
      const svg = root.querySelector('svg');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', 'A comic in seven scenes: a scientist asks for amilGFP under a '
        + 'sucrose promoter; the parts are found; the construction is designed and simulated; it is '
        + 'built at the bench; the colonies on its plates are counted; and its biosafety is checked.');

      let paused = false;
      let away = false;
      const apply = () => svg.classList.toggle('is-paused', paused || away);

      const pause = document.createElement('button');
      pause.type = 'button';
      pause.className = 'film-pause';
      const sync = () => {
        pause.hidden = motionQ.matches;
        pause.textContent = paused ? 'Play' : 'Pause';
        pause.setAttribute('aria-label', paused ? 'Play the comic' : 'Pause the comic');
      };
      pause.addEventListener('click', () => { paused = !paused; apply(); sync(); });
      motionQ.addEventListener('change', sync);
      sync();
      if (CAP) CAP.append(pause);

      if ('IntersectionObserver' in window) {
        new IntersectionObserver(([e]) => { away = !e.isIntersecting; apply(); })
          .observe(HOST);
      }
    })
    .catch((err) => {
      // The hero is decoration on top of the page's text; a missing comic leaves the text.
      console.warn(err);
    });
}
