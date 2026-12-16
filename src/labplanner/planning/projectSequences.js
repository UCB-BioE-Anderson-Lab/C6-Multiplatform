// projectSequences.js — resolve a construction file's named inputs across a whole project.
//
//     import { projectSequences } from '.../projectSequences.js';
//     const { oligos, plasmids, sources } = projectSequences('/path/to/project');
//
// WHY THIS IS PROJECT-WIDE AND NOT PER-EXPERIMENT. A construction file names its inputs and
// says nothing about where they live, because in a real lab they live wherever they were made:
// SynThera's `Construction of pGhost16.txt` takes `pBACr899` from SLIP4 and `pGhost12-A` from
// SLIP3, two folders apart. Anything that resolves only within the experiment folder reports
// the other input as missing, which is a false finding about a file that is correct.
//
// WHERE SEQUENCES ACTUALLY ARE — all four of these, because each holds some that no other does:
//
//   *.seq / *.gb / *.gbk / *.ape   plasmid maps, one per file, named by the file
//   *_oligos.txt                   the ordering sheet: name, sequence, scale, purification
//   the workbook's `sequences` tab a labsheet's own list of what it uses
//   the workbook's `construction`  SLIP5 keeps whole sequences inline beside the operations
//
// THE THIRD AND FOURTH ARE THE ONES A TOOL FORGETS, and forgetting them is silent. `G00101` and
// `s101R` — the universal sequencing pair SynThera uses everywhere — exist in NO `_oligos.txt`
// at all. A resolver reading only files on disk finds every other oligo, finds those two
// missing, and reports a correct construction file as broken.
import { isOligoFile, readOligoFile } from '../../models/oligo.js';
import { parseGenbank, looksLikeGenbank } from '../../models/genbank/read.js';
import { parseSequence } from '../../models/sequence.js';
import { isPoolFile, readPool } from '../../verbs/library/readPool.js';
import { LINES } from '../../C6-Utils.js';

// NODE'S FILE SYSTEM, LOADED ONLY WHERE THERE IS ONE. `projectSequences` walks a directory;
// `preambleFor` and `addWorkbookSequences` are pure, and `preambleFor` is what the planning path
// imports. An unconditional `import fs from 'fs'` made the whole module unloadable in a browser
// and took them with it: the front page's planner demo failed on a CORS error about `node:fs`,
// two imports from anything that reads a file. Same shape as `labplanner/rules/lib.js`.
let fs = null;
let path = null;
if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  ({ default: fs } = await import('node:fs'));
  ({ default: path } = await import('node:path'));
}

const MAPS = /\.(seq|gb|gbk|gcc|ape)$/i;
const DNA = /^[ACGTRYSWKMBDHVN]+$/i;

function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/**
 * Find every oligo and plasmid sequence in a project, across all four places they live: plasmid
 * maps, ordering sheets, extracted workbook tables and inline declarations. Inputs live
 * wherever they were made, so this is project-wide by necessity.
 */
