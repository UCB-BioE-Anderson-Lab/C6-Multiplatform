/**
 * Planning has no consequences; issuing does.
 *
 * JCA, 2026-09-13: *"The checkpoint system we have said is activated once it is issued to the
 * students by cortex. I think at that point you'd want to put in the holds, and then resolve the
 * holds when the labsheet is returned. That will distinguish a planning phase, where the
 * experiment may be revised many times and should not have consequences, to one where an official
 * plan has been said and the process initiated."*
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { spotsNeeded, issue, resolve, wellAt } from '../../src/labplanner/planning/issue.js';
import {
  createInventory, addBox, upsertSample, isHeld, isOccupied, isAvailable, holds, locKey,
} from '../../src/models/inventory/inventory.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const fixture = path.join(root, 'test/fixtures/golden');
const packet = JSON.parse(execFileSync('node',
  [path.join(root, 'bin/c6-packet'), fixture, '--inventory', path.join(fixture, 'inventory.txt')],
  { encoding: 'utf8', maxBuffer: 64e6 }));

const BOX = 'gold_box';
const base = (rows = 4, cols = 6) => addBox(createInventory(), { name: BOX, rows, cols });
const needs = (n) => Array.from({ length: n }, (_, i) =>
  ({ sheet: 's7', construct: `pX-${'ABCDEFGH'[i]}`, box: BOX }));
const BY = { by: 'gold/2026-09-13', since: '2026-09-13' };

describe('planning leaves no trace', () => {
  it('the compile writes no inventory at all', () => {
    // Not a property of `issue.js` — a property of the pipeline, asserted here because this is the
    // file that introduces the thing which DOES write, and the contrast is the ruling.
    expect(packet.sheets.some((s) => (s.samples || []).some((r) => 'Box' in r))).toBe(true);
    for (const s of packet.sheets)
      for (const row of s.samples || [])
        if ('Well' in row) expect(String(row.Well), `${s.id} predicted a well`).toBe('');
  });

  it('spotsNeeded reads what will need a home', () => {
    const need = spotsNeeded({ sheets: [{ id: 's7', samples: [
      { label: 'pX-A', Box: 'gold_box', Well: '' },
      { label: 'pX-B', Box: 'gold_box', Well: '' },
    ] }] });
    expect(need).toEqual([
      { sheet: 's7', construct: 'pX-A', box: 'gold_box' },
      { sheet: 's7', construct: 'pX-B', box: 'gold_box' },
    ]);
  });

  // A SHEET THAT NAMES NO BOX ASKS FOR NOTHING, and the golden fixture is exactly that case: its
  // verification chain is injected, so nothing has said `box=` and the sheet carries that as an
  // open decision instead. Issuing it holds nothing, which is the right answer — you cannot
  // reserve a spot in a box nobody has named.
  it('asks for nothing where no box has been named', () => {
    expect(spotsNeeded(packet)).toEqual([]);
    const mp = packet.sheets.find((s) => (s.metadata?.operations || []).includes('miniprep'));
    expect((mp.open || []).join(' ')).toMatch(/which box/);
    expect(spotsNeeded({ sheets: [{ id: 's1', samples: [{ label: 'L3a' }] }] })).toEqual([]);
  });
});

describe('issuing places the holds', () => {
  it('holds a well per tube, and none of them reads as occupied', () => {
    const { inventory, problems } = issue(base(), needs(4), BY);
    expect(problems).toEqual([]);
    expect(holds(inventory)).toHaveLength(4);
    for (const h of holds(inventory)) {
      expect(isHeld(inventory, h.location)).toBe(true);
      expect(isOccupied(inventory, h.location)).toBe(false);
    }
    expect(Object.keys(inventory.samples)).toHaveLength(0);
  });

  it('puts a set in consecutive wells', () => {
    const { assignments } = issue(base(), needs(4), BY);
    expect(assignments.map((a) => a.well)).toEqual(['A1', 'A2', 'A3', 'A4']);
  });

  // A HELD SPOT IS NOT AVAILABLE, which is the whole reason `isAvailable` exists. Two issues the
  // same afternoon must not pick the same well.
  it('a second issue steps over the first one’s holds', () => {
    const first = issue(base(), needs(2), BY).inventory;
    const { assignments } = issue(first, needs(2), { by: 'somebody else' });
    expect(assignments.map((a) => a.well)).toEqual(['A3', 'A4']);
  });

  it('steps over occupied wells too', () => {
    let inv = upsertSample(base(), { construct: 'old', location: { boxname: BOX, row: 0, col: 0 } });
    expect(issue(inv, needs(1), BY).assignments[0].well).toBe('A2');
  });

  it('refuses a box that cannot fit the set, rather than half-placing it', () => {
    const { inventory, problems, assignments } = issue(base(1, 2), needs(4), BY);
    expect(problems[0]).toMatch(/2 free well\(s\) and this needs 4/);
    expect(assignments).toEqual([]);
    expect(holds(inventory)).toHaveLength(0);
  });

  it('reports a box that is not in the inventory', () => {
    const { problems } = issue(base(), [{ sheet: 's', construct: 'pX', box: 'nowhere' }], BY);
    expect(problems[0]).toMatch(/no box named "nowhere"/);
  });

  it('will not issue anonymously', () => {
    expect(() => issue(base(), needs(1), {})).toThrow(/needs an owner/);
  });
});

describe('returning resolves them', () => {
  const issued = () => issue(base(), needs(3), BY);

  it('turns a hold into a sample where the tube went where we expected', () => {
    const { inventory, assignments } = issued();
    const r = resolve(inventory, assignments, { 'pX-A': 'A1', 'pX-B': 'A2', 'pX-C': 'A3' });
    expect(r.problems).toEqual([]);
    expect(holds(r.inventory)).toHaveLength(0);
    expect(Object.keys(r.inventory.samples)).toHaveLength(3);
    expect(r.placed.every((p) => p.asExpected)).toBe(true);
  });

  // THE COMMON CASE. The student was standing at the freezer and we were not.
  it('follows the sheet when the tube went somewhere else, and lets the held well go', () => {
    const { inventory, assignments } = issued();
    const r = resolve(inventory, assignments, { 'pX-A': 'C5', 'pX-B': 'A2', 'pX-C': 'A3' });
    expect(r.problems).toEqual([]);
    expect(isOccupied(r.inventory, { boxname: BOX, row: 2, col: 4 })).toBe(true);
    expect(isAvailable(r.inventory, { boxname: BOX, row: 0, col: 0 })).toBe(true);
    expect(r.placed.find((p) => p.construct === 'pX-A').asExpected).toBe(false);
  });

  // AN ABORTED EXPERIMENT LEAVES NO TRACE IN THE FREEZER.
  it('releases a hold for a tube nobody made, and records nothing', () => {
    const { inventory, assignments } = issued();
    const r = resolve(inventory, assignments, { 'pX-A': 'A1' });
    expect(Object.keys(r.inventory.samples)).toHaveLength(1);
    expect(holds(r.inventory)).toHaveLength(0);
    expect(r.released.map((x) => x.construct)).toEqual(['pX-B', 'pX-C']);
  });

  it('leaves nothing held even when the sheet is unreadable', () => {
    const { inventory, assignments } = issued();
    const r = resolve(inventory, assignments, { 'pX-A': 'not a well' });
    expect(r.problems[0]).toMatch(/is not a well name/);
    expect(holds(r.inventory)).toHaveLength(0);
    expect(Object.keys(r.inventory.samples)).toHaveLength(0);
  });

  // TWO TUBES CANNOT BE IN ONE WELL, and the inventory disagreeing with the freezer is what this
  // whole mechanism exists to prevent — so it is reported rather than settled by the last write.
  it('refuses to overwrite a different construct, and says so', () => {
    let { inventory, assignments } = issued();
    inventory = upsertSample(inventory, { construct: 'somebody else’s',
                                          location: { boxname: BOX, row: 3, col: 5 } });
    const r = resolve(inventory, assignments, { 'pX-A': 'D6' });
    expect(r.problems[0]).toMatch(/already has somebody else/);
    expect(r.inventory.samples[locKey({ boxname: BOX, row: 3, col: 5 })].construct)
      .toBe('somebody else’s');
  });
});

describe('wellAt', () => {
  it('reads what a person writes on a box', () => {
    expect(wellAt('A1')).toEqual({ row: 0, col: 0 });
    expect(wellAt('D6')).toEqual({ row: 3, col: 5 });
    expect(wellAt('c12')).toEqual({ row: 2, col: 11 });
    for (const bad of ['', 'AA1', '1A', 'A', 'hello']) expect(wellAt(bad)).toBe(null);
  });
});

describe('a box named by a step and defined nowhere', () => {
  // JCA, 2026-09-13, on `cheese_temp` — which the Lactis3 characterization file names and no file
  // in the inventory defines: *"I think it is a real box in the lab, but I bet I never made a box
  // file for it. LabPlanner will sometimes need to define and name a new box, and upon receipt of
  // the completed labsheet, it would need to AddBox(boxname) to the inventory to account for it."*
  //
  // So it is not an error. It is a box that has not been written down yet, and the same three
  // phases apply to it as to a tube: proposed at issue, created on receipt.
  const need = [{ sheet: 's7', construct: 'pX-A', box: 'newbox' },
                { sheet: 's7', construct: 'pX-B', box: 'newbox' }];
  const shape = { newBoxes: { newbox: { rows: 9, cols: 9 } } };

  it('is reported, not invented, when nobody says its shape', () => {
    const out = issue(createInventory(), need, BY);
    expect(out.problems[0]).toMatch(/real box nobody has written down yet/);
    expect(out.assignments).toEqual([]);
    // THE SHAPE IS NOT GUESSED FROM THE OTHER BOXES. A box's geometry is physical; getting it
    // wrong means holding wells that do not exist.
    expect(out.proposed).toEqual([]);
  });

  it('is proposed, and wells are held in it, when its shape is given', () => {
    const out = issue(createInventory(), need, BY, shape);
    expect(out.problems).toEqual([]);
    expect(out.proposed).toHaveLength(1);
    expect(out.proposed[0]).toMatchObject({ name: 'newbox', rows: 9, cols: 9 });
    expect(out.assignments.map((a) => a.well)).toEqual(['A1', 'A2']);
  });

  it('becomes real on receipt, once a tube has landed in it', () => {
    const out = issue(createInventory(), need, BY, shape);
    const r = resolve(out.inventory, out.assignments, { 'pX-A': 'A1', 'pX-B': 'C4' },
                      { proposed: out.proposed });
    expect(r.created.map((b) => b.name)).toEqual(['newbox']);
    expect(r.inventory.boxes.newbox).toMatchObject({ rows: 9, cols: 9 });
  });

  // **A BOX NOBODY PUT ANYTHING IN IS NOT A BOX.** Creating it would record a plastic object that
  // may not exist — the same error as recording a tube that was never made, one container up.
  it('does not come into being when the experiment was abandoned', () => {
    const out = issue(createInventory(), need, BY, shape);
    const r = resolve(out.inventory, out.assignments, {}, { proposed: out.proposed });
    expect(r.created).toEqual([]);
    expect(r.inventory.boxes.newbox).toBeUndefined();
    expect(Object.keys(r.inventory.samples)).toHaveLength(0);
  });

  it('comes into being if even one tube landed', () => {
    const out = issue(createInventory(), need, BY, shape);
    const r = resolve(out.inventory, out.assignments, { 'pX-A': 'A1' }, { proposed: out.proposed });
    expect(r.created.map((b) => b.name)).toEqual(['newbox']);
    expect(Object.keys(r.inventory.samples)).toHaveLength(1);
  });

  it('leaves an existing box alone', () => {
    const inv = addBox(createInventory(), { name: 'newbox', rows: 4, cols: 6 });
    const out = issue(inv, need, BY, shape);
    expect(out.proposed).toEqual([]);                    // already defined; nothing to propose
    const r = resolve(out.inventory, out.assignments, {}, { proposed: out.proposed });
    expect(r.inventory.boxes.newbox).toMatchObject({ rows: 4, cols: 6 });
  });
});

describe('running a lifecycle act twice', () => {
  // **THE ACTS WITH CONSEQUENCES HAD NEVER BEEN RUN TWICE.** Every test used one pass. Somebody
  // re-running a command must not be a way to lose freezer space or to double a record, and all
  // three of these were broken on 2026-09-13 in ways only repetition shows.
  const need = [{ sheet: 's7', construct: 'pX-A', box: BOX },
                { sheet: 's7', construct: 'pX-B', box: BOX }];

  it('issuing twice reuses the holds it already has', () => {
    // It minted a SECOND set and orphaned the first: four holds for two tubes, two belonging to
    // nobody who would release them — the stale-hold failure mode, created by the tool that exists
    // to avoid it. Same rule `promise.declare` follows: re-running must not mint a second code.
    const first = issue(base(), need, BY);
    const second = issue(first.inventory, need, BY);
    expect(holds(second.inventory)).toHaveLength(2);
    expect(second.assignments.map((a) => a.well)).toEqual(first.assignments.map((a) => a.well));
    expect(second.assignments.every((a) => a.kept)).toBe(true);
  });

  it('a different owner still steps over them', () => {
    const first = issue(base(), need, BY);
    const other = issue(first.inventory, need, { by: 'somebody else' });
    expect(holds(other.inventory)).toHaveLength(4);
    expect(other.assignments.map((a) => a.well)).toEqual(['A3', 'A4']);
  });

  it('receiving twice records nothing the second time', () => {
    // The in-memory upsert was idempotent and the FILE append was not, so the inventory grew by a
    // set per run. A tube recorded twice in one well is a record nobody can count.
    const out = issue(base(), need, BY);
    const said = { 'pX-A': 'A1', 'pX-B': 'C4' };
    const once = resolve(out.inventory, out.assignments, said);
    const twice = resolve(once.inventory, out.assignments, said);
    expect(Object.keys(twice.inventory.samples)).toHaveLength(2);
    expect(twice.placed.every((p) => p.already)).toBe(true);
    expect(twice.problems).toEqual([]);
  });
});

// AUDIT ROUND NINE — THE ONE PLACE HUMAN-ENTERED DATA GETS IN. Everything upstream of receipt is
// generated; the returned workbook is typed by a student at a freezer. `wellAt` checked the shape
// of what they typed and nothing checked whether such a well exists.
describe('what a student actually writes in the yellow cell', () => {
  const box = (rows, cols) => addBox({ boxes: {}, samples: {}, holds: {} },
                                     { name: 'cheese_temp', rows, cols });
  const held = [{ construct: 'pX', box: 'cheese_temp', well: 'A1', row: 0, col: 0, sheet: 's1' }];
  const got = (said, rows = 9, cols = 9) => resolve(box(rows, cols), held, { pX: said });

  // `Z99` in a 9x9 box is row 25 of nine and column 99 of nine. It was accepted, recorded, and
  // appended to the box's file — the inventory asserting a tube at an address the physical box
  // does not have. JCA: *"Just don't say things are in there that aren't there."*
  it('refuses a well the box does not have', () => {
    for (const said of ['Z99', 'A10', 'J1']) {
      const r = got(said);
      expect(r.placed, said).toHaveLength(0);
      expect(r.problems[0], said).toMatch(/is not a well in cheese_temp/);
    }
  });

  it('says which well is the last one, because the letter is the usual slip', () => {
    expect(got('J1').problems[0]).toMatch(/I9 is the last one/);
  });

  // NOT CLAMPED TO I1. A wrong letter and a box bigger than we think look identical from here, and
  // quietly moving the record sends somebody to the wrong tube.
  it('releases the hold and records nothing, rather than moving the tube to a well that fits', () => {
    const r = got('J1');
    expect(r.released[0].why).toMatch(/outside cheese_temp/);
    expect(Object.keys(r.inventory.samples)).toHaveLength(0);
  });

  // `a1` and `A01` are `A1`. Compared as raw strings they made `asExpected` false, so the report
  // announced that the tube had moved and the held well was free — about a tube sitting exactly
  // where it was supposed to be.
  it('reads a1, A01 and " A1 " as the well we held', () => {
    for (const said of ['a1', 'A01', ' A1 ']) {
      const r = got(said);
      expect(r.placed[0].well, said).toBe('A1');
      expect(r.placed[0].asExpected, said).toBe(true);
    }
  });

  it('still notices a tube that really did move', () => {
    const r = got('B2');
    expect(r.placed[0].asExpected).toBe(false);
    expect(r.placed[0].held).toBe('A1');
  });

  it('fits the bound to the box, not to a default', () => {
    expect(got('A10', 9, 12).placed[0].well).toBe('A10');
    expect(got('A10', 9, 9).problems[0]).toMatch(/not a well/);
  });
});

// **THE FAILURE MODE OF HOLDS IS THAT NOBODY EVER LOOKS AT THEM.** `inventory.js § holds` said so
// in its own comment — *"a hold that outlives its reason is a well nobody can use and nobody can
// account for. Listing them is how somebody finds the ones to let go"* — and then nothing listed
// them. `c6-issue` and `c6-receive` each print a count at the end of their own run, so the only way
// to ask what a freezer was holding was to perform one of the two acts that change it.
//
// JCA named the scenario when he asked for the phases: *"sometimes labsheets get aborted, or just
// take years to finish."* Those holds are invisible by construction — a hold occupies no well in
// any box file and appears in no sample listing.
describe('c6-holds', () => {
  const bin = path.join(root, 'bin/c6-holds');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holds-'));
  fs.writeFileSync(path.join(dir, 'cheese_temp.tsv'),
    '# a box\nbox\trow\tcol\twell\tconstruct\n> box cheese_temp 9x9\n');
  // THE DATES ARE RELATIVE TO THE RUN, NOT WRITTEN DOWN. They were once literal — A1 was
  // 2026-09-10, described in the age-filter test below as "four days old" — and that was true
  // on the day it was written and false six weeks later, when A1 aged past the 30-day cutoff
  // and started appearing in a listing the test asserts it is absent from. A test that asserts
  // on an age has to compute the age it means; a hardcoded date is a stopped clock.
  const daysAgo = (n) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
  const YOUNG = daysAgo(4);        // inside any cutoff these tests use
  const OLD = daysAgo(400);        // outside it, and older than YOUNG for the ordering test
  fs.writeFileSync(path.join(dir, 'holds.tsv'),
    ['box\trow\tcol\twell\tconstruct\tstatus\theld-by\theld-since\theld-for',
     `cheese_temp\t0\t0\tA1\t\theld\tLactis3\t${YOUNG}\tpBET8-A`,
     `cheese_temp\t0\t1\tA2\t\theld\tLactis3\t${OLD}\tpBET8-B`,
     'cheese_temp\t0\t2\tA3\t\theld\tOldExpt\t\tpOLD-A'].join('\n') + '\n');

  const run = (...args) => execFileSync('node', [bin, '--inventory', dir, ...args],
                                        { encoding: 'utf8' });

  it('names the box and the well, which live in a nested field', () => {
    // `h.boxname` is `undefined`: a hold is `{ location: {boxname,row,col}, by, why, since }`.
    // Every row printed `undefined  undefined`, which is what a listing nothing had ever read
    // looks like the first time somebody reads it.
    const out = run();
    expect(out).toMatch(/cheese_temp\s+A1/);
    expect(out).not.toMatch(/undefined/);
  });

  it('says what each is for and who holds it', () => {
    expect(run()).toMatch(/Lactis3\s+— pBET8-A/);
  });

  it('is ordered oldest first', () => {
    const lines = run().split('\n').filter((l) => l.includes('cheese_temp'));
    expect(lines.map((l) => l.match(/A\d/)[0])).toEqual(['A3', 'A2', 'A1']);
  });

  // A HOLD WITH NO DATE IS NOT A YOUNG HOLD. It is one whose age we cannot say, and dropping it
  // from an "older than 30 days" listing would hide exactly the holds most likely to be ancient.
  it('keeps an undated hold in an age-filtered listing, and marks it', () => {
    const out = run('--older-than', '30');
    expect(out).toMatch(/A3/);
    expect(out).toMatch(/no date/);
    expect(out).not.toMatch(/A1\s/);       // four days old by construction; genuinely excluded
  });

  it('refuses a non-numeric age rather than filtering on NaN', () => {
    expect(() => execFileSync('node', [bin, '--inventory', dir, '--older-than', 'soon'],
                              { encoding: 'utf8', stdio: 'pipe' })).toThrow();
  });

  it('says so plainly when nothing is held', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'holds-'));
    fs.writeFileSync(path.join(empty, 'b.tsv'), 'box\trow\tcol\twell\tconstruct\n> box b 9x9\n');
    expect(execFileSync('node', [bin, '--inventory', empty], { encoding: 'utf8' }))
      .toMatch(/nothing is held/);
  });

  it('does not write anything — there is no --release', () => {
    const before = fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
    run();
    for (const [f, was] of before) expect(fs.readFileSync(path.join(dir, f), 'utf8')).toBe(was);
  });

  it('reports the age as a number of days, in --json too', () => {
    const j = JSON.parse(run('--json'));
    expect(j.held).toBe(3);
    const a1 = j.shown.find((h) => h.well === 'A1');
    expect(typeof a1.days).toBe('number');
    expect(j.shown.find((h) => h.well === 'A3').days).toBe(null);
  });
});
