/**
 * Writing to a lab's inventory must not damage what is already in it.
 *
 * **THIS FILE EXISTS BECAUSE THE FIRST VERSION DID.** `c6-issue` originally recorded a hold by
 * re-serializing every box back to its file. Run once against a copy of a real inventory it:
 *
 *   - erased the provenance comments explaining where the file was transcribed from,
 *   - converted a grid-format box to tabular, because that is what the writer emits,
 *   - and turned `Pink Training / pJ01 / well untracked` into `A1` — inventing a location.
 *
 * The last one is the exact failure the whole hold mechanism exists to prevent. JCA: *"Just don't
 * say things are in there that aren't there."* Every test here is one of those three.
 */
import { describe, it, expect } from 'vitest';
import { holdsDocument, appendSamples, parseTabular, toTabular, ensureInventory } from '../../src/models/inventory/io.js';
import { createInventory, addBox, hold, isHeld } from '../../src/models/inventory/inventory.js';

const GRID = ['>name\t\tCheese1', '>description\tthe team box', 'A1\tbf001', 'B1\tbf002'].join('\n');
const TABULAR = [
  '# Transcribed from JCA 2026-09-12. The well moves; the box does not.',
  '#',
  'box\trow\tcol\twell\tconstruct\tlabel\tconcentration',
  'Pink Training\t\t\tuntracked\tpJ01\tpJ01\tminiprep',
  'cheese_temp\t0\t0\tA1\tpOLD\tpOLD\tminiprep',
].join('\n');

