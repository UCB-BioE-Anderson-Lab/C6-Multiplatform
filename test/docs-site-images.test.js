/**
 * The image analysis section: the decisions in it that a file can hold.
 *
 * Nothing in that section runs in the browser, so there is no behaviour to drive here. What there
 * is instead is a set of agreements between four things that are written in four different places
 * and have no other way of staying in step: the pictures on disk, `docs/site/images.json` that
 * names them, `index.html` that loads the viewer, and `docs/site/images.js` that reads the JSON.
 *
 * The one that matters most is the pair. A figure with two layers is a photograph and a tool's
 * overlay stacked on top of each other and switched, so the whole thing is a lie the moment they
 * stop being the same size. A regenerated picture at a different width would do it silently.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const doc = JSON.parse(read('docs/site/images.json'));
const index = read('index.html');

/** A JPEG's real size, off its first SOF marker: the recorded width must be the file's own. */
function jpegSize(path) {
  const b = readFileSync(join(ROOT, path));
  expect(b[0], `${path} is not a JPEG`).toBe(0xff);
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no size marker in ${path}`);
}

const figures = doc.figures;
const everyLayer = figures.flatMap((f) => f.layers.map((l) => [f.id, l]));

describe('the pictures and what images.json says about them', () => {
  it('has the five figures the section is written around', () => {
    expect(figures.map((f) => f.id)).toEqual(['grid', 'grid-close', 'pp6', 'tlib3', 'gel']);
  });

  it.each(everyLayer)('%s: the picture is there and is the size recorded', (id, layer) => {
    expect(existsSync(join(ROOT, layer.src)), `${layer.src} missing`).toBe(true);
    expect(jpegSize(layer.src)).toEqual({ w: layer.w, h: layer.h });
  });

  it('an overlay is exactly the size of the photograph under it, or switching it is a lie', () => {
    const pairs = figures.filter((f) => f.layers.length > 1);
    expect(pairs.length).toBeGreaterThan(1);
    for (const f of pairs) {
      const [base, over] = f.layers;
      expect([over.w, over.h], `${f.id}: the overlay does not line up`).toEqual([base.w, base.h]);
    }
  });

  it('every figure can be described to somebody who cannot see it', () => {
    for (const f of figures) {
      expect(f.layers[0].alt, `${f.id} has no alt text`).toBeTruthy();
      expect(f.layers[0].alt.length, `${f.id}'s alt text is a label, not a description`)
        .toBeGreaterThan(40);
      expect(f.title).toBeTruthy();
      expect(f.note).toBeTruthy();
      for (const layer of f.layers) expect(layer.label).toBeTruthy();
    }
  });

  it('a figure with an overlay carries the key, since the key is not drawn on the picture', () => {
    for (const f of figures.filter((x) => x.layers.length > 1)) {
      expect(f.key && f.key.length, `${f.id} has an overlay and no key`).toBeTruthy();
      for (const k of f.key) expect(k.colour).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('the two counted plates report what they counted', () => {
    const counts = Object.fromEntries(figures.filter((f) => f.counts).map((f) => [f.id, f.counts]));
    expect(counts.pp6.green).toBe(2);
    expect(counts.tlib3.green).toBe(23);
    expect(counts.tlib3.unresolved).toBe(18);
  });

  it('every picture on disk is one the page asks for', () => {
    const named = new Set(everyLayer.map(([, l]) => l.src.split('/').pop())
      .concat(doc.panels.src.split('/').pop()));
    for (const file of readdirSync(join(ROOT, 'docs/site/art/images'))) {
      expect(named.has(file), `docs/site/art/images/${file} is not in images.json`).toBe(true);
    }
  });
});

describe('the reading that one of those counts was made from', () => {
  const reading = JSON.parse(read('docs/site/examples/pp6-495.reading.json'));
  const CLASSES = ['green', 'weak', 'white', 'satellite', 'contamination'];
  const [W, H] = [1494, 1482];                 // test/plates/set/24_pp6-two-green-arrows.jpg

  it('is the input of the run the page shows, and the page says where it is', () => {
    const facts = Object.fromEntries(figures.find((f) => f.id === 'pp6').facts);
    expect(facts.reading).toBe('docs/site/examples/pp6-495.reading.json');
  });

  it('puts every colony inside the photograph, with a class the tools know', () => {
    for (const c of reading.colonies) {
      expect(CLASSES, `class ${c.c}`).toContain(c.c);
      expect(c.x).toBeGreaterThan(0);
      expect(c.x).toBeLessThan(W);
      expect(c.y).toBeGreaterThan(0);
      expect(c.y).toBeLessThan(H);
    }
  });

  it('is the whole of that count, since no finder ran on this plate', () => {
    const counts = figures.find((f) => f.id === 'pp6').counts;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total, 'the count and the reading have come apart').toBe(reading.colonies.length);
  });

  it('reads the dish off the grid, inside the photograph', () => {
    const [cx, cy, r] = reading.dish;
    expect(r).toBeGreaterThan(100);
    expect(cx - r).toBeGreaterThan(0);
    expect(cy - r).toBeGreaterThan(0);
    expect(cx + r).toBeLessThan(W);
    expect(cy + r).toBeLessThan(H);
  });

  it('says why each spot is not a colony, which is what teaches the finder', () => {
    expect(reading.exclude.length).toBeGreaterThan(0);
    for (const e of reading.exclude) expect(e.why, 'an exclusion with no reason').toBeTruthy();
  });

  it('does not leave a colony it read inside a region it told the tools to ignore', () => {
    for (const [x0, y0, x1, y1, why] of reading.ignore) {
      for (const c of reading.colonies) {
        const inside = c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1;
        expect(inside, `${c.c} at ${c.x},${c.y} sits inside "${why}"`).toBe(false);
      }
    }
  });
});

