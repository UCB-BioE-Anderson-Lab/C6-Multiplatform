// src/biosafety/review/corpus.js
//
// What real work is there to measure a candidate row against? `docs/BIOSAFETY-BUILD.md` § 2.3.
//
// THIS FILE EXISTS TO PRODUCE A NUMBER THAT COULD KILL THE PLAN. The review design rests on
// showing a reviewer the experiments of their own that change if a row is wrong, and that rests
// on the experiment folders being machine readable enough to resolve a host. § 6 of the build
// document says so out loud: "step 2c will produce that number before any bulk row writing
// starts, and if it is low, § 2.3 weakens and the plan needs revisiting."
//
// So this scanner reports what it CANNOT read as carefully as what it can, and it keeps two
// counts apart that it would be convenient to merge:
//
//   parsed      the repository's own parser read the whole file
//   scanned     the parser refused, and a line scan still found a Transform step
//
// A host token from the second is worth having for a survey and is NOT evidence the file is
// usable by the module. Merging them would turn a known gap into a clean looking percentage,
// which is the specification's § 11 failure written in a different file.

import fs from 'node:fs';
import path from 'node:path';
import { parseCF } from '../../C6-Sim.js';

const CF_DIR = /construction files?/i;
const LINES = /\r\n|\r|\n/;

/** `Transform pAPAP2 (Mach1, Amp)` and its variants, for files the parser refuses. */
const TRANSFORM_LINE = /^\s*(?:re)?transform\b[^(]*\(\s*([^,)]+)/i;

/**
 * Read one construction file.
 *
 * @param {string} file absolute path
 * @returns {{file: string, status: 'parsed'|'scanned'|'unreadable', hosts: string[], steps: number, error: string|null}}
 */
export function readConstructionFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return { file, status: 'unreadable', hosts: [], steps: 0, error: err.message };
  }

  try {
    const cf = parseCF(text);
    const steps = cf?.steps || [];
    const hosts = steps
      .filter((s) => /transform/i.test(s.operation || ''))
      .map((s) => s.strain || s.host)
      .filter(Boolean);
    return { file, status: 'parsed', hosts, steps: steps.length, error: null };
  } catch (err) {
    // THE PARSER REFUSING IS A RESULT, NOT AN EXCEPTION TO SWALLOW. A line scan follows so the
    // survey can still count host tokens, and the status keeps the two apart.
    const hosts = [];
    for (const line of text.split(LINES)) {
      const hit = TRANSFORM_LINE.exec(line);
      if (hit) hosts.push(hit[1].trim());
    }
    return { file, status: 'scanned', hosts, steps: 0, error: String(err.message || err).split('\n')[0] };
  }
}

/**
 * Walk a corpus of experiment folders.
 *
 * @param {string} root a directory of experiment folders
 * @returns {{root: string, folders: object[], summary: object}}
 */
export function scanCorpus(root) {
  let names = [];
  try {
    names = fs.readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch (err) {
    return { root, folders: [], summary: { error: err.message, folders: 0 } };
  }

  const folders = names.map((name) => {
    const dir = path.join(root, name);
    const files = [];
    const walk = (d, depth) => {
      if (depth > 3) return;
      let entries = [];
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p, depth + 1);
        else if (/\.(txt|cf)$/i.test(e.name) && CF_DIR.test(path.basename(d))) files.push(p);
      }
    };
    walk(dir, 0);

    const read = files.map(readConstructionFile);
    const hosts = [...new Set(read.flatMap((r) => r.hosts))];
    return {
      name,
      files: files.length,
      parsed: read.filter((r) => r.status === 'parsed').length,
      scanned: read.filter((r) => r.status === 'scanned').length,
      hosts,
      errors: [...new Set(read.map((r) => r.error).filter(Boolean))],
    };
  });

  const withFiles = folders.filter((f) => f.files > 0);
  const withParse = folders.filter((f) => f.parsed > 0);
  const withHost = folders.filter((f) => f.hosts.length > 0);
  const tokens = {};
  for (const f of folders) for (const h of f.hosts) tokens[h] = (tokens[h] || 0) + 1;

  return {
    root,
    folders,
    summary: {
      folders: folders.length,
      withConstructionFiles: withFiles.length,
      withAParsedFile: withParse.length,
      withAHostToken: withHost.length,
      files: folders.reduce((n, f) => n + f.files, 0),
      parsed: folders.reduce((n, f) => n + f.parsed, 0),
      scanned: folders.reduce((n, f) => n + f.scanned, 0),
      hostTokens: tokens,
      distinctHostTokens: Object.keys(tokens).length,
    },
  };
}

export default { scanCorpus, readConstructionFile };
