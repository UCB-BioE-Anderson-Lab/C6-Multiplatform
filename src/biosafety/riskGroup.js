// src/biosafety/riskGroup.js
//
// What risk group is this organism, according to the NIH Guidelines, and why.
//
// ONE QUESTION, ONE ANSWER, WITH THE SOURCE'S OWN WORDS UNDER IT. No experiment, no ruleset, no
// determination machinery. The table is `src/biosafety/data/nih-guidelines-2024-appendix-b.json`,
// fetched rather than typed (`test/biosafety/fetch-appendix-b.mjs`).
//
// THE ANSWER IS OFTEN "CANNOT DETERMINE", AND THAT IS THE APPENDIX TALKING, NOT TIMIDITY:
//
//   "Those agents not listed in Risk Groups (RGs) 2, 3 and 4 are not automatically or implicitly
//    classified in RG1; a risk assessment must be conducted..."
//
// and, about what the lists contain at all:
//
//   "mutated, recombined, and non-pathogenic species and strains are not considered."
//
// Between them, a laboratory strain is not in Appendix B and cannot be read out of it. A tool
// that answered "Mach1: Risk Group 1" would be inventing the one thing the appendix refuses to
// say, and it would be believed, because it would look exactly like an answer.
//
// THE ENTRIES ARE NOT ALL THE SAME SHAPE and the difference decides the answer. "Listeria" is a
// genus. "Bartonella henselae, B. quintana, B. vinsonii" is three species. "Escherichia coli -
// all enteropathogenic, enterotoxigenic, enteroinvasive and strains bearing K1 antigen" is SOME
// E. coli, and reading it as the species would make every lab strain RG2. "Klebsiella - all
// species except K. oxytoca (RG1)" even carries an RG1 answer inside an RG2 entry.

import fs from 'node:fs';
import path from 'node:path';

const DATA = path.join(path.dirname(new URL(import.meta.url).pathname),
  'data/nih-guidelines-2024-appendix-b.json');

export function loadTable(file = DATA) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const GENUS_OF_INITIAL = { E: 'Escherichia', S: 'Staphylococcus', B: 'Bacillus', L: 'Listeria' };

/** `E. coli` and `Escherichia coli K-12` reach the same genus and species. */
export function normalize(name) {
  const s = String(name).trim().replace(/\s+/g, ' ');
  const m = /^([A-Z])\.\s*([a-z]+)/.exec(s);
  if (m && GENUS_OF_INITIAL[m[1]]) return s.replace(/^[A-Z]\.\s*/, `${GENUS_OF_INITIAL[m[1]]} `);
  return s;
}

/** The genus and species somebody asked about. Anything further is a strain, not a species. */
export function askedName(name) {
  const parts = normalize(name).split(' ');
  const head = parts[0] || '';
  const genus = head.toLowerCase().replace(/[^a-z]/g, '');
  const species = parts[1] && /^[a-z]+$/.test(parts[1]) ? parts[1].toLowerCase() : null;
  // A genus is letters. A catalogue name has digits in it: Mach1, DH5alpha, BL21, MG1655.
  const looksLikeName = /^[A-Za-z]+$/.test(head);
  return { genus, species, rest: parts.slice(2).join(' '), looksLikeName };
}

/**
 * What one Appendix B-II-A entry actually covers.
 *
 * @returns {{genus, covers: 'genus'|'species'|'subset', species: string[], except: string[],
 *            exceptIsRG1: boolean, entry: string}}
 */