export function projectSequences(root) {
  if (!fs) throw new Error('projectSequences: walking a project needs Node’s file system, and '
                           + 'there is none here. `preambleFor` works anywhere.');
  const oligos = {}, plasmids = {}, sources = {};
  // **A STENCIL IS A PLASMID AS FAR AS THE SIMULATOR IS CONCERNED**, and that is the whole point.
  // JCA, 2026-09-13: *"the CF simulation code will need simple N's to work, and it would be a lot
  // of work to change that. So, I wouldn't get fancy with this."* So the sequence goes in
  // `plasmids` with everything else and `simCF` never learns the word; what lives here is only
  // what the SHEET needs to report honestly — how long the variable span really runs.
  const stencils = {};
  const note = (bag, name, seq, where) => {
    if (!name || !seq) return;
    // FIRST DEFINITION WINS, AND A CONFLICT IS RECORDED RATHER THAN RESOLVED. Two files
    // disagreeing about one name is a finding about the project, not something a resolver
    // should quietly pick a side in.
    const key = name.trim();
    if (bag[key] && bag[key].toUpperCase() !== seq.toUpperCase()) {
      (sources[key] ||= []).push(where + ' (CONFLICTS)');
      return;
    }
    bag[key] = seq;
    (sources[key] ||= []).push(where);
  };

  // **A POOL IS A NAMED DNA LIKE ANY OTHER**, which is the whole of JCA's ruling on this: nothing
  // in a construction file changes, only what the name resolves to. So pools are collected here
  // beside plasmids and oligos, and a caller that does not know about libraries still gets a
  // sequence for `Tlib3` — the skeleton, with an N-run at each slot's mean span.
  const pools = {};

  for (const p of walk(root)) {
    const base = path.basename(p);
    // Checked BEFORE the map branch, because a pool file IS a .gb and would otherwise be read as
    // an ordinary plasmid — sequence right, every slot silently gone.
    if (MAPS.test(base)) {
      let poolText = '';
      try { poolText = fs.readFileSync(p, 'utf8'); } catch { /* unreadable; the map branch says so */ }
      if (poolText && isPoolFile(poolText)) {
        try {
          const pool = readPool(p);
          if (pool) {
            pools[pool.name] = pool;
            note(plasmids, pool.name, pool.sequence, path.relative(root, p));
            continue;
          }
        } catch (e) {
          // A BROKEN POOL IS NOT A MISSING ONE. Swallowing this would report the name as simply
          // absent, and somebody would go looking for a file that is right there and malformed.
          (sources[path.basename(p).replace(/\.[^.]*$/, '')] ||= []).push(
            path.relative(root, p) + ' (POOL UNREADABLE: ' + e.message.split('\n')[0] + ')');
          continue;
        }
      }
    }
    if (MAPS.test(base)) {
      const name = base.replace(/\.[^.]*$/, '').split(' ')[0];
      const where = path.relative(root, p);
      let text;
      try { text = fs.readFileSync(p, 'utf8'); }
      catch (e) { (sources[name] ||= []).push(`${where} (UNREADABLE: ${e.message.split('\n')[0]})`); continue; }
      try {
        // **`.seq` IS TWO FORMATS AND THE NAME DOES NOT SAY WHICH.** ApE writes GenBank into
        // `.seq`; a sequencing facility writes a raw read into `.seq`. Pimar holds 397 of the
        // first and 433 of the second. This read every one of them as GenBank, so every read
        // threw and fell into the empty catch below — 433 sequences that are in the project and
        // resolve to nothing, silently, which is the shape of failure this file exists to stop.
        const g = looksLikeGenbank(text) ? parseGenbank(text) : parseSequence(text, base);
        const s = g.sequence || (g.data && g.data.sequence);
        if (!s) throw new Error('no sequence in it');
        note(plasmids, name, s, where);
      } catch (e) {
        // A MAP THAT WILL NOT PARSE IS NAMED, NOT DROPPED. The empty catch that used to be here
        // made "this file is malformed" and "there is no such file" produce the same answer —
        // nothing at all — and sent people looking for a file that was sitting right there.
        (sources[name] ||= []).push(`${where} (UNPARSEABLE: ${String(e.message || e).split('\n')[0]})`);
      }
      continue;
    }
    // Sequences extracted from labsheet workbooks — see render/workbook-sequences.py. A
    // generic filename convention, so the resolver never learns which project it is reading.
    if (/_sequences\.tsv$/i.test(base)) {
      for (const line of fs.readFileSync(p, 'utf8').split(LINES)) {
        if (line.startsWith('#')) continue;
        const c = line.split('\t');
        if (c.length >= 2 && DNA.test((c[1] || '').trim())) {
          const kind = (c[2] || '').trim().toLowerCase();
          note(kind === 'plasmid' || kind === 'stencil' || c[1].trim().length > 200
                 ? plasmids : oligos,
               c[0], c[1].trim(), path.relative(root, p));
          // `span=138-152` and an optional `n=30`, in the fourth column. Free text, because the
          // alternative is a schema for four numbers.
          if (kind === 'stencil') {
            const extra = (c[3] || '').trim();
            const sp = extra.match(/span=(\d+)-(\d+)/i);
            const n = extra.match(/\bn=(\d+)/i);
            stencils[c[0]] = {
              // The N-run the string itself carries. Every product length is this plus a constant,
              // so one simulation and these three numbers give the whole range by arithmetic.
              ns: ((c[1].trim().match(/N/gi) || []).length),
              ...(sp ? { min: Number(sp[1]), max: Number(sp[2]) } : {}),
              ...(n ? { members: Number(n[1]) } : {}),
            };
          }
        }
      }
      continue;
    }
    // `isOligoFile` AND NOT A SECOND PATTERN. This read `/_oligos\.txt$/i`, which requires the
    // name to END in `_oligos.txt` — so `gold_oligos.txt` and `cr_reconstruction_oligos.txt`
    // loaded and `oligo_CBA-Ligase1.txt` never had, in the whole life of that experiment. Its
    // three probe PCRs could not simulate, so no thermocycler program could be computed, so
    // `c6-labplan` refused to write a workbook — and the error said "the template's sequence is
    // not in the project", which was the one thing that WAS there.
    //
    // `src/models/oligo.js` already owned the right rule: a name containing "oligo" or "primer",
    // with a known or absent extension. Two sites holding one question, and the narrower one was
    // load-bearing. Found 2026-09-18 trying to compile the ligase probes.
    // AND THE ROWS ARE READ BY `readOligoLine`, NOT BY A SECOND SPLIT. The paragraph above is
    // about two sites holding the question of WHICH FILE is an oligo file; this loop was a
    // second site holding the question of what a ROW is, and it had the same outcome. It split
    // on tab alone, so a comma separated ordering sheet, which `isOligoFile` accepts by name and
    // extension, loaded as zero oligos and the construction file then failed with "sequence
    // data is missing". `src/models/oligo.js` already owned the row grammar, including scale,
    // purification and the dialects. Found 2026-12-16 on a 140L submission whose sheet was
    // saved out of Google Sheets as CSV.
    if (isOligoFile(base)) {
      const { records } = readOligoFile(p, fs.readFileSync(p, 'utf8'));
      for (const r of records) {
        if (DNA.test(r.sequence)) note(oligos, r.name, r.sequence, path.relative(root, p));
      }
    }
  }
  return { oligos, plasmids, sources, stencils, pools };
}

