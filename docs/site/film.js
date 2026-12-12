/**
 * The hero film: six frames of one experiment, shown one at a time.
 *
 * The frames are in `film.svg`, built by `bin/c6-sitefilm` out of this repository's own output:
 * the plasmid is laid out by the library, the transcript is what the annotator infers, the
 * colonies are the ones the Python tool found on a real plate, at their real coordinates. This
 * file only decides which frame is showing and reads its caption off it.
 *
 * NOTHING HERE DRAWS. A player that nudged a coordinate would be a second answer to "where is
 * this feature", which is the rule the views are built on (C11 § 7.7). It adds and removes one
 * class.
 *
 * It is also the one thing on the page that moves by itself, so: it stops while the tab is in the
 * background, it stops when the reader has asked for less motion, and a click steps it forward by
 * hand. On a reader who prefers reduced motion the film still appears, on its first frame, with
 * the caption and the frame list below it; it simply does not advance on its own.
 */
const HOST = document.getElementById('film-host');
const CAP = document.querySelector('#film-cap span');
const HOLD = 3400;        // how long one frame stays up

if (HOST) {
  const version = new URL(import.meta.url).search;
  const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frames = [];
  let at = 0;
  let timer = null;

  const show = (i) => {
    frames.forEach((f, n) => f.classList.toggle('is-on', n === i));
    if (CAP) CAP.textContent = frames[i].dataset.caption || '';
    // Restarting the stroke animation means taking the class off and putting it back after a
    // frame, or the browser keeps the finished animation and nothing draws the second time round.
    frames[i].classList.remove('is-drawing');
    void frames[i].getBoundingClientRect();
    frames[i].classList.add('is-drawing');
  };

  const step = (by = 1) => { at = (at + by + frames.length) % frames.length; show(at); };

  const play = () => { if (!quiet && !timer) timer = setInterval(() => step(1), HOLD); };
  const pause = () => { clearInterval(timer); timer = null; };

  // Resolved against this module, not against the page, so the film loads wherever the page sits.
  fetch(new URL(`film.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`film.svg: ${r.status}`))))
    .then((svg) => {
      HOST.innerHTML = svg;
      frames = [...HOST.querySelectorAll('.fr')];
      if (!frames.length) return;
      show(0);
      play();
      document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));
      HOST.addEventListener('click', () => { pause(); step(1); });
      HOST.style.cursor = 'pointer';
      HOST.title = 'Click for the next frame';
    })
    .catch(() => { HOST.remove(); });     // no film is better than a broken box where one was
}
