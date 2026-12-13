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

  // 4.1.3: pressing a button rewrote a panel of tables and said nothing.
  it('each demo has one live region, and the summary line writes to it', () => {
    expect(read('docs/site/app.js')).toMatch(/role',\s*'status'/);
    expect(read('docs/site/demos/_ui.js')).toContain('demo-live');
  });
});