// Sequences held INSIDE a labsheet workbook. Kept separate because reading .xlsx needs a
// dependency this toolkit does not have in JavaScript — the caller extracts the rows (the
// Python side of the renderer already does) and hands them over as [name, sequence] pairs.
/**
 * Add sequences that live inside a labsheet workbook to a resolver's tables, classifying by
 * declared kind or by length.
 */
export function addWorkbookSequences({ oligos, plasmids, sources, stencils, pools }, rows, where) {
  for (const [name, seq, kind] of rows) {
    if (!name || !seq || !DNA.test(String(seq).trim())) continue;
    const bag = (kind === 'plasmid' || String(seq).length > 200) ? plasmids : oligos;
    if (!bag[name.trim()]) { bag[name.trim()] = String(seq).trim(); (sources[name.trim()] ||= []).push(where); }
  }
  return { oligos, plasmids, sources, stencils: stencils || {}, pools: pools || {} };
}

// The `oligo <name> <seq>` / `plasmid <name> <seq>` lines a construction file needs in order to
// simulate. Only what the CF actually mentions, so the preamble stays readable.
/**
 * The oligo and plasmid declarations a construction file needs in order to simulate — only the
 * names it actually mentions, so the preamble stays readable.
 */
export function preambleFor(cfText, { oligos, plasmids }) {
  const named = new Set(cfText.split(LINES).flatMap((l) => l.split('\t')).map((s) => s.trim()).filter(Boolean));
  const lines = [];
  for (const [n, s] of Object.entries(oligos)) if (named.has(n)) lines.push(`oligo\t${n}\t${s}`);
  for (const [n, s] of Object.entries(plasmids)) if (named.has(n)) lines.push(`plasmid\t${n}\t${s}`);
  return lines.join('\n');
}
