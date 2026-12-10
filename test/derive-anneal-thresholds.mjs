// Where the Tm floor and the ambiguity threshold come from (stage 3 of the PCR
// port). Run: node test/derive-anneal-thresholds.mjs
//
// CFS's 40 C / 55 C were fitted to CFS's own empirical Tm. C6-Tm.js now uses
// SantaLucia 1998 nearest-neighbour, so the thresholds have to be re-measured
// on the SAME corpus. This script prints the two populations:
//
//   KNOWN GOOD  the intended site of every oligo in test/pcr-corpus.test.js
//               (the site the expected product is built from).
//   KNOWN BAD   every OTHER exact 6-nt seed hit of those same oligos on those
//               same templates: real decoys the algorithm must reject.
//
// The floor goes below the coldest known-good and above as much of the decoy
// population as that allows; the ambiguity threshold goes above the hottest
// decoy. Conservative tie-break (Chris, msg 1a2612aa84e0258e): of two
// defensible values take the one that calls FEWER sites annealed.
import fs from 'node:fs';
import { findAnnealSite, SEED_LENGTH, MIN_SEED_START, ALIGN_WINDOW } from '../src/C6-Anneal.js';
import { tm } from '../src/C6-Tm.js';
import { smithWatermanGotoh } from '../src/C6-Anneal.js';
import { revcomp } from '../src/C6-Seq.js';

const src = fs.readFileSync(new URL('./pcr-corpus.test.js', import.meta.url), 'utf8');

// Each case is `it[.fails]('name', () => { ... })`; pull the fwd/rev/template
// literals out of its body. Crude, and it only has to work on this one file.
const cases = [];
const re = /it(?:\.fails)?\('([^']+)',\s*\(\)\s*=>\s*\{([\s\S]*?)\n  \}\);/g;
let m;
while ((m = re.exec(src)) !== null) {
  const [, name, body] = m;
  const fwd = /const fwd = '([^']*)'/.exec(body);
  const rev = /const rev = '([^']*)'/.exec(body);
  const templates = [...body.matchAll(/(?:dsDNA|plasmid)\('([ACGTacgtNnRrYySsWwKkMmBbVvDdHh]+)'\)/g)]
    .map((t) => t[1].toUpperCase());
  if (!fwd || !rev || !templates.length) continue;
  cases.push({ name, fwd: fwd[1].toUpperCase(), rev: rev[1].toUpperCase(), templates });
}

/** Every exact seed hit of an oligo on a strand, with its Tm, as the site scan does. */
function allSites(oligo, template) {
  const seed = oligo.slice(-SEED_LENGTH);
  const U = 'U'.repeat(SEED_LENGTH);
  const out = [];
  let p = template.indexOf(seed, MIN_SEED_START);
  while (p !== -1) {
    let a = oligo.slice(0, -SEED_LENGTH) + U;
    let b = template.slice(0, p) + U;
    a = a.slice(Math.max(0, a.length - ALIGN_WINDOW));
    b = b.slice(Math.max(0, b.length - ALIGN_WINDOW));
    const aln = smithWatermanGotoh(a, b);
    if (aln && aln.alignedA.length >= SEED_LENGTH) {
      const s1 = aln.alignedA.split(''), s2 = aln.alignedB.split('');
      for (let k = 0; k < SEED_LENGTH; k++) {
        s1[s1.length - SEED_LENGTH + k] = seed[k];
        s2[s2.length - SEED_LENGTH + k] = seed[k];
      }
      out.push({ index: p + SEED_LENGTH - 1, tm: tm(s1.join(''), s2.join('')) });
    }
    p = template.indexOf(seed, p + 1);
  }
  return out;
}

const good = [], bad = [];
for (const c of cases) {
  for (const [which, oligo] of [['fwd', c.fwd], ['rev', c.rev]]) {
    for (const t of c.templates) {
      // An oligo anneals on ONE strand of a template. The best site over both
      // strands is the intended one; every other hit, including every hit on
      // the wrong strand, is a decoy the algorithm must reject.
      const sites = [];
      for (const [sense, strand] of [['+', t], ['-', revcomp(t)]])
        for (const s of allSites(oligo, strand)) sites.push({ case: c.name, which, sense, ...s });
      if (!sites.length) continue;
      const top = sites.reduce((x, y) => (y.tm > x.tm ? y : x));
      good.push(top);
      for (const s of sites) if (s !== top) bad.push(s);
    }
  }
}

const fin = (xs) => xs.map((x) => x.tm).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
const g = fin(good), b = fin(bad);
const pct = (xs, q) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(q * xs.length))] : NaN);

console.log(`cases parsed: ${cases.length}`);
console.log(`KNOWN GOOD n=${g.length}  min=${g[0]?.toFixed(1)}  p10=${pct(g,0.1)?.toFixed(1)}  median=${pct(g,0.5)?.toFixed(1)}  max=${g[g.length-1]?.toFixed(1)}`);
console.log(`DECOYS     n=${b.length}  min=${b[0]?.toFixed(1)}  median=${pct(b,0.5)?.toFixed(1)}  p90=${pct(b,0.9)?.toFixed(1)}  max=${b[b.length-1]?.toFixed(1)}`);
console.log('\ncoldest 8 known-good:');
for (const x of good.filter((x) => Number.isFinite(x.tm)).sort((p, q) => p.tm - q.tm).slice(0, 8))
  console.log(`  ${x.tm.toFixed(1)}  ${x.case} ${x.which}${x.sense} @${x.index}`);
console.log('\nhottest 8 decoys:');
for (const x of bad.filter((x) => Number.isFinite(x.tm)).sort((p, q) => q.tm - p.tm).slice(0, 8))
  console.log(`  ${x.tm.toFixed(1)}  ${x.case} ${x.which}${x.sense} @${x.index}`);
for (const f of [40, 45, 50, 55]) {
  console.log(`floor ${f}: good kept ${g.filter((v) => v >= f).length}/${g.length}, decoys admitted ${b.filter((v) => v >= f).length}/${b.length}`);
}
