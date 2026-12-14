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
    const last = spec.parts.reduce((a, b) => (b.at > a.at ? b : a));
    expect(last.name).toBe('her-look');
    expect(spec.parts.filter((p) => p.at === last.at)).toHaveLength(1);
  });

  it('panel 02 waits for her hands before the words she typed, and types them in order', () => {
    const spec = NAMED.find((n) => n.file.includes('02')).spec;
    const hands = spec.parts.find((p) => p.name === 'her-hands').at;
    const said = Object.entries(spec.said).sort();
    expect(said.map(([k]) => k)).toEqual(['said-1', 'said-2', 'said-3']);
    expect(said[0][1], 'the words arrive before her hands are on the keys')
      .toBeGreaterThan(hands);
    expect(said[1][1]).toBeGreaterThan(said[0][1]);
    expect(said[2][1]).toBeGreaterThan(said[1][1]);
    const panel = comic.slice(comic.indexOf('<g class="pn" id="pn-02"'),
      comic.indexOf('<g class="pn" id="pn-03"'));
    const times = [...panel.matchAll(/data-at="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...times), 'the words must be the last thing drawn').toBe(said[2][1]);
  });

  // THE PANEL NARRATES AFTER IT IS DRAWN, and what it points at is the story in that order: the
  // scientist, then her hands at the keyboard. A wash that opened on the keys first would be
  // telling it backwards, and nothing in the drawing could say so.
  it.each(NAMED)('$file points at the scientist before it points at the keys', ({ spec }) => {
    expect(spec.accents.length, 'a named panel with nothing to say in its hold')
      .toBeGreaterThan(1);
    for (const [i, a] of spec.accents.entries()) {
      expect(a.on.every((n) => spec.parts.some((p) => p.name === n) || n.startsWith('said-')),
        `${a.on} is not a part of this panel`).toBe(true);
      if (i) expect(a.at, 'two accents overlap').toBeGreaterThanOrEqual(
        spec.accents[i - 1].at + spec.accents[i - 1].for);
      expect(a.at, 'the panel points at something before it has drawn it')
        .toBeGreaterThan(Math.max(...a.on.map((n) =>
          (spec.parts.find((p) => p.name === n) || { at: spec.said?.[n] ?? 0 }).at)));
    }
    const first = spec.accents[0].on;
    expect(first.some((n) => n.startsWith('her-')), 'the first look is not at her').toBe(true);
    expect(first).not.toContain('keys');
    expect(spec.accents[1].on, 'the second look is not at the keyboard').toContain('keys');
  });

  // The wash the panel points with is paper laid on top, because the panel is a silhouette with
  // its holes painted back in paper: fade the rest to point at one part and the black underneath
  // comes through the holes, and her face goes grey.
  it('points with a wash of paper, and not by dimming the rest', () => {
    const css = read('docs/site/site.css');
    const rule = /#film-host \.fr-spot \{([^}]*)\}/.exec(css);
    expect(rule, 'no wash').toBeTruthy();
    expect(rule[1]).toMatch(/radial-gradient/);
    expect(rule[1], 'the wash must end in the sheet\'s own colour').toMatch(/var\(--paper\)/);
    expect(css, 'nothing may fade the parts to point at one of them')
      .not.toMatch(/\.pt:not\(/);
  });

  // The holes stopped being carved when the panel was taken to pieces: they are paper painted
  // over the silhouette, and paper is the sheet the panel is drawn on.
  it('a hole painted over the silhouette is the same paper as the sheet', () => {
    const css = read('docs/site/site.css');
    expect(css).toMatch(/\.comic \.pn-hole \{[^}]*fill:\s*var\(--paper\)/);
    expect(css).toMatch(/\.comic \.pn-bg \{[^}]*fill:\s*var\(--paper\)/);
  });
});
