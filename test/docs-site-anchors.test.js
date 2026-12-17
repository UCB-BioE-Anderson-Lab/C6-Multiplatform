/**
 * EVERY ANCHOR THE SITE LINKS TO EXISTS, WHEREVER IT LIVES.
 *
 * The project page is being restructured around what a visitor came for (`docs/SITE-REDESIGN-PLAN.md`),
 * and a restructure is the change that quietly breaks a deep link: a section moves, its `id` goes
 * with it or does not, and the links that pointed at it still look like links. Nothing checked
 * that. `test/docs-site-guide.test.js` checks the guide's own links, in both directions, and
 * stops there.
 *
 * So this is the whole graph, and it is deliberately spelled as three different questions, because
 * the three kinds of destination are not stored the same way:
 *
 *   a plain `#id`            a static page holds the element
 *   `tools.html#id`          `tools.html` is drawn from `docs/site/tools.json`: the id is an AREA
 *   `prompts.html#id`        `prompts.html` is drawn from `docs/site/prompts.json`: the id is a RUN
 *
 * A test that only grepped the HTML would pass on `tools.html#simulation` whatever `tools.json`
 * said, which is the half of the graph most likely to rot: the areas are generated and the links
 * to them are typed by hand.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** Every `id="..."` a page defines. */
const idsIn = (file) => new Set([...read(file).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

/** Every href a page carries, with the file it was written in. */
const hrefsIn = (file) => [...read(file).matchAll(/href="([^"]+)"/g)].map((m) => ({ file, href: m[1] }));

const PAGES = ['index.html', 'tools.html', 'prompts.html', 'guide/dna.html'];
const LINKS = PAGES.flatMap(hrefsIn).filter(({ href }) => href.includes('#'));

const AREAS = new Set(JSON.parse(read('docs/site/tools.json')).areas.map((a) => a.id));
const RUNS = (() => {
  const d = JSON.parse(read('docs/site/prompts.json'));
  return new Set((d.runs || d).map((r) => r.id));
})();

/** `guide/dna.html` reaches the root with `../`; everything else is already relative to it. */
const resolve = (from, href) => path.posix.normalize(path.posix.join(path.posix.dirname(from), href));

describe('every anchor on the site resolves', () => {
  const inPage = LINKS.filter(({ href }) => href.startsWith('#'));
  it('has links to check at all', () => {
    expect(inPage.length, 'no in-page anchors found: the matcher is wrong, not the site').toBeGreaterThan(5);
  });

  for (const { file, href } of inPage) {
    it(`${file} ${href}`, () => {
      expect([...idsIn(file)], `${file} links to ${href} and holds no such id`).toContain(href.slice(1));
    });
  }

  const cross = LINKS.filter(({ href }) => !href.startsWith('#') && !href.startsWith('http'));
  for (const { file, href } of cross) {
    const [target, id] = href.split('#');
    const page = resolve(file, target);
    it(`${file} ${href}`, () => {
      if (page === 'tools.html') {
        // the areas are generated: a link typed by hand is checked against the index, not the page
        expect([...AREAS], `${file} links to ${href}; tools.json has no such area`).toContain(id);
        return;
      }
      if (page === 'prompts.html') {
        expect([...RUNS], `${file} links to ${href}; prompts.json has no such run`).toContain(id);
        return;
      }
      expect(fs.existsSync(path.join(root, page)), `${file} links to ${page}, which does not exist`).toBe(true);
      expect([...idsIn(page)], `${file} links to ${href} and ${page} holds no such id`).toContain(id);
    });
  }
});
