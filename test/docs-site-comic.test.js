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

  // THE SCENE IS THE ARGUMENT, so the scene is what is held: the objects arrive from the back
  // of the room forwards, evenly spaced, and the thing the panel hands you to is last and still
  // warm when the panel turns. Nothing in the drawing can say any of that.
  it.each(NAMED)('$file builds its scene one object at a time, back to front', ({ spec }) => {
    expect(spec.scene.length, 'a named panel with no scene').toBeGreaterThan(3);
    const named = new Set(spec.parts.map((p) => p.name));
    const placed = new Set();
    for (const [i, step] of spec.scene.entries()) {
      for (const n of step.of) {
        expect(n.startsWith('said-') || named.has(n), `${n} is in the scene and in no part`)
          .toBe(true);
        expect(placed.has(n), `${n} arrives twice`).toBe(false);
        placed.add(n);
      }
      if (i) expect(step.at, 'two objects arrive at once')
        .toBeGreaterThan(spec.scene[i - 1].at);
    }
    for (const p of spec.parts) {
      expect(placed.has(p.name), `${p.name} is in no part of the scene`).toBe(true);
    }
    // THE SPACING AND THE COOLING ARE THE NARRATION, so neither may be a metronome. An even
    // beat says every object matters the same, which is the one thing the panel does not mean:
    // the setting tumbles in and settles out of the way, then the panel waits, and then it
    // shows you what it is about. A panel re-timed to an even spacing fails here.
    const gaps = spec.scene.slice(1).map((s, i) => s.at - spec.scene[i].at);
    // 60 ms is about four frames: below that the two are one event, and the order stops being
    // something a reader can see, which is the whole reason the order was written down
    for (const g of gaps) expect(g, 'two objects arrive together').toBeGreaterThanOrEqual(60);
    expect(Math.max(...gaps), 'the panel is spaced like a metronome, so it holds nothing back')
      .toBeGreaterThanOrEqual(2.5 * Math.min(...gaps));
    const warms = spec.scene.map((s) => s.warm);
    expect(Math.max(...warms), 'everything cools alike, so nothing is said by what stays lit')
      .toBeGreaterThanOrEqual(2.5 * Math.min(...warms));
    // and nothing may be left arriving: the run has to be over with the panel still up
    expect(spec.scene[spec.scene.length - 1].at).toBeLessThan(2600);
  });

  // The last object in is the one the panel is handing the reader to, and it says so by staying
  // warm: a default cool would have it the same as everything else by the time the panel turns.
  it.each(NAMED)('$file leaves the reader on the last thing to arrive', ({ spec, file }) => {
    const last = spec.scene[spec.scene.length - 1];
    const hold = Number(/data-hold="(\d+)"/.exec(
      comic.slice(comic.indexOf(`<g class="pn" id="pn-${spec.of.slice(5, 7)}"`)))[1]);
    expect(last.warm, 'the last object cools like any other, so nothing is left lit')
      .toBeGreaterThan(900);
    expect(last.at + last.warm, 'it has gone cold before the panel turns')
      .toBeGreaterThan(hold);
    expect(last.of, 'panel 01 ends on the keyboard, panel 02 on what she wrote')
      .toEqual(file.includes('01') ? ['keys'] : ['said-3']);
  });

  // Each object arrives in a saturated cousin of its own colour and settles into it, which is
  // what points the eye. The hot starts must be the ladder's own colours with the lights on, so
  // that a panel half built still reads as this drawing and not as a different palette.
  it('cools each object to its own colour, from a hot start in that same colour', () => {
    const css = read('docs/site/site.css');
    for (const [kind, token] of [['hole', '--paper'], ['ink', '--ink'],
      ['blue', '--blue'], ['red', '--red']]) {
      const k = new RegExp(`@keyframes film-cool-${kind} \\{((?:[^{}]*\\{[^{}]*\\})*[^{}]*)\\}`)
        .exec(css);
      expect(k, `no cool for ${kind}`).toBeTruthy();
      expect(k[1], `${kind} must end at its own token and not at a colour typed here`)
        .toMatch(new RegExp(`to \\{ fill: var\\(${token}\\)`));
      // without a stop in the middle the colour is nearly gone by a third of the way through,
      // and `warm` stops meaning anything: twice the time does not look twice as lit
      expect(k[1], `${kind} fades straight through, so a long warm reads like a short one`)
        .toMatch(/\d+% \{ fill: #/);
    }
    expect(css, 'the bench must run the page\'s rule, not a copy of it')
      .toMatch(/\.is-drawing \.pn-step/);
  });

  // The holes stopped being carved when the panel was taken to pieces: they are paper painted
  // over the silhouette, and paper is the sheet the panel is drawn on.
  it('a hole painted over the silhouette is the same paper as the sheet', () => {
    const css = read('docs/site/site.css');
    expect(css).toMatch(/\.comic \.pn-hole \{[^}]*fill:\s*var\(--paper\)/);
    expect(css).toMatch(/\.comic \.pn-bg \{[^}]*fill:\s*var\(--paper\)/);
  });
});
