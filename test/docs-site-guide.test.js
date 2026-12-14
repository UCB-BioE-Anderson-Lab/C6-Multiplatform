/**
 * The guide says what the project page only demonstrates, and it has to keep saying it.
 *
 * A GUIDE IS A PROMISE ABOUT THE CODE. Every page of it states what some part of the toolkit
 * does, in prose nobody regenerates, which means it is the part of this repository most able to
 * go quietly wrong: the simulator gains an operator, the model gains a field, and the page that
 * explains them keeps saying what was true last month. The project page is already held to its
 * numbers by `docs-site-counts.test.js`. These are the same enforcers for the guide's claims.
 *
 * What is NOT tested here is the prose. No test can tell whether an explanation explains. What
 * can be tested is that the explanation covers everything there is, that its links land, and
 * that its figures are what the code draws today.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const dna = read('guide/dna.html');

describe('the guide explains what the toolkit actually does', () => {
  // THE ONE THAT CATCHES DRIFT. The operators are read out of the simulator's own switch, so a
  // ninth operator arrives here as a failing test rather than as a page that omits it.
  it('the DNA page has a section for every operator the simulator implements', () => {
    const sim = read('src/C6-Sim.js');
    const dispatch = sim.slice(sim.indexOf('switch (step.operation)'));
    const ops = [...dispatch.matchAll(/case '([A-Za-z]+)':/g)].map((m) => m[1]);
    expect(ops.length, 'no operators found: has the dispatch been rewritten?')
      .toBeGreaterThanOrEqual(8);
    for (const op of ops) {
      expect(dna, `the simulator implements ${op} and the guide never mentions it`)
        .toContain(`id="op-${op.toLowerCase()}"`);
    }
    // and nothing invented: every section on the page is an operator the simulator has
    const told = [...dna.matchAll(/id="op-([a-z]+)"/g)].map((m) => m[1]);
    const have = new Set(ops.map((o) => o.toLowerCase()));
    for (const t of told) {
      expect(have.has(t), `the guide explains an operator "${t}" the simulator does not have`)
        .toBe(true);
    }
  });

  // The model is the whole subject of section 1, so a field nobody mentions is a hole in it.
  it('the DNA page names every field of a Polynucleotide', () => {
    const seq = read('src/C6-Seq.js');
    const body = seq.slice(seq.indexOf('class Polynucleotide'));
    const fields = [...body.slice(0, body.indexOf('\n  }')).matchAll(/this\.([a-zA-Z_0-9]+) =/g)]
      .map((m) => m[1]);
    expect(fields).toContain('ext5');
    for (const f of fields) {
      expect(dna, `a Polynucleotide carries ${f} and the guide never says what it is`)
        .toContain(f);
    }
  });

  // A page that explains a model with a hand drawing explains the drawing. These figures are
  // the viewer's own output, and this is what keeps them that way.
  it('the figures are what C6 draws today', () => {
    expect(() => execFileSync('node', [path.join(root, 'bin/c6-siteguide'), '--check'],
      { cwd: root, stdio: 'pipe' }),
    'a figure is stale: run node bin/c6-siteguide').not.toThrow();
  });

  it('every link out of the guide lands somewhere that exists', () => {
    const hrefs = [...dna.matchAll(/href="(?!https?:|#)([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(4);
    for (const href of hrefs) {
      const [file] = href.split(/[?#]/);
      expect(fs.existsSync(path.join(root, 'guide', file)),
        `the guide links to ${file}, which is not there`).toBe(true);
    }
  });

  it("every link into the guide lands on a section that is there", () => {
    const index = read('index.html');
    const links = [...index.matchAll(/href="(guide\/[^"]+)"/g)].map((m) => m[1]);
    expect(links.length, 'no demo on the project page points at the guide').toBeGreaterThan(0);
    for (const link of links) {
      const [file, frag] = link.split('#');
      expect(fs.existsSync(path.join(root, file)), `${file} is linked and not there`).toBe(true);
      if (frag) {
        expect(read(file), `the project page points at #${frag}, which no section has`)
          .toContain(`id="${frag}"`);
      }
    }
  });

  // Its own table of contents is a claim about the page, and the commonest way a long page
  // rots is a heading renamed with the contents left behind.
  it('the contents list matches the sections of the page', () => {
    const body = dna.slice(dna.indexOf('class="guide-body"'));
    const toc = dna.slice(dna.indexOf('guide-toc'), dna.indexOf('class="guide-body"'));
    for (const frag of [...toc.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])) {
      expect(body, `the contents offers #${frag} and nothing on the page has that id`)
        .toContain(`id="${frag}"`);
    }
  });

  // The whole point of the page is the model, and the model's own vocabulary is what a reader
  // will search for. These are not decoration: each is a thing the page would be wrong without.
  it('section 1 covers the parts of the model a reader cannot guess', () => {
    for (const must of ['phos5', 'hydroxyl', 'circular', 'overhang', 'Clotho']) {
      expect(dna, `section 1 never mentions ${must}`).toContain(must);
    }
  });
});
