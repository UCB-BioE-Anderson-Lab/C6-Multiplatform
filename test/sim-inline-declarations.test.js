import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'c6-sim');

// WHY. `c6-sim` reports the inputs a construction file names that have no sequence anywhere, so
// that "a step failed" and "an input was never found" are told apart. It built that list from
// the project's files and the file's own products, and SKIPPED declaration lines outright — so
// an oligo declared on the very line above the PCR that uses it was reported as having no
// sequence anywhere in the project. parseCF has always honoured inline declarations; only the
// reporting disagreed.
//
// Found 2026-12-16 on a 140L ortholog scan that declares its two primers inside each of seven
// construction files: twenty one findings, every one of them false, around the single real one.
describe('c6-sim and inline declarations', () => {
  function project(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c6-inline-'));
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), body);
    }
    return dir;
  }

  function sim(dir, file) {
    try {
      return execFileSync(BIN, [path.join(dir, file), '--project', dir],
                          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { return (e.stdout || '') + (e.stderr || ''); }
  }

  const template = 'ATGGCTGACAAAAAAGCGCA' + 'GGCATTACTGACTGCATGCA'.repeat(8)
                   + 'TCTCGGTGGAAAAACGCTGA';

  it('does not report an oligo the file declares itself', () => {
    const cf = [
      'PCR\tfwd\trev\ttmpl\tproduct',
      'oligo\tfwd\tATGGCTGACAAAAAAGCGCA',
      'oligo\trev\tTCAGCGTTTTTCCACCGAGA',
    ].join('\n');
    const dir = project({
      'Construction_x.txt': cf,
      'tmpl.gb': `LOCUS       tmpl  ${template.length} bp    DNA     linear\nORIGIN\n        1 ${template.toLowerCase()}\n//\n`,
    });
    // Exit 1 means a STEP failed, which is not what this test is about: the claim is only that
    // the two declared oligos are not listed as having no sequence anywhere.
    const out = sim(dir, 'Construction_x.txt');
    expect(out).not.toMatch(/no sequence anywhere in the project.*fwd/);
    expect(out).not.toMatch(/no sequence anywhere in the project.*rev/);
  });

  it('still reports an input that genuinely is nowhere', () => {
    const cf = [
      'PCR\tfwd\trev\tabsent_template\tproduct',
      'oligo\tfwd\tATGGCTGACAAAAAAGCGCA',
      'oligo\trev\tTCAGCGTTTTTCCACCGAGA',
    ].join('\n');
    const dir = project({ 'Construction_y.txt': cf });
    const out = sim(dir, 'Construction_y.txt');
    expect(out).toMatch(/absent_template/);
  });
});
