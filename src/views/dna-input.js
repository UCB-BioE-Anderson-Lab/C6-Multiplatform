/**
 * Parsed text -> the molecule `layout()` takes.
 *
 * `bin/c6-dna` reads a file and a web page reads a textarea, but what each one then has is the
 * same thing: a parser's output plus a name. Turning that into the shape `src/views/dna-layout.js`
 * expects used to live inside the command, where a page could not reach it, so a second copy of
 * these field names was the only way to draw anything in a browser. Two copies of "which key holds
 * the topology" is two answers to it. This is the one.
 *
 * Pure, and free of `node:` imports, so a browser can load it.
 */

/** Extensions whose files carry no topology, so it has to be guessed. */
export const GENBANK_EXTENSIONS = ['.gb', '.gbk', '.genbank', '.ape', '.gbff'];
export const PLAIN_EXTENSIONS = ['.fasta', '.fa', '.fna', '.seq', '.txt'];

/**
 * @param {object} parsed    what `parseGenbank` or `parseSequence` returned
 * @param {object} opts
 * @param {boolean} opts.genbank  true when the text was read as GenBank. A GenBank file states its
 *   topology and can carry features, so absent features mean "this file has none"; any other format
 *   cannot say, which the layout draws differently (§ 7.5, § 7.6).
 * @param {string} [opts.origin]  what the text came in as, for the note about a guessed topology
 *   (".fasta files", "pasted text"). No note without it, and none for GenBank, which states it.
 * @param {string} [opts.guessedFrom]  what the guess was made from ("the file name"), if anything.
 * @returns {object|null} the molecule, or null when there is no sequence in it
 */
export function moleculeFrom(parsed, { genbank, origin, guessedFrom } = {}) {
  const d = (parsed && parsed.data) || {};
  if (!d.sequence) return null;
  const notes = [];
  if (!genbank && origin) {
    const guess = d.isCircular ? 'circular' : d.isDoubleStranded ? 'linear double-stranded' : 'single-stranded';
    notes.push(`Topology is not recorded in ${origin}; C6 guessed ${guess}${guessedFrom ? ` from ${guessedFrom}` : ''}.`);
  }
  return {
    description: parsed.description || '',
    sequence: d.sequence,
    ext5: d.ext5 || '',
    ext3: d.ext3 || '',
    mod5: d.mod_ext5 || '',
    mod3: d.mod_ext3 || '',
    isCircular: Boolean(d.isCircular),
    isDoubleStranded: d.isDoubleStranded !== false,
    isRNA: Boolean(d.isRNA),
    featureStatus: genbank ? 'carried' : 'not_carried',
    rawFeatures: d.features || [],
    notes,
  };
}

/**
 * A `Polynucleotide` (what `simCF` and the sequence functions hand back) -> the same shape.
 * It carries no features and the format question does not arise: it is a molecule, not a file,
 * so its features are `not_carried` — C6 has not been asked to annotate it.
 */
export function moleculeFromPolynucleotide(poly) {
  if (!poly || !poly.sequence) return null;
  return moleculeFrom({ data: poly }, { genbank: false });
}

/** Why a sequence could not be read, in the words the layout prints. Null when it can. */
export function sequenceProblem(text, { genbank } = {}) {
  if (!text || !text.trim()) return 'there is nothing here to read';
  if (genbank) return 'it has no sequence: there is no ORIGIN block, so it is not a GenBank file C6 can read';
  return 'it has no sequence in it';
}
