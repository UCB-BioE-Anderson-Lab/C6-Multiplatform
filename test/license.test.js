/**
 * One licence, said the same way everywhere.
 *
 * WHY THIS EXISTS. The LICENSE file held eighteen bytes, the words "Apache License 2.0", with no
 * licence text under them, while package.json, the README, the front page's footer and the two
 * generated pages all said MIT. A reviewer reading the repository was told one thing and a
 * reader of the site another, and neither was told what the terms actually were. The file name
 * is what a court, GitHub and npm read, so it is the one that has to be right.
 *
 * The holder is the University, not the author: this is work done at Berkeley. If that line ever
 * needs to be the formal name the Regents use, change it here and in README.md together.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SAYS_SO = ['README.md', 'index.html', 'tools.html', 'prompts.html'];

describe('the licence', () => {
  it('LICENSE holds the MIT text, not just its name', () => {
    const text = read('LICENSE');
    expect(text.startsWith('MIT License')).toBe(true);
    expect(text).toMatch(/Copyright \(c\) \d{4}(-\d{4})? \S/);
    // The two clauses that make it a licence rather than a label.
    expect(text).toContain('Permission is hereby granted, free of charge');
    expect(text).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
    expect(text.length).toBeGreaterThan(1000);
  });

  it('every other statement of it agrees', () => {
    expect(JSON.parse(read('package.json')).license).toBe('MIT');
    for (const f of SAYS_SO) expect(read(f), `${f} does not say MIT`).toMatch(/\bMIT\b/);
  });

  it('nothing still claims Apache', () => {
    for (const f of ['LICENSE', 'package.json', ...SAYS_SO]) {
      expect(read(f), `${f} still mentions Apache`).not.toMatch(/Apache/i);
    }
  });
});
