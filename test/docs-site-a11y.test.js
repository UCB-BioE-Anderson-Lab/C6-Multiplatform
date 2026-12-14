/**
 * The accessibility decisions on the project pages, kept.
 *
 * WHY THIS EXISTS. The contrast ratios, the reflow at 320 px and the live regions were all
 * measured in a browser, and a measurement is not a guard: the next edit to the stylesheet or
 * to a page can undo any of them silently, exactly as the counts in prose went stale before
 * § docs-site-counts was written. What can be checked from the files is checked here.
 *
 * WHAT THIS CANNOT DO. It does not render anything, so it cannot measure a contrast ratio
 * against the element's real background, or the width of the document at 320 px. It checks the
 * things that are decisions rather than outcomes: that the structure is there, that the colours
 * that failed are gone, and that the film still ships a way to stop it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['index.html', 'tools.html', 'prompts.html'];
const css = read('docs/site/site.css');

/**
 * The layers `film.js` will stagger, per panel of the comic: the direct children of each `g.pn`,
 * less the sheet of paper and the clip path, which draw nothing of the picture.
 *
 * This counts depth, because a regular expression cannot. A panel's lettering and its data are
 * both `<text>`, and the ones inside the data group are not layers of the panel: panel 7 alone
 * holds twenty five of them, and counting those would make the beats look twenty five deep.
 */
function panelLayers(svg) {
  const panels = [];
  let depth = 0, at = null;
  for (const m of svg.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>/g)) {
    const [, close, tag, attrs, self] = m;
    if (close) { depth -= 1; if (at && depth < at.depth) at = null; continue; }
    const cls = /class="([^"]*)"/.exec(attrs)?.[1].split(/\s+/) || [];
    if (at && depth === at.depth
        && tag !== 'clipPath' && !cls.includes('pn-bg')) at.layers.push(tag);
    if (!self) {
      if (!at && tag === 'g' && cls.includes('pn')) {
        at = { depth: depth + 1, layers: [] };
        panels.push(at.layers);
      }
      depth += 1;
    }
  }
  return panels;
}

