/**
 * The homepage's comic: `docs/site/explainer.svg`, built by `art/comic/build.py`, put on the page
 * by `docs/site/explainer.js`.
 *
 * WHAT IS CHECKED is what a later edit could break without anybody watching the film to the end:
 * that the page loads this comic and no other, that a reader can stop it, that a reader who asked
 * for less motion gets a still picture, and that every scene and every object in it is timed, so
 * nothing in the drawing waits for ever at opacity 0.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const svg = read('docs/site/explainer.svg');
const js = read('docs/site/explainer.js');
const page = read('index.html');

describe('the homepage comic', () => {
  it('is the comic the page loads', () => {
    expect(page).toMatch(/<script type="module" src="docs\/site\/explainer\.js\?v=\d+"><\/script>/);
    expect(page).not.toMatch(/docs\/site\/film\.js/);
    expect(page).toContain('id="film-host"');
    expect(js).toContain('explainer.svg');
  });

  it('can be stopped by the reader, and says so', () => {
    expect(js).toMatch(/className = 'film-pause'/);
    expect(js).toMatch(/aria-label', paused \? 'Play the comic' : 'Pause the comic'/);
    expect(js).toMatch(/animation-play-state:paused/);
  });

  it('is still for a reader who asked for less motion', () => {
    expect(svg).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\.o\{animation:none\}\.s0 \.o\{opacity:1\}\}/);
  });

  it('has its seven scenes, at the size the frame is drawn for', () => {
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600"')).toBe(true);
    const scenes = [...svg.matchAll(/<g class="slide s(\d)" data-slide="([a-z]+)"/g)].map((m) => m[2]);
    expect(scenes).toEqual(['request', 'parts', 'design', 'simulate', 'bench', 'plates', 'biosafety']);
    expect(read('docs/site/site.css')).toMatch(/#film-host \{[^}]*aspect-ratio: 8 \/ 5;/);
  });

  it('times every object it draws', () => {
    const style = svg.slice(0, svg.indexOf('</style>'));
    const timed = new Set([...style.matchAll(/\.(k\d+_\d+)\{animation-name:\1\}/g)].map((m) => m[1]));
    const objects = [...svg.matchAll(/<g class="o (k\d+_\d+)" data-part="([^"]+)"/g)];
    expect(objects.length).toBeGreaterThan(40);
    for (const [, k, part] of objects) expect(timed.has(k), `${part} (${k}) has no timing`).toBe(true);
  });

  it('draws the three diagram scenes, with their words as text', () => {
    for (const words of ['Sequence', 'Inventory', 'Gene synthesis', 'PCR', 'Digest', 'Ligate',
      'Simulate', 'Promoter', 'amilGFP', 'Transcription', 'Translation']) {
      expect(svg).toContain(`>${words}</text>`);
    }
  });

  it('narrates every scene, under the picture', () => {
    const lines = [...svg.matchAll(/<g class="slide s\d" data-slide="[a-z]+" data-narration="([^"]+)"/g)];
    expect(lines.length).toBe(7);
    for (const [, line] of lines) expect(line.length).toBeGreaterThan(20);
    expect(js).toMatch(/dataset\.narration/);
    expect(js).toMatch(/className = 'film-title'/);
  });
});