describe('the page that shows them', () => {
  it('loads the viewer and gives it somewhere to build', () => {
    expect(index).toMatch(/<script type="module" src="docs\/site\/images\.js\?v=\d+"><\/script>/);
    expect(index).toContain('id="imageviewer"');
    expect(index).toContain('<section id="images">');
    expect(index).toContain('<a href="#images">');
  });

  it('shows the panel picture whether or not the viewer loads', () => {
    expect(index).toContain(doc.panels.src);
    expect(jpegSize(doc.panels.src)).toEqual({ w: doc.panels.w, h: doc.panels.h });
  });

  it('no longer carries the plate demo it replaced', () => {
    expect(existsSync(join(ROOT, 'docs/site/demos/plate.js'))).toBe(false);
    expect(index).not.toContain('data-demo="plate"');
    expect(index).not.toContain('plate-tlib3u.json');
    for (const page of ['index.html', 'tools.html', 'prompts.html']) {
      expect(read(page), `${page} still points at the demo that went`).not.toContain('href="#plate"');
    }
  });

  it('counts its demos the way it numbers them', () => {
    const demos = index.match(/data-demo="[a-z]+"/g).length;
    const kickers = [...index.matchAll(/Demo (\d+) of (\d+)/g)].map((m) => m.map(Number).slice(1));
    expect(kickers.length).toBe(demos);
    for (const [n, of] of kickers) expect(of).toBe(demos);
    expect(kickers.map(([n]) => n)).toEqual([...Array(demos)].map((_, i) => i + 1));
  });

  it('the film sends every panel somewhere this page actually has', () => {
    const comic = read('docs/site/comic.svg');
    const targets = [...comic.matchAll(/data-demo="#([\w-]+)"/g)].map((m) => m[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const id of new Set(targets)) {
      // any element, not a <section>: the seven demos became <article> elements inside one
      // workbench in the restructure, and what this test is about is the destination existing
      expect(index, `the film points at #${id}, which is not on the page`)
        .toMatch(new RegExp(`<[a-z]+[^>]*\\bid="${id}"`));
    }
  });
});
