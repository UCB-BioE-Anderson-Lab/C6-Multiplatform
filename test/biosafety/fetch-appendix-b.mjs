#!/usr/bin/env node
// test/biosafety/fetch-appendix-b.mjs
//
// Fetches NIH Guidelines Appendix B and writes it to
// src/biosafety/data/nih-guidelines-2024-appendix-b.json.
//
//   node test/biosafety/fetch-appendix-b.mjs
//
// NOTHING HERE IS TYPED OUT BY HAND, and that is the point. A risk group table transcribed by a
// model is a table that looks exactly like a correct one and cannot be checked without reading
// the source again. This script takes the bytes, records their hash and the date, and every line
// in the output can be found in those bytes.
//
// It covers Appendix B-I and the BACTERIAL list of B-II-A only. Viruses, fungi, parasites and
// Risk Groups 3 and 4 are NOT fetched, and the output says so, because a table that is silently
// partial is worse than one that is openly small.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const URL_ = 'https://osp.od.nih.gov/wp-content/uploads/NIH_Guidelines.htm';
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname),
  '../../src/biosafety/data/nih-guidelines-2024-appendix-b.json');

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

// THE PUBLISHED FILE IS UTF-16LE WITH UTF-8 REPLACEMENT CHARACTERS SPLICED INTO IT, four bytes
// at a time (EF BF BD 00), where non-breaking spaces used to be. Read as UTF-16 those become the
// pair U+BFEF U+00BD, and a few drift out of alignment into other code points. They sit inside
// headings, so leaving them in means no section can be found. They are replaced with the space
// they once were, and `test/biosafety-appendix-b.test.js` checks the result against text read
// independently out of a browser, so this cleanup cannot quietly eat real words.
const MOJIBAKE = /[\uBFEF\u00BD\uBDBF\uEFBD\u30BD\u03BD\uFFFD]+/g;

/** Word-exported HTML puts tags inside words, so tags are dropped before any matching. */
function toText(html) {
  return html
    .replace(MOJIBAKE, ' ')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/\s*(p|div|tr|h[1-6]|li)\s*>/gi, '\n')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENTITIES ? ENTITIES[n.toLowerCase()] : m))
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n{2,}/g, '\n');
}

const res = await fetch(URL_, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible)' } });
if (!res.ok) { console.error(`fetch failed: ${res.status}`); process.exit(1); }

// THE DOCUMENT IS UTF-16LE WITH A BYTE ORDER MARK, exported from Word. Decoded as UTF-8 it
// yields a megabyte of plausible looking text in which not one section heading can be found,
// which is a good illustration of why this script refuses rather than writing what it got.
const buf = Buffer.from(await res.arrayBuffer());
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const utf16 = buf.length > 1 && buf[0] === 0xff && buf[1] === 0xfe;
const html = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(buf);
const text = toText(html);

const must = (re, what) => {
  const m = re.exec(text);
  if (!m) { console.error(`NOT FOUND in the fetched document: ${what}. Refusing to write a partial table.`); process.exit(1); }
  return m;
};

const preamble = must(/APPENDIX\s+B\.\s*CLASSIFICATION OF HUMAN ETIOLOGIC\s+AGENTS ON THE BASIS OF HAZARD([\s\S]*?)Appendix\s+B\s*-\s*Table\s+1/i, 'the Appendix B preamble');
const bI = must(/Appendix\s+B-I\.\s*Risk\s+Group\s+1\s*\(RG1\)\s*Agents([\s\S]*?)Appendix\s+B-II\.\s*Risk\s+Group\s+2/i, 'Appendix B-I');
const bIIA = must(/Appendix\s+B-II-A\.\s*Risk\s+Group\s+2\s*\(RG2\)[^\n]*\n([\s\S]*?)Appendix\s+B-II-B/i, 'the Appendix B-II-A bacterial list');
const effective = must(/April\s+20\d\d/i, "the document's own date");

// Word wraps its prose at hard line breaks. Joining them changes no word; it only undoes the
// wrapping, so a sentence can be matched and read.
const clean = (s) => s.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
const entries = bIIA[1]
  .split(/\n(?=--)/)
  .map((s) => s.trim())
  .filter((s) => s.startsWith('--'))
  .map((s) => s.replace(/^--\s*/, '').replace(/\s*\n\s*/g, ' ').trim())
  .filter(Boolean);

if (entries.length < 40) {
  console.error(`only ${entries.length} bacterial entries found; expected the full list. Refusing to write.`);
  process.exit(1);
}

const doc = {
  source: {
    name: 'NIH Guidelines for Research Involving Recombinant or Synthetic Nucleic Acid Molecules',
    short: 'nih-2024',
    version: effective[0],
    url: URL_,
    retrieved: new Date().toISOString().slice(0, 10),
    sha256: sha,
    how: 'fetched by test/biosafety/fetch-appendix-b.mjs, tags stripped, sections cut by the regexes in that file. No line was typed out by hand',
  },
  covers: ['Appendix B preamble', 'Appendix B-I (Risk Group 1)', 'Appendix B-II-A (Risk Group 2, bacterial)'],
  does_not_cover: [
    'Appendix B-II-B through B-II-D (fungal, parasitic, viral Risk Group 2)',
    'Appendix B-III (Risk Group 3) and Appendix B-IV (Risk Group 4), every kind',
    'Appendix C exemptions, which are a different question from a risk group',
    'every regime other than the NIH Guidelines',
  ],
  preamble: clean(`APPENDIX B. CLASSIFICATION OF HUMAN ETIOLOGIC AGENTS ON THE BASIS OF HAZARD${preamble[1]}`),
  risk_group_1: clean(bI[1]),
  risk_group_2_bacterial: { heading: 'Appendix B-II-A. Risk Group 2 (RG2) - Bacterial Agents Including Chlamydia', entries },
};

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
console.log(JSON.stringify({ wrote: out, version: doc.source.version, entries: entries.length, sha256: sha.slice(0, 12) }, null, 1));