describe('a hold is written to its own document', () => {
  const held = () => hold(addBox(createInventory(), { name: 'b', rows: 4, cols: 6 }),
                          { boxname: 'b', row: 0, col: 1 },
                          { by: 'X issued', since: '2026-09-13' });

  it('says in the file itself that nothing is in these wells', () => {
    const doc = holdsDocument(held());
    expect(doc).toMatch(/A HOLD IS NOT A TUBE/);
    expect(doc).toMatch(/held-since` is how you find them/);
  });

  it('carries no construct on a held row', () => {
    const doc = holdsDocument(held());
    const [header, ...body] = doc.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    const cols = header.split('\t');
    const row = body[0].split('\t');
    expect(row[cols.indexOf('construct')]).toBe('');
    expect(row[cols.indexOf('status')]).toBe('held');
  });

  it('reads back as a hold and never as a sample', () => {
    const back = parseTabular(holdsDocument(held()));
    expect(Object.keys(back.samples)).toHaveLength(0);
    expect(isHeld(back, { boxname: 'b', row: 0, col: 1 })).toBe(true);
  });

  it('is empty-safe', () => {
    expect(() => holdsDocument(createInventory())).not.toThrow();
    expect(parseTabular(holdsDocument(createInventory())).holds).toEqual({});
  });
});

describe('appending a sample leaves the rest of the file alone', () => {
  const rows = [{ construct: 'pBET8-A', boxname: 'cheese_temp', row: 0, col: 1 }];

  it('keeps every existing line byte for byte', () => {
    const out = appendSamples(TABULAR, rows);
    expect(out.startsWith(TABULAR)).toBe(true);
  });

  it('keeps the comments', () => {
    expect(appendSamples(TABULAR, rows)).toMatch(/# Transcribed from JCA 2026-09-12/);
  });

  // THE WORST ONE. A sample in a box whose well is deliberately untracked must survive untouched;
  // re-serializing gave it `A1`, which is a location nobody recorded and somebody would act on.
  it('does not invent a well for a sample that never had one', () => {
    const before = parseTabular(TABULAR);
    const after = parseTabular(appendSamples(TABULAR, rows));
    const pj = Object.values(after.samples).find((s) => s.construct === 'pJ01');
    expect(pj.location.row).toBe(null);
    expect(pj.location.col).toBe(null);
    expect(Object.keys(before.samples).length + 1).toBe(Object.keys(after.samples).length);
  });

  it('writes the new row into the columns that file actually has, in its order', () => {
    const out = appendSamples(TABULAR, rows);
    // NOT `.trim()`: it eats the trailing tab of a row whose last column is empty, and the test
    // then counts one column short of what was written.
    const added = out.split('\n').filter((l) => l !== '').pop().split('\t');
    const cols = TABULAR.split('\n')[2].split('\t');
    expect(added).toHaveLength(cols.length);
    expect(added[cols.indexOf('construct')]).toBe('pBET8-A');
    expect(added[cols.indexOf('well')]).toBe('A2');
  });

  // A GRID FILE CANNOT TAKE A ROW, and guessing is how a box lands in the wrong document.
  it('refuses a file it cannot append to safely, rather than guessing', () => {
    expect(appendSamples(GRID, rows)).toBe(null);
    expect(appendSamples('', rows)).toBe(null);
  });
});

// AN EMPTY CELL IS NOT ROW ZERO, AND AN UNPLACED SAMPLE IS NOT IN A1. Both halves were wrong:
// `Number('')` is 0 so a blank row parsed as 0, and `String.fromCharCode(65 + null)` is "A" so the
// writer emitted A1. A file written and read back moved every well-less tube to the first well of
// its box — a location nobody recorded and somebody would go and look for.
describe('a tube with no well keeps no well', () => {
  it('parses as unplaced when the row and column cells are blank', () => {
    const inv = parseTabular(['box\trow\tcol\twell\tconstruct',
                              'Pink Training\t\t\t\tpJ01'].join('\n'));
    const pj = Object.values(inv.samples)[0];
    expect([pj.location.row, pj.location.col]).toEqual([null, null]);
  });

  it('survives a write and a read unchanged', () => {
    const before = parseTabular(TABULAR);
    const after = parseTabular(toTabular(before));
    const where = (i) => Object.values(i.samples)
      .map((s) => `${s.construct}@${s.location.row == null ? 'untracked' : s.location.row}`).sort();
    expect(where(after)).toEqual(where(before));
  });
});

describe('provenance', () => {
  it('a box remembers which document it came from', () => {
    const inv = ensureInventory(TABULAR, 'shared-stocks.tsv');
    for (const box of Object.values(inv.boxes)) expect(box.file).toBe('shared-stocks.tsv');
  });

  it('and carries none when it was read from nowhere', () => {
    const inv = ensureInventory(TABULAR);
    for (const box of Object.values(inv.boxes)) expect(box.file).toBeUndefined();
  });
});

describe('a box that exists and is empty', () => {
  // **THE BOX EXISTING AND THE BOX HAVING SOMETHING IN IT ARE TWO DIFFERENT FACTS**, and until
  // 2026-09-13 the tabular format could only express the second: dimensions were inferred from the
  // rows present, so a file with no rows parsed as a box called `BOX`, 8x12. That made a real
  // empty box unrecordable — which is the state every box is in the moment somebody writes it
  // down. JCA, on `cheese_temp`: *"it is a real box in the lab, but I bet I never made a box file
  // for it."*
  const EMPTY = ['# the team’s temporary -20 box', '> box cheese_temp 9x9',
                 'box\trow\tcol\twell\tconstruct'].join('\n');

  it('is recorded by declaring it, with no rows at all', () => {
    const inv = parseTabular(EMPTY);
    expect(Object.keys(inv.boxes)).toEqual(['cheese_temp']);
    expect(inv.boxes.cheese_temp).toMatchObject({ rows: 9, cols: 9 });
    expect(Object.keys(inv.samples)).toHaveLength(0);
  });

  it('works with nothing but the directive', () => {
    const inv = parseTabular('> box b 4x6');
    expect(inv.boxes.b).toMatchObject({ rows: 4, cols: 6 });
  });

  // A DECLARED SHAPE IS NOT A FLOOR. Inference rounds up to 8x12, which is a guess; `>box` is
  // somebody saying what the plastic actually is, and a guess must not widen it.
  it('a declared shape beats the inferred one', () => {
    const inv = parseTabular(['> box small 4x6', 'box\trow\tcol\twell\tconstruct',
                              'small\t0\t0\tA1\tpX'].join('\n'));
    expect(inv.boxes.small).toMatchObject({ rows: 4, cols: 6 });
  });

  it('still infers for a box nobody declared', () => {
    const inv = parseTabular(['box\trow\tcol\twell\tconstruct', 'undeclared\t0\t0\tA1\tpX'].join('\n'));
    expect(inv.boxes.undeclared).toMatchObject({ rows: 8, cols: 12 });
  });
});

describe('the pieces meet', () => {
  // BOTH OF THESE ONLY APPEARED WHEN THE WHOLE LOOP RAN. Each feature was correct alone and tested
  // alone; the bug was in the seam between them, which is the argument for an end-to-end run.

  // `> box` was added the same day as `appendSamples` and broke it immediately: the header was
  // found as "the first line that is not a comment", which is the directive, which has no tab in
  // it — so every file declaring its box was reported as one nothing could append to. A newly
  // created box file is exactly the file that declares one.
  it('appends to a file that declares its box', () => {
    const declared = ['# a new box', '> box cheese_temp 9x9',
                      'box\trow\tcol\twell\tconstruct\tlabel'].join('\n');
    const out = appendSamples(declared, [{ construct: 'pBET8-A', boxname: 'cheese_temp',
                                           row: 0, col: 0 }]);
    expect(out, 'a declared box read as un-appendable').not.toBe(null);
    expect(out.trim().split('\n').pop()).toMatch(/pBET8-A/);
    expect(out).toMatch(/> box cheese_temp 9x9/);
  });

  it('and the round trip still finds the box it declared', () => {
    const declared = ['> box b 9x9', 'box\trow\tcol\twell\tconstruct'].join('\n');
    const out = appendSamples(declared, [{ construct: 'pX', boxname: 'b', row: 2, col: 3 }]);
    const back = parseTabular(out);
    expect(back.boxes.b).toMatchObject({ rows: 9, cols: 9 });
    expect(Object.values(back.samples)[0].construct).toBe('pX');
  });
});
