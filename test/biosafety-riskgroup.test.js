/**
 * The risk group answer is Appendix B's answer, or it is a refusal.
 *
 * **THE ASSERTION THAT MATTERS IS `Escherichia coli` BEING UNDETERMINED.** Appendix B-II-A lists
 * "Escherichia coli - all enteropathogenic, enterotoxigenic, enteroinvasive and strains bearing
 * K1 antigen", which is SOME E. coli. Reading that entry as the species makes every laboratory
 * strain Risk Group 2. Reading its absence as safety makes every laboratory strain Risk Group 1,
 * which is what Appendix B-I forbids in so many words: *"Those agents not listed in Risk Groups
 * (RGs) 2, 3 and 4 are not automatically or implicitly classified in RG1."*
 *
 * Both readings are one line of plausible code away, and both produce a confident answer with a
 * real citation under it. That is the failure these tests exist for.
 */
import { describe, it, expect } from 'vitest';
import { riskGroup, riskGroupOfScope, loadTable, coverage, askedName } from '../src/biosafety/riskGroup.js';

const table = loadTable();
const answer = (n) => riskGroup(n).answer;

describe('the table came from the source, and says where', () => {
  it('carries a URL, a retrieval date, the version and a hash of what was fetched', () => {
    for (const f of ['url', 'retrieved', 'version', 'sha256', 'name']) {
      expect(table.source[f], `source.${f}`).toBeTruthy();
    }
    expect(table.source.url).toMatch(/^https:\/\/osp\.od\.nih\.gov\//);
    expect(table.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(table.source.version).toMatch(/\d{4}/);
  });

  it('says what it does not cover, because a silently partial table is worse than a small one', () => {
    expect(table.does_not_cover.length).toBeGreaterThan(2);
    expect(table.does_not_cover.join(' ')).toMatch(/Risk Group 3/);
  });

  it('holds the Appendix B-I conditional in the source\'s own words', () => {
    // If this ever drifts, the table was edited by hand and the whole chain is broken.
    expect(table.risk_group_1).toContain('does not possess a complete lipopolysaccharide');
    expect(table.risk_group_1).toContain('not automatically or implicitly classified in RG1');
    expect(table.preamble).toContain('mutated, recombined, and non-pathogenic species and strains are not considered');
  });

  it('holds the whole bacterial list', () => {
    expect(table.risk_group_2_bacterial.entries.length).toBe(45);
    expect(table.risk_group_2_bacterial.entries[0]).toMatch(/^Acinetobacter baumannii/);
  });
});

describe('a laboratory strain is not in Appendix B and the answer says so', () => {
  it('Mach1 is not determined', () => {
    const r = riskGroup('Mach1');
    expect(r.answer).toBe('cannot-determine');
    expect(r.because.map((b) => b.quote || b.note).join(' '))
      .toMatch(/strains are not considered|strain name/);
    expect(r.needed.join(' ')).toMatch(/what species/);
  });

  it('a catalogue name is told apart from a genus', () => {
    expect(askedName('DH5alpha').looksLikeName).toBe(false);
    expect(askedName('BL21').looksLikeName).toBe(false);
    expect(askedName('Listeria').looksLikeName).toBe(true);
  });
});

describe('Escherichia coli, which is the case the whole file is about', () => {
  it('the species as such is NOT risk group 2', () => {
    expect(answer('Escherichia coli')).toBe('cannot-determine');
    expect(answer('E. coli')).toBe('cannot-determine');
  });

  it('and it is NOT risk group 1 either', () => {
    expect(answer('Escherichia coli')).not.toBe('risk-group-1');
    expect(answer('Escherichia coli K-12')).not.toBe('risk-group-1');
  });

  it('the answer names the two properties Appendix B-I turns on', () => {
    const r = riskGroup('Escherichia coli K-12');
    const needed = r.needed.join(' ');
    expect(needed).toMatch(/lipopolysaccharide/);
    expect(needed).toMatch(/O antigen/);
    expect(needed).toMatch(/virulence/);
    expect(r.because.some((b) => /enteropathogenic/.test(b.quote || ''))).toBe(true);
  });

  it('a serotype the entry names itself IS risk group 2', () => {
    expect(answer('Escherichia coli O157:H7')).toBe('risk-group-2');
    expect(answer('E. coli O157:H7')).toBe('risk-group-2');
  });
});

describe('the entry forms are read as written', () => {
  it('a bare genus covers the genus', () => {
    expect(answer('Listeria')).toBe('risk-group-2');
    expect(answer('Listeria monocytogenes')).toBe('risk-group-2');
  });

  it('a genus with examples after "including" still covers the genus', () => {
    expect(answer('Shigella flexneri')).toBe('risk-group-2');
    expect(answer('Salmonella typhi')).toBe('risk-group-2');
  });

  it('a genus listed only for other species says nothing about this one', () => {
    // Bacillus anthracis is RG2. Bacillus subtilis is a different organism and the entry is
    // silent about it, which is not the same as clearing it.
    expect(answer('Bacillus anthracis')).toBe('risk-group-2');
    expect(answer('Bacillus subtilis')).toBe('cannot-determine');
  });

  it('an entry narrowed to named strains does not cover the species', () => {
    // "Yersinia pestis specifically pgm(-) strains ... and lcr(-) strains".
    expect(answer('Yersinia enterocolitica')).toBe('risk-group-2');
    expect(answer('Yersinia pestis')).toBe('cannot-determine');
  });

  it('an exception written inside an RG2 entry is read, and it is the only route to RG1', () => {
    // "Klebsiella - all species except K. oxytoca (RG1)".
    expect(answer('Klebsiella pneumoniae')).toBe('risk-group-2');
    expect(answer('Klebsiella oxytoca')).toBe('risk-group-1');
  });

  it('"all serotypes" is the whole species, "all enteropathogenic" is not', () => {
    expect(coverage('Leptospira interrogans - all serotypes').covers).toBe('species');
    expect(coverage('Escherichia coli - all enteropathogenic, enterotoxigenic, enteroinvasive and strains bearing K1 antigen, including E. coli O157:H7').covers).toBe('subset');
  });
});

describe('nothing is cleared by default', () => {
  it('an organism nowhere in the list is undetermined, not risk group 1', () => {
    for (const n of ['Lactococcus lactis', 'Saccharomyces cerevisiae', 'Pseudomonas putida', 'Bacillus licheniformis']) {
      expect(answer(n), n).toBe('cannot-determine');
    }
  });

  it('the refusal quotes the sentence that forbids the default', () => {
    const r = riskGroup('Lactococcus lactis');
    expect(r.because.map((b) => b.quote || '').join(' '))
      .toContain('not automatically or implicitly classified in RG1');
  });

  it('the only risk-group-1 answer in the whole vocabulary is one the source states', () => {
    // Every genus the table names, plus the organisms a lab actually touches. If a second
    // risk-group-1 ever appears, it came from an inference rather than from a sentence.
    const genera = [...new Set(table.risk_group_2_bacterial.entries.map((e) => e.split(' ')[0].replace('*', '')))];
    const probes = [...genera, 'Escherichia coli', 'Escherichia coli K-12', 'Mach1', 'DH5alpha',
      'Lactococcus lactis', 'Bacillus subtilis', 'Klebsiella oxytoca'];
    const rg1 = probes.filter((p) => answer(p) === 'risk-group-1');
    expect(rg1).toEqual(['Klebsiella oxytoca']);
  });

  it('no answer anywhere uses the word safe, clear or approved', () => {
    const BAD = /\b(safe|unsafe|cleared|clean|approved|harmless)\b/i;
    for (const n of ['Mach1', 'Escherichia coli', 'Listeria', 'Klebsiella oxytoca', 'Lactococcus lactis']) {
      const r = riskGroup(n);
      const text = JSON.stringify(r);
      expect(BAD.test(text), `${n}: ${text.slice(0, 120)}`).toBe(false);
    }
  });
});

describe('asked about a set, the answer is a partition', () => {
  it('members that differ give some, with the groups named', () => {
    const r = riskGroupOfScope(['Escherichia coli K-12', 'Escherichia coli O157:H7']);
    expect(r.holds).toBe('some');
    expect(r.answer).toBeNull();
    expect(r.groups['risk-group-2']).toEqual(['Escherichia coli O157:H7']);
    expect(r.undetermined).toEqual(['Escherichia coli K-12']);
  });

  it('members that agree give every, with the answer', () => {
    const r = riskGroupOfScope(['Listeria', 'Staphylococcus aureus']);
    expect(r.holds).toBe('every');
    expect(r.answer).toBe('risk-group-2');
  });

  it('a set nothing is known about is undetermined, never every', () => {
    const r = riskGroupOfScope(['Mach1', 'DH5alpha', 'MG1655']);
    expect(r.holds).toBe('undetermined');
    expect(r.answer).toBeNull();
  });
});

describe('every answer can be checked against the source', () => {
  it('carries the section, the version, the URL and the retrieval date', () => {
    for (const n of ['Mach1', 'Escherichia coli', 'Listeria', 'Klebsiella oxytoca']) {
      const c = riskGroup(n).citation;
      expect(c.section, n).toBeTruthy();
      expect(c.url, n).toMatch(/^https:/);
      expect(c.retrieved, n).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.version, n).toMatch(/\d{4}/);
    }
  });

  it('a determined answer always quotes the entry it came from', () => {
    for (const n of ['Listeria', 'Staphylococcus aureus', 'Klebsiella oxytoca', 'Escherichia coli O157:H7']) {
      const r = riskGroup(n);
      expect(r.answer, n).not.toBe('cannot-determine');
      expect(r.because.some((b) => b.quote), n).toBe(true);
    }
  });
});
