/**
 * The numbers written into the project page are the numbers in the generated index.
 *
 * WHY THIS EXISTS. index.html states counts in its prose: how many functions an area holds, how
 * many of them run in the browser, how many commands there are, how many agent runs are
 * published. Every one of those was true when it was typed and goes stale silently, which is the
 * same failure § 3.2's generated table was built to stop. A reviewer caught two of them live,
 * "All 0 functions in images and verification" and "The 1 commands", because nothing checked.
 *
 * The page keeps prose rather than placeholders on purpose: it is read by people, and a sentence
 * reads better than a template. The cost of that choice is this test.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const tools = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/site/tools.json'), 'utf8'));
const prompts = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/site/prompts.json'), 'utf8'));

const everyCommand = () => fs.readdirSync(path.join(ROOT, 'bin')).filter((f) => /^c6-[a-z]+$/.test(f));

const byTitle = new Map(tools.areas.map((a) => [a.title.toLowerCase(), a]));
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve'];

describe('the counts on the project page', () => {
  it('every "All N functions in X" link matches the index', () => {
    const rows = [...index.matchAll(/All (\d+) functions in ([a-z ]+?)<\/a>/g)];
    expect(rows.length).toBeGreaterThan(5);
    for (const [, n, title] of rows) {
      const area = byTitle.get(title);
      expect(area, `no area titled "${title}"`).toBeTruthy();
      expect(area.functions.length, `functions in ${title}`).toBe(Number(n));
      // A row claiming zero functions is the bug this file was written for: the area is there,
      // the functions are Python, and the link must say so rather than advertise nothing.
      expect(area.functions.length, `${title} has no JS functions to link to`).toBeGreaterThan(0);
    }
  });

  it('the function totals in § "What it is" match the index', () => {
    const fns = tools.areas.reduce((t, a) => t + a.functions.length, 0);
    const runnable = tools.areas.reduce((t, a) => t + a.functions.filter((f) => f.runnable).length, 0);
    expect(index).toContain(`All ${fns}\n          exported functions`);
    expect(index).toContain(`${runnable} of them run in a box`);
  });

  it('the command count is the number of bin/c6-* commands', () => {
    const n = everyCommand().length;
    const TENS = ['', 'ten', 'twenty', 'thirty', 'forty', 'fifty'];
    const word = n < 13 ? WORDS[n]
      : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${WORDS[n % 10]}` : ''}`;
    const shown = `${word[0].toUpperCase()}${word.slice(1)} commands today`;
    expect(index, `expected "${shown}"`).toContain(shown);
  });

  // THEY ARE CAPABILITIES, NOT COMMANDS. The page called each area's entries commands while also
  // saying there are thirty commands, which are the files in bin/. Two reviewers read the two
  // sentences together and reported them as a contradiction, one of them naming the pair ("Thirty
  // commands today" against "The 4 commands"). The index's own word is used, everywhere.
  it('every "The N capabilities" link matches the index', () => {
    const rows = [...index.matchAll(/The (\d+) capabilities[^<]*<\/a>/g)];
    expect(rows.length).toBeGreaterThan(3);
    const counts = tools.areas.map((a) => a.capabilities.length);
    for (const [, n] of rows) expect(counts, `no area has ${n} capabilities`).toContain(Number(n));
    expect(index, 'an area\'s capabilities must not be called commands')
      .not.toMatch(/The \d+ commands/);
  });

  // The tool page's own description carries the totals and nothing generated it.
  it('the tools page description matches the index', () => {
    const page = fs.readFileSync(path.join(ROOT, 'tools.html'), 'utf8');
    const caps = tools.areas.reduce((t, a) => t + a.capabilities.length, 0);
    const fns = tools.areas.reduce((t, a) => t + a.functions.length, 0);
    const runnable = tools.areas.reduce((t, a) => t + a.functions.filter((f) => f.runnable).length, 0);
    expect(page).toContain(`${caps} capabilities that do a whole job`);
    expect(page).toContain(`${fns} functions, ${runnable} of which run here`);
  });

  it('the published agent runs are counted correctly in both pages', () => {
    const n = prompts.runs.length;
    const word = WORDS[n];
    expect(index).toContain(`${word[0].toUpperCase()}${word.slice(1)} documented agent runs`);
    expect(index).toContain(`Read the ${word} runs`);
    const page = fs.readFileSync(path.join(ROOT, 'prompts.html'), 'utf8');
    expect(page).toContain(`${word[0].toUpperCase()}${word.slice(1)} prompts`);
  });
});