export function coverage(entry) {
  const text = entry.replace(/^\*/, '').split('*For research')[0].trim();
  const genus = (text.split(' ')[0] || '').toLowerCase();

  const except = [];
  let exceptIsRG1 = false;
  const exceptAll = /all species except ([^(]+)\(RG1\)/i.exec(text);
  if (exceptAll) { exceptIsRG1 = true; except.push(...speciesIn(exceptAll[1], genus)); }
  const exceptSome = /,\s*except ([^.]+?)\s+which are/i.exec(text);
  if (exceptSome) except.push(...speciesIn(exceptSome[1], genus));

  // "specifically" always narrows to named strains, never to a species.
  if (/\bspecifically\b/i.test(text)) {
    return { genus, covers: 'subset', species: speciesIn(text.split(/\bspecifically\b/i)[0], genus), except, exceptIsRG1, entry };
  }

  // "Genus - all serotypes" is the whole species; "Genus - all <pathotypes>" is not.
  const dashAll = /\s[-–]\s*all\s+([a-z]+)/i.exec(text);
  if (dashAll) {
    const whole = /^(serotypes?|species)$/i.test(dashAll[1]);
    if (!whole) return { genus, covers: 'subset', species: speciesIn(text.split(/\s[-–]\s/)[0], genus), except, exceptIsRG1, entry };
    if (/species/i.test(dashAll[1])) return { genus, covers: 'genus', species: [], except, exceptIsRG1, entry };
    return { genus, covers: 'species', species: speciesIn(text.split(/\s[-–]\s/)[0], genus), except, exceptIsRG1, entry };
  }

  // "Genus including X, Y" names the genus and then gives examples of it.
  if (/\bincluding\b/i.test(text)) {
    return { genus, covers: 'genus', species: [], except, exceptIsRG1, entry };
  }

  const species = speciesIn(text, genus);
  if (species.length === 0) return { genus, covers: 'genus', species: [], except, exceptIsRG1, entry };
  return { genus, covers: 'species', species, except, exceptIsRG1, entry };
}

/** Species epithets in a fragment: bare ones, and the `B. quintana` abbreviations. */
function speciesIn(fragment, genus) {
  const out = [];
  const clean = fragment.replace(/\([^)]*\)/g, ' ');
  const initial = genus ? genus[0] : '';
  for (const m of clean.matchAll(/(?:^|\s)([A-Z])\.\s*([a-z][a-z-]+)/g)) {
    if (!initial || m[1].toLowerCase() === initial) out.push(m[2].toLowerCase());
  }
  const head = /^([A-Z][a-z]+)\s+([a-z][a-z-]+)/.exec(clean.trim());
  if (head) out.unshift(head[2].toLowerCase());
  return [...new Set(out)];
}

/**
 * The risk group of one organism.
 *
 * @param {string} name a species, a genus, or a laboratory strain
 * @param {{table?: object}} [opts]
 */
