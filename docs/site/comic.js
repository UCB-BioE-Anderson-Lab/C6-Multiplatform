/**
 * The comic: twelve panels of one experiment, laid out on the page.
 *
 * `comic.svg` is one sheet, built by `bin/c6-sitecomic` from the traced artwork and the library's
 * own output. This file takes each panel out of that sheet, gives it its own frame at its own
 * size, and writes the caption under it from the data the builder put on the panel. The words are
 * never in the artwork: text baked into a drawing cannot be selected, searched or corrected, and
 * two of these panels had to be corrected, because the drawing names tubes the records do not.
 *
 * NOTHING HERE DRAWS. Six of the twelve carry real geometry (two maps, the primers on their
 * template, a simulated assembly, an annotation, 42 colony detections), and every one of those
 * says underneath where it came from, with a link to the demo that runs the same thing. A reader
 * cannot tell generated work from illustration by looking, so the page has to say which is which.
 */
const HOST = document.getElementById('comic-host');

if (HOST) {
  const version = new URL(import.meta.url).search;
  const NS = 'http://www.w3.org/2000/svg';

  const el = (name, attrs = {}, text) => {
    const n = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };

  fetch(new URL(`comic.svg${version}`, import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`comic.svg: ${r.status}`))))
    .then((text) => {
      const sheet = new DOMParser().parseFromString(text, 'image/svg+xml');
      const panels = [...sheet.querySelectorAll('g.pn')];
      if (!panels.length) throw new Error('comic.svg: no panels');

      // A clip path is referenced by id, and twelve panels moved into twelve documents would
      // otherwise all point at ids that no longer sit beside them.
      const defs = sheet.querySelectorAll('clipPath');

      panels.forEach((p, i) => {
        const w = Number(p.dataset.w), h = Number(p.dataset.h);
        const fig = el('figure', { class: 'cx-panel' });
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('class', 'comic');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', p.dataset.title || `panel ${i + 1}`);
        for (const d of defs) {
          if (p.contains(d) || p.querySelector(`#${d.id}`)) continue;
          svg.appendChild(d.cloneNode(true));
        }
        const g = p.cloneNode(true);
        g.removeAttribute('transform');                    // it was placed on the sheet; not here
        svg.appendChild(g);
        fig.append(svg);

        const cap = el('figcaption', { class: 'cx-cap' });
        cap.append(el('span', { class: 'cx-n' }, String(i + 1).padStart(2, '0')));
        cap.append(document.createTextNode(` ${p.dataset.title || ''}`));
        if (p.dataset.sub) cap.append(el('b', { class: 'cx-sub' }, p.dataset.sub));
        if (p.dataset.source) {
          const src = el('span', { class: 'cx-src' }, p.dataset.source);
          cap.append(src);
        }
        fig.append(cap);
        HOST.append(fig);
      });
    })
    .catch(() => { HOST.closest('section')?.remove(); });
}
