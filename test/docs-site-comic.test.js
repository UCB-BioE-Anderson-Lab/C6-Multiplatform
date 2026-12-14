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
  // EVERY PANEL IS CHOREOGRAPHED OR NONE OF THEM IS. Two panels that introduce objects one at a
  // time, followed by five that put up a whole layer at once, read as two different films; the
  // inconsistency is the first thing a reader notices.
  it('has named all seven beats', () => {
    expect(NAMED.map((n) => n.file).sort()).toEqual(
      ['01', '02', '03', '04', '05', '06', '07'].map((n) => `beat-${n}.parts.json`));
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
    // only the traced parts: the panel also carries objects the builder draws for itself, the
    // photograph and the trace, which are not strokes and are not in this order
    const traced = new Set(spec.parts.map((p) => p.name));
    const order = [...panel.matchAll(/data-part="([^"]+)"/g)]
      .map((m) => m[1]).filter((n) => traced.has(n));
    // the same five ranks the build paints in: the ink, the paper holes, the marks cut back
    // into them, then the blue, then the vermillion
    const layers = strokes(fs.readFileSync(path.join(ART, spec.of), 'utf8'));
    const rank = new Map(layers.map((l, i) => [i, l === 'ly-verm' ? 4 : 3]));
    const RANKS = { solid: 0, hole: 1, mark: 2 };
    for (const [kind, list] of Object.entries(spec.ink)) for (const i of list) rank.set(i, RANKS[kind]);
    const of = (p) => Math.max(...p.strokes.map((i) => rank.get(i)));
    // each pass is sorted on the ranks IT carries, not on the part's highest: `room` is the
    // silhouette and also whatever the naming left over, and ordering it by its highest rank
    // would put the silhouette last and bury the panel under its own black
    const low = (p, lo, hi) => Math.min(...p.strokes
      .map((i) => rank.get(i)).filter((r) => r >= lo && r <= hi));
    const pass = (lo, hi) => [...spec.parts]
      .filter((p) => p.strokes.some((i) => rank.get(i) >= lo && rank.get(i) <= hi))
      .sort((a, b) => low(a, lo, hi) - low(b, lo, hi)
        || Math.min(...a.strokes) - Math.min(...b.strokes))
      .map((p) => p.name);
    // AN OBJECT IS IN THE PANEL TWICE, its paper and then its ink, because the photograph the
    // panel is showing goes between them. Each pass has to be in rank order on its own, or a
    // later object's paper lands on an earlier object's hole.
    const want = pass(0, 1).concat(pass(2, 4));
    expect(order.slice(0, want.length)).toEqual(want);
  });

  // MOST OF A PANEL IS THE FINISHED PICTURE, STANDING STILL. These panels carry a real gel, a
  // real plate and a real sequence, and none of them can be read while the page is moving: a
  // panel that spends its hold drawing itself and then cuts away has shown the reader the
  // drawing and not the thing drawn. So the test is no longer that something is still lit when
  // the panel turns, which is what it used to be: it is that nothing is, with a clear two and a
  // half seconds of the panel left to look at.
  it.each(NAMED)('$file builds its scene one object at a time, back to front', ({ spec }) => {
    expect(spec.scene.length, 'a named panel with no scene').toBeGreaterThan(3);
    const named = new Set(spec.parts.map((p) => p.name));
    const placed = new Set();
    for (const [i, step] of spec.scene.entries()) {
      for (const n of step.of) {
        // `said-N`, the photograph, what was read off it and the trace are drawn by the
        // builder rather than traced, so they are objects of the scene with no strokes
        const MADE = ['data', 'lines', 'trace', 'junction'];
        expect(n.startsWith('said-') || MADE.includes(n) || named.has(n),
          `${n} is in the scene and in no part`).toBe(true);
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
  it.each(NAMED)('$file is drawn quickly and then left alone to be read', ({ spec, file }) => {
    const last = spec.scene[spec.scene.length - 1];
    const hold = Number(/data-hold="(\d+)"/.exec(
      comic.slice(comic.indexOf(`<g class="pn" id="pn-${spec.of.slice(5, 7)}"`)))[1]);
    const still = Math.max(...spec.scene.map((st) => st.at + st.warm));
    expect(still, 'the panel is still moving when it turns').toBeLessThan(hold);
    expect(hold - still, 'too little of the panel is the finished picture it drew')
      .toBeGreaterThanOrEqual(2500);
    expect(still, 'the drawing takes longer than a reader will give it')
      .toBeLessThanOrEqual(2400);
    // the flourish on the last object is a beat, not something to sit through
    expect(last.warm, 'the last object takes too long to settle').toBeLessThanOrEqual(900);
    const ends = { '01': ['keys'], '02': ['said-3'], '03': ['stack'], '04': ['tubes'],
      '05': ['lines'], '06': ['lines'], '07': ['junction'] };
    expect(last.of, 'the panel does not end on the thing it is about')
      .toEqual(ends[file.slice(5, 7)]);
  });

  // ESTABLISH, ACT, REVEAL. A panel is a scene, not an inventory: enough of the room to know
  // where we are, delivered as one movement; then her and what she is doing; then the thing the
  // panel is about, alone, with the room already quiet. A panel that runs its objects together
  // in one undifferentiated run has no argument, however prettily it is spaced.
  it.each(NAMED)('$file plays in three stages, in order', ({ spec }) => {
    const stages = spec.scene.map((s) => s.stage);
    expect(new Set(stages), 'a panel missing a stage').toEqual(
      new Set(['establish', 'act', 'reveal']));
    const rank = { establish: 0, act: 1, reveal: 2 };
    for (let i = 1; i < stages.length; i += 1) {
      expect(rank[stages[i]], 'the stages are out of order')
        .toBeGreaterThanOrEqual(rank[stages[i - 1]]);
    }
    const at = (name) => spec.scene.filter((s) => s.stage === name).map((s) => s.at);
    const set = at('establish'), act = at('act'), show = at('reveal');
    // the room arrives as one movement, not as a parade: nobody waits on a chair
    expect(Math.max(...set) - Math.min(...set),
      'the room takes too long to establish').toBeLessThanOrEqual(500);
    // and the three stages are separated, or the reader cannot tell them apart
    expect(Math.min(...act) - Math.max(...set),
      'she arrives before the room has settled').toBeGreaterThanOrEqual(250);
    expect(Math.min(...show) - Math.max(...act),
      'the reveal arrives on the heels of the action').toBeGreaterThanOrEqual(250);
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
  // COLOUR IS SAVED FOR WHAT IT MEANS, and green means fluorescence. If green can be reached
  // any other way than an object taking it late, it stops being a signal and becomes decoration.
  it('spends green on fluorescence and on nothing else', () => {
    const css = read('docs/site/site.css');
    const uses = [...css.matchAll(/var\(--green\)/g)].length;
    expect(uses, 'green is used somewhere other than the one turn that means fluorescence')
      .toBe(1);
    expect(/@keyframes film-turn-green \{[^@]*var\(--green\)/s.test(css),
      'the one use of green is not the late turn').toBe(true);
    const turns = NAMED.flatMap(({ file, spec }) => spec.scene
      .filter((st) => st.turn).map((st) => [file.slice(5, 7), st.of[0], st.turn]));
    expect(turns).toEqual([['06', 'colonies', 'green'], ['07', 'junction', 'blue']]);
  });

  // The rule that gives an object its late colour has to beat the rule that cools it back to
  // the colour it was drawn in, and it has to leave the paper alone: both are a matter of which
  // selector wins, which is exactly the kind of thing that breaks silently.
  it('lets a late colour beat the cooling, and never paints the paper with it', () => {
    // without the comments: a note above a rule is not one of its selectors
    const css = read('docs/site/site.css').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const kind of ['green', 'blue']) {
      const rule = new RegExp(`([^{}]*\\.pn-turn-${kind}[^{]*)\\{[^}]*film-turn-${kind}`)
        .exec(css);
      expect(rule, `no rule drives film-turn-${kind}`).toBeTruthy();
      for (const sel of rule[1].split(',').map((q) => q.trim()).filter(Boolean)) {
        expect(sel, 'the turn would recolour the paper of the object too')
          .toMatch(/(\.pn-ink|\.hl)$/);
      }
      // the cooling rules are written first, so a turn of the same weight must come after them
      expect(css.indexOf(`film-turn-${kind} var`),
        'the cooling rule is written after the turn and takes the colour back')
        .toBeGreaterThan(css.lastIndexOf('film-cool-red var'));
      expect(rule[1], 'the turn is outranked by the cooling rule it has to beat')
        .toMatch(/\.pn-step\.pn-turn-/);
    }
  });

  it('a hole painted over the silhouette is the same paper as the sheet', () => {
    const css = read('docs/site/site.css');
    expect(css).toMatch(/\.comic \.pn-hole \{[^}]*fill:\s*var\(--paper\)/);
    expect(css).toMatch(/\.comic \.pn-bg \{[^}]*fill:\s*var\(--paper\)/);
  });
});