export function riskGroup(name, opts = {}) {
  const table = opts.table || loadTable();
  const src = table.source;
  const cite = (section) => ({
    document: src.name, version: src.version, section, url: src.url, retrieved: src.retrieved,
  });
  const { genus, species, rest, looksLikeName } = askedName(name);
  const entries = table.risk_group_2_bacterial.entries.map(coverage);
  const here = entries.filter((e) => e.genus === genus);

  const notListed = { quote: sentence(table.risk_group_1, /Those agents not listed[^]*?listed\./), section: 'Appendix B-I' };
  const strainsNotConsidered = { quote: sentence(table.preamble, /Included are lists[^]*?are not considered\./), section: 'Appendix B preamble' };

  // 0. "Mach1" and "DH5alpha" are laboratory strain names, not organism names. Appendix B is
  //    organised by genus and species, and it says in its own preamble that strains like these
  //    are not in it. Reporting "no entry names the genus mach" would be true and useless.
  if (!looksLikeName) {
    return {
      name, answer: 'cannot-determine',
      because: [
        { note: `"${name}" is a strain name, not a genus and species, and Appendix B is organised by genus and species.` },
        strainsNotConsidered,
      ],
      needed: [`what species ${name} is a strain of, after which this question can be asked again`],
      citation: cite('Appendix B preamble'),
    };
  }

  // 1. Nothing in the bacterial list names this genus.
  if (here.length === 0) {
    return {
      name, answer: 'cannot-determine',
      because: [notListed, { note: `No entry in Appendix B-II-A names the genus ${genus || '(none given)'}, and this table covers bacteria only.` }],
      needed: [
        'whether it appears in a part of Appendix B this table does not carry: B-II-B through B-II-D, B-III or B-IV',
        'the risk assessment Appendix B-I requires for anything not listed',
      ],
      citation: cite('Appendix B-I, Appendix B-II-A'),
    };
  }

  // 2. The entry names this very species as an exception, and sometimes says what it is instead.
  const excepted = here.find((e) => species && e.except.includes(species));
  if (excepted) {
    return excepted.exceptIsRG1
      ? { name, answer: 'risk-group-1', because: [{ quote: excepted.entry, section: 'Appendix B-II-A' }], needed: [], citation: cite('Appendix B-II-A') }
      : { name, answer: 'cannot-determine',
        because: [{ quote: excepted.entry, section: 'Appendix B-II-A' }, { note: 'The entry excludes this species without saying what it is instead.' }],
        needed: ['what the excluded species is classified as, which this entry does not say'],
        citation: cite('Appendix B-II-A') };
  }

  // 3. A whole genus, or this exact species, listed without narrowing.
  const genusWide = here.find((e) => e.covers === 'genus');
  const exact = here.find((e) => e.covers === 'species' && species && e.species.includes(species));
  const hit = exact || (genusWide && (!species || !here.some((e) => e.covers === 'subset' && e.species.includes(species))) ? genusWide : null);
  if (hit) {
    const because = [{ quote: hit.entry, section: 'Appendix B-II-A' }];
    if (rest) because.push({ note: `Asked about the strain "${rest}". Appendix B is about species: ${strainsNotConsidered.quote}` });
    return { name, answer: 'risk-group-2', because, needed: [], citation: cite('Appendix B-II-A') };
  }

  // 4. The entry covers only SOME members of the name asked about. This is where Escherichia
  //    coli lands. risk-group-2 would be wrong for Mach1; risk-group-1 would be wrong for
  //    O157:H7; the appendix answers neither and neither does this.
  const subset = here.find((e) => e.covers === 'subset' && (!species || e.species.includes(species) || e.species.length === 0));
  if (subset) {
    // The entry may name the very strain or serotype asked about: "including E. coli O157:H7".
    // Then it is listed after all, and the narrowing does not apply to this one.
    if (rest && squash(subset.entry).includes(squash(rest))) {
      return {
        name, answer: 'risk-group-2',
        because: [{ quote: subset.entry, section: 'Appendix B-II-A' },
          { note: `The entry names ${rest} itself.` }],
        needed: [], citation: cite('Appendix B-II-A'),
      };
    }
    const because = [
      { quote: subset.entry, section: 'Appendix B-II-A' },
      { note: 'That entry covers particular members, not every member of the name you gave.' },
    ];
    const needed = ['which of the members named in that entry, if any, this organism is'];
    if (genus === 'escherichia') {
      because.push({ quote: sentence(table.risk_group_1, /A strain of Escherichia coli[^]*?encoding these factors\./), section: 'Appendix B-I' });
      because.push(strainsNotConsidered);
      needed.length = 0;
      needed.push(
        'whether the strain possesses a complete lipopolysaccharide. Appendix B-I makes it RG1 only if it LACKS the O antigen',
        'whether it carries any active virulence or colonization factor, or any gene encoding one',
        'whether it is enteropathogenic, enterotoxigenic, enteroinvasive, or bears the K1 antigen',
      );
    }
    return { name, answer: 'cannot-determine', because, needed, citation: cite(genus === 'escherichia' ? 'Appendix B-I and Appendix B-II-A' : 'Appendix B-II-A') };
  }

  // 5. The genus is listed, but only for other species. That says nothing about this one.
  const named = [...new Set(here.flatMap((e) => e.species))];
  return {
    name, answer: 'cannot-determine',
    because: [
      { note: `Appendix B-II-A lists this genus only for ${named.map((s) => `${genus} ${s}`).join(', ')}.` },
      notListed,
    ],
    needed: ['the risk assessment Appendix B-I requires for anything not listed'],
    citation: cite('Appendix B-I, Appendix B-II-A'),
  };
}

/**
 * The same question asked about a set of organisms.
 *
 * THE ANSWER OVER A SET IS A PARTITION, NOT A VERDICT. `every` when they all agree, `some` with
 * the members that differ, `undetermined` when none could be settled. A maximum over the set
 * would tell somebody to treat every strain as the worst one in it.
 */
export function riskGroupOfScope(names, opts = {}) {
  const table = opts.table || loadTable();
  const members = names.map((n) => riskGroup(n, { table }));
  const groups = {};
  for (const m of members) (groups[m.answer] ||= []).push(m.name);
  const kinds = Object.keys(groups);
  const holds = kinds.length !== 1 ? 'some' : (kinds[0] === 'cannot-determine' ? 'undetermined' : 'every');
  return {
    holds,
    answer: holds === 'every' ? kinds[0] : null,
    groups,
    undetermined: groups['cannot-determine'] || [],
    members,
  };
}

/** Compare a strain or serotype to an entry's words without punctuation or case getting in. */
function squash(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** Quote rather than summarise: pull the source's own sentence, or say the whole thing. */
function sentence(text, re) {
  const m = re.exec(text);
  return m ? m[0] : text;
}

export default { riskGroup, riskGroupOfScope, loadTable, normalize, askedName, coverage };
