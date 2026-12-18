#!/usr/bin/env node
// test/biosafety/corpus-report.mjs
//
// Writes CORPUS.md: what the real experiment corpus can and cannot tell a reviewer.
// Step 2c of docs/BIOSAFETY-BUILD.md, and the number that was allowed to kill the plan.
//
//   node test/biosafety/corpus-report.mjs ~/Documents/GitHub/Pimar/experiments
//
// The corpus lives outside this repository, so the report is committed and the scan is not.

import fs from 'node:fs';
import path from 'node:path';
import { scanCorpus } from '../../src/biosafety/review/corpus.js';

const root = process.argv[2];
if (!root) {
  console.error('usage: corpus-report.mjs <directory of experiment folders>');
  process.exit(2);
}

const r = scanCorpus(root);
const s = r.summary;
const today = new Date().toISOString().slice(0, 10);
const tokens = Object.entries(s.hostTokens).sort((a, b) => b[1] - a[1]);

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : 'n/a');

const lines = [];
lines.push('# What the real corpus can tell a reviewer');
lines.push('');
lines.push(`Built by \`test/biosafety/corpus-report.mjs\` over \`${root.replace(process.env.HOME || '~', '~')}\`, ${today}.`);
lines.push('');
lines.push('Step 2c of `docs/BIOSAFETY-BUILD.md`. The review plan rests on showing a reviewer the');
lines.push('experiments of their own that change if a row is wrong, which rests on those experiments');
lines.push('being readable. § 6 of that document said this number was allowed to kill the plan.');
lines.push('');
lines.push('What the counts below mean, and what they changed, is written there: § 5.1 and § 6.');
lines.push('');
lines.push('## The counts');
lines.push('');
lines.push('| | |');
lines.push('|---|---|');
lines.push(`| experiment folders | ${s.folders} |`);
lines.push(`| with a construction file | ${s.withConstructionFiles} (${pct(s.withConstructionFiles, s.folders)}) |`);
lines.push(`| with a file this repository's parser reads whole | ${s.withAParsedFile} (${pct(s.withAParsedFile, s.folders)}) |`);
lines.push(`| with a host token found at all | ${s.withAHostToken} (${pct(s.withAHostToken, s.folders)}) |`);
lines.push(`| construction files | ${s.files} |`);
lines.push(`| parsed whole | ${s.parsed} (${pct(s.parsed, s.files)}) |`);
lines.push(`| refused by the parser, host found by line scan | ${s.scanned} (${pct(s.scanned, s.files)}) |`);
lines.push(`| **distinct host tokens in the whole corpus** | **${s.distinctHostTokens}** |`);
lines.push('');
lines.push('Host tokens, with the number of construction files naming each:');
lines.push('');
for (const [tok, n] of tokens) lines.push(`- \`${tok}\`: ${n}`);
lines.push('');
lines.push('## Folders');
lines.push('');
lines.push('| folder | files | parsed | host tokens |');
lines.push('|---|---|---|---|');
for (const f of r.folders.filter((f) => f.files > 0)) {
  lines.push(`| ${f.name} | ${f.files} | ${f.parsed} | ${f.hosts.map((h) => `\`${h}\``).join(', ') || 'none'} |`);
}
lines.push('');
lines.push(`${r.folders.filter((f) => f.files === 0).length} folders hold no construction file and are not listed.`);
lines.push('');
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'CORPUS.md'), lines.join('\n'));
console.log(JSON.stringify(s, null, 1));