describe('the project pages, for a reader who is not using a mouse or a large screen', () => {
  // 2.4.1: every page opens with the same bar and the same hero.
  it.each(PAGES)('%s has a skip link to a landmark that exists', (page) => {
    const html = read(page);
    const m = /<a class="skip-link" href="#([\w-]+)"/.exec(html);
    expect(m, 'no skip link').toBeTruthy();
    expect(html).toContain(`<main id="${m[1]}">`);
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toContain('</main>');
  });

  // 1.4.3: these three were measured in a browser at 3.32, 2.35 and 1.17 to 1.
  it('no page or stylesheet still uses the colours that failed contrast', () => {
    for (const bad of ['#8b8d92', '#a7a9ad', '#767676']) {
      expect(css, `${bad} fails 4.5:1 as body text`).not.toContain(bad);
    }
    // .chip is white-on-blue hero furniture. The tool page reused it on paper.
    expect(read('docs/site/tools.js')).not.toMatch(/class: 'chip'/);
  });

  // 1.4.10: a long primer or path is one unbreakable word on a 320 px screen.
  it('long words may break, so the page itself never scrolls sideways', () => {
    expect(css).toMatch(/body\s*\{[^}]*overflow-wrap:\s*break-word/s);
  });

  // 2.5.8: the panel buttons were 26 by 4.
  it('the film panel buttons are at least 24 px high', () => {
    const rule = /\.film-dot\s*\{([^}]*)\}/.exec(css);
    expect(rule, 'no .film-dot rule').toBeTruthy();
    const h = /height:\s*(\d+)px/.exec(rule[1]);
    expect(Number(h && h[1])).toBeGreaterThanOrEqual(24);
  });

  // 2.2.2: it starts by itself and runs for about twenty five seconds.
  it('the film can be stopped, and does not claim to be a tab strip', () => {
    const film = read('docs/site/film.js');
    expect(film).toContain("class: 'film-pause'");
    expect(film, 'the pause control must be reachable and named')
      .toMatch(/aria-label[^\n]*Pause the film/);
    expect(film, 'role=tab promises arrow keys and a tabpanel').not.toContain("role: 'tab'");
    expect(film).not.toContain("role: 'tablist'");
  });

  // 2.3.3: the panel's layers come up a beat apart, which is motion inside an interaction.
  it('a reader who asked for less motion gets no staggered layers either', () => {
    const quiet = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(quiet, 'no reduced motion block').toBeTruthy();
    expect(quiet[1], 'the stagger must be switched off with the dissolve')
      .toMatch(/\.pn-step\s*\{[^}]*animation:\s*none/);
  });

  // 2.3.3 again: the wash the panel points with must go too, and it is a separate element.
  it('a reader who asked for less motion is not lit at either', () => {
    const quiet = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(quiet[1], 'the wash is motion, so it must be switched off with the rest')
      .toMatch(/\.fr-spot\s*\{[^}]*display:\s*none/);
  });

  // NOTHING MAY STILL BE HAPPENING WHEN THE PANEL TURNS. A panel is drawn in about half a second
  // and then spends the rest of its hold pointing: at the scientist, then at her hands on the
  // keys. A wash still coming up as the panel dissolves away is a panel talking over itself, and
  // a part that has not landed by then was never seen at all. Each panel is measured on its own
  // against its own hold, so a time moved in `beat-NN.parts.json` says here whether it still fits.
  it('every panel has finished what it is doing before it turns over', () => {
    const comic = read('docs/site/comic.svg');
    const step = /#film-host \.fr\.is-on \.pn-step \{([^}]*)\}/.exec(css);
    expect(step, 'no .pn-step rule').toBeTruthy();
    const dur = Number(/animation:[^;]*?(\d+)ms/.exec(step[1])[1]);
    const wash = Number(/#film-host \.fr-spot \{[^}]*transition:\s*opacity\s*(\d+)ms/s.exec(css)[1]);

    const panels = [...comic.matchAll(/<g class="pn" id="pn-(\d+)"[^>]*data-hold="(\d+)"/g)];
    expect(panels, 'no panels in comic.svg').toHaveLength(7);
    for (const [, id, hold] of panels) {
      const from = comic.indexOf(`<g class="pn" id="pn-${id}"`);
      const next = comic.indexOf('<g class="pn" id="pn-', from + 1);
      const body = comic.slice(from, next < 0 ? undefined : next);
      const times = [...body.matchAll(/data-at="(\d+)"/g)].map((m) => Number(m[1]));
      // a panel nobody has named is still drawn, by its layers, which film.js spaces by 45 ms
      const drawn = (times.length ? Math.max(...times)
        : (panelLayers(body)[0].length - 1) * 45) + dur;
      const plan = JSON.parse((/data-accents="([^"]*)"/.exec(body) || [, '[]'])[1]
        .replace(/&quot;/g, '"'));
      const said = plan.reduce((t, a) => Math.max(t, a.at + a.for + wash), 0);
      expect(Math.max(drawn, said),
        `panel ${id} is still going when its ${hold}ms hold runs out`)
        .toBeLessThanOrEqual(Number(hold) - 200);
    }
  });

  // 4.1.3: pressing a button rewrote a panel of tables and said nothing.
  it('each demo has one live region, and the summary line writes to it', () => {
    expect(read('docs/site/app.js')).toMatch(/role',\s*'status'/);
    expect(read('docs/site/demos/_ui.js')).toContain('demo-live');
  });

  // 2.5.8 again: a zoom control labelled with a bare + or minus sign is as wide as the sign.
  it('the image viewer\'s buttons are at least 24 px either way', () => {
    for (const sel of [/\.chip-btn\s*\{([^}]*)\}/, /\.viewer-tools \.btn-quiet\s*\{([^}]*)\}/]) {
      const rule = sel.exec(css);
      expect(rule, `no rule matching ${sel}`).toBeTruthy();
      const h = /min-height:\s*(\d+)px/.exec(rule[1]);
      expect(Number(h && h[1]), `${sel} sets no usable min-height`).toBeGreaterThanOrEqual(24);
    }
    const w = /min-width:\s*(\d+)px/.exec(/\.viewer-tools \.btn-quiet\s*\{([^}]*)\}/.exec(css)[1]);
    expect(Number(w && w[1])).toBeGreaterThanOrEqual(24);
  });

  // 2.1.1 and 4.1.2: zoom and pan are a mouse idiom, and the pictures are the point of the
  // section, so the same moves have to be on the keyboard and the state has to be announced.
  it('the image viewer can be worked without a mouse, and says what it did', () => {
    const js = read('docs/site/images.js');
    expect(js, 'the picture frame must be focusable').toMatch(/tabindex:\s*'0'/);
    expect(js, 'no arrow key panning').toContain('ArrowLeft');
    expect(js, 'the overlay button must report whether it is on').toMatch(/aria-pressed/);
    expect(js, 'no live region').toMatch(/role:\s*'status'/);
    expect(js, 'the frame stands for the picture, so it needs a name').toMatch(/aria-label/);
  });
});
