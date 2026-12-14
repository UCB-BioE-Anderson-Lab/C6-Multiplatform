/**
 * The film's panels, taken to pieces, and the order they are drawn in.
 *
 * WHY THIS EXISTS. A traced beat has no objects in it: `art/trace-panel.js` returns one filled
 * path per colour, and the ink path of beat 01 is a single region covering the chair, the desk,
 * her hair and the pot, with sixty eight holes punched in it. The naming in `beat-NN.parts.json`
 * is the only thing that knows stroke 38 is her hand, and it was written by looking at the
 * strokes drawn out in distinguishable colours and labelled. Nothing in the drawing can check it.
 *
 * SO WHAT IS CHECKED HERE is everything around the naming that a later edit can break silently:
 * that every stroke is named exactly once, that the naming still belongs to the trace it was
 * written against, that the pieces reach the page in an order that cannot paint a face over the
 * eye drawn on it, and that each panel ends on the part its own note says it ends on.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART = path.join(ROOT, 'docs/site/art/traced');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const comic = read('docs/site/comic.svg');

const NAMED = fs.readdirSync(ART).filter((f) => f.endsWith('.parts.json'))
  .map((f) => ({ file: f, spec: JSON.parse(fs.readFileSync(path.join(ART, f), 'utf8')) }));

/** Every stroke of a traced beat, numbered the way the parts file numbers them. */
function strokes(art) {
  const out = [];
  for (const g of art.matchAll(/<g class="(ly-[a-z]+)"[^>]*>([\s\S]*?)<\/g>/g)) {
    for (const d of g[2].matchAll(/<path d="([^"]+)"/g)) {
      for (const sp of d[1].trim().split(/(?=M )/)) if (sp.trim()) out.push(g[1]);
    }
  }
  return out;
}

describe('the panels the film draws a piece at a time', () => {
  it('has named the two storyboard beats', () => {
    expect(NAMED.map((n) => n.file).sort()).toEqual(['beat-01.parts.json', 'beat-02.parts.json']);
  });

  // The numbers in a parts file are positions in one particular trace. Trace the beat again and
  // every one of them points at a different stroke, which would animate a scene at random.
  it.each(NAMED)('$file still belongs to the trace it was written against', ({ spec }) => {
    const art = fs.readFileSync(path.join(ART, spec.of));
    expect(crypto.createHash('sha256').update(art).digest('hex'),
      `${spec.of} has been traced again; its strokes must be named afresh`).toBe(spec.sha256);
    expect(strokes(art.toString())).toHaveLength(spec.strokes);
  });

  it.each(NAMED)('$file names every stroke exactly once', ({ spec }) => {
    const seen = spec.parts.flatMap((p) => p.strokes);
    expect(new Set(seen).size, 'a stroke is in two parts').toBe(seen.length);
    expect([...seen].sort((a, b) => a - b))
      .toEqual([...Array(spec.strokes).keys()]);
    const ink = Object.values(spec.ink).flat();
    expect(new Set(ink).size, 'a stroke is both a hole and a mark').toBe(ink.length);
  });

  // A hole is paper painted over the silhouette, and a mark is ink painted back into a hole. Let
  // a part that holds a mark reach the page before the part holding the hole under it, and the
  // hole wipes the mark out: her face would paint over her eye.
  it.each(NAMED)('$file reaches the page in an order that cannot paint over itself', ({ spec }) => {
    const beat = spec.of.slice(5, 7);
    const panel = comic.slice(comic.indexOf(`<g class="pn" id="pn-${beat}"`));
    const order = [...panel.matchAll(/data-part="([^"]+)"/g)].map((m) => m[1]);
    // the same five ranks the build paints in: the ink, the paper holes, the marks cut back
    // into them, then the blue, then the vermillion
    const layers = strokes(fs.readFileSync(path.join(ART, spec.of), 'utf8'));
    const rank = new Map(layers.map((l, i) => [i, l === 'ly-verm' ? 4 : 3]));
    const RANKS = { solid: 0, hole: 1, mark: 2 };
    for (const [kind, list] of Object.entries(spec.ink)) for (const i of list) rank.set(i, RANKS[kind]);
    const of = (p) => Math.max(...p.strokes.map((i) => rank.get(i)));
    const want = [...spec.parts].sort((a, b) => of(a) - of(b)
      || Math.min(...a.strokes) - Math.min(...b.strokes)).map((p) => p.name);
    expect(order.slice(0, want.length)).toEqual(want);
  });

  // The order is the panel's argument, so it is the thing worth holding: panel 01 leaves you on
  // her face because she is the one having the idea, panel 02 on the words she typed.
  it('panel 01 is drawn last at her eye and her mouth', () => {
    const spec = NAMED.find((n) => n.file.includes('01')).spec;
    const last = spec.parts.reduce((a, b) => (b.beat > a.beat ? b : a));
    expect(last.name).toBe('her-look');
    expect(spec.parts.filter((p) => p.beat === last.beat)).toHaveLength(1);
  });

  it('panel 02 is drawn last at the third line she typed', () => {
    const panel = comic.slice(comic.indexOf('id="pn-02"'),
      comic.indexOf('<g class="pn" id="pn-03"'));
    const said = [...panel.matchAll(/data-part="(said-\d)" data-beat="(\d+)"/g)]
      .map((m) => [m[1], Number(m[2])]);
    expect(said.map((s) => s[0])).toEqual(['said-1', 'said-2', 'said-3']);
    expect(said[1][1]).toBe(said[0][1] + 1);
    expect(said[2][1]).toBe(said[1][1] + 1);
    const beats = [...panel.matchAll(/data-beat="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...beats), 'the words must be the last thing in the panel').toBe(said[2][1]);
  });

  // The holes stopped being carved when the panel was taken to pieces: they are paper painted
  // over the silhouette, and paper is the sheet the panel is drawn on.
  it('a hole painted over the silhouette is the same paper as the sheet', () => {
    const css = read('docs/site/site.css');
    expect(css).toMatch(/\.comic \.pn-hole \{[^}]*fill:\s*var\(--paper\)/);
    expect(css).toMatch(/\.comic \.pn-bg \{[^}]*fill:\s*var\(--paper\)/);
  });
});
