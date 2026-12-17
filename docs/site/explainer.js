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

      // THE NARRATION follows the picture. Each scene's line is on its slide in the SVG
      // (`data-narration`, written by art/comic/build.py); when each scene is on screen is read
      // off the comic's own keyframes, and the line is chosen from the animation's clock, so it
      // stops when the picture stops. Without motion there is one scene, and one line.
      const scenes = [...svg.querySelectorAll('g.slide')].map((g) => g.dataset.narration || '');
      const style = svg.querySelector('style').textContent;
      const ends = scenes.map((_, i) => {
        const m = style.match(new RegExp(`@keyframes k${i}_0\\{(.*?)\\}\\}`));
        const stops = m ? [...`${m[1]}}`.matchAll(/([\d.]+)%\{opacity:([01])\}/g)]
          .map((s) => [Number(s[1]), s[2]]) : [];
        const lastOn = stops.map((s) => s[1]).lastIndexOf('1');
        return lastOn >= 0 && stops[lastOn + 1] ? stops[lastOn + 1][0] : 100;
      });
      const step = document.createElement('p');
      step.className = 'film-step';
      const line = document.createElement('p');
      line.className = 'film-title';
      let shown = -1;
      const say = (i) => {
        if (i === shown) return;
        shown = i;
        step.textContent = `${String(i + 1).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')}`;
        line.textContent = scenes[i];
      };
      const clock = svg.getAnimations ? svg.getAnimations({ subtree: true })[0] : null;
      const tick = () => {
        if (!clock || motionQ.matches) { say(0); return; }
        const d = clock.effect.getTiming().duration;
        const pct = ((Number(clock.currentTime) || 0) % d) / d * 100;
        const i = ends.findIndex((e) => pct < e);
        say(i < 0 ? scenes.length - 1 : i);
      };
      tick();
      setInterval(tick, 200);
      if (CAP) CAP.append(step, line, pause);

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
