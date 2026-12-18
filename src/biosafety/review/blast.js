// src/biosafety/review/blast.js
//
// Which of the reviewer's OWN experiments change if this row is wrong.
// `docs/BIOSAFETY-BUILD.md` § 2.3.
//
// "Is `scope:ecoli-k12-derived every scope:risk-group-1` correct?" makes a reviewer rebuild the
// context before they can answer. "Here are the 11 of your 62 experiments whose answer changes
// if this row is wrong" they answer from what they already know. That is the whole trade this
// file buys, and it buys it only if the count is real.
//
// ZERO AND CANNOT-TELL ARE DIFFERENT ANSWERS, and the difference decides whether a row is shown
// to a human. A row that reaches nothing is held back and costs nobody a minute. A row whose
// reach cannot be computed is SHOWN, because holding it back would be the module deciding not to
// ask about something it does not understand. `satisfies` is three-valued for the same reason
// (BIOSAFETY-SPEC § 7.3.1) and so is this.

import { triage, needsSignature } from './triage.js';

/**
 * @param {object} row a candidate record
 * @param {{folders: {name: string, hosts: string[]}[]}} corpus from scanCorpus
 * @param {{host?: object[], within?: object[]}} [tables]
 * @returns {{count: number|null, items: string[], why: string, computable: boolean}}
 */
export function blastRadius(row, corpus, tables = {}) {
  const folders = corpus?.folders || [];
  const host = tables.host || [];
  const within = tables.within || [];

  const cannot = (why) => ({ count: null, items: [], why, computable: false });
  const hit = (items, why) => ({ count: items.length, items, why, computable: true });

  /** Every corpus folder whose host token resolves to this term. */
  const foldersForTerm = (termId) => {
    const tokens = host.filter((h) => h.term === termId).map((h) => h.token);
    if (tokens.length === 0) return null;
    return folders
      .filter((f) => f.hosts.some((t) => tokens.includes(t)))
      .map((f) => f.name);
  };

  // The host bridge: the token is in the corpus or it is not. No table needed.
  if (row.token !== undefined) {
    const items = folders.filter((f) => f.hosts.includes(row.token)).map((f) => f.name);
    return hit(items, `construction files naming the host token ${row.token}`);
  }

  // A term: reached only through a host row that names it.
  if (row.id && row.kind && row.definition) {
    const items = foldersForTerm(row.id);
    if (items === null) return hit([], `no host row resolves anything to ${row.id} yet`);
    return hit(items, `experiments whose host resolves to ${row.id}`);
  }

  // A falls-within edge about ONE THING: the experiments using that thing.
  if (row.child && row.parent && typeof row.holds === 'boolean') {
    const items = foldersForTerm(row.child);
    if (items === null) return hit([], `no host row resolves anything to ${row.child} yet`);
    return hit(items, `experiments whose host resolves to ${row.child}`);
  }

  // A falls-within edge about a CLASS: every experiment whose term is in that class.
  if (row.child && row.parent && row.quantifier) {
    const members = within
      .filter((e) => e.parent === row.child && e.holds === true)
      .map((e) => e.child);
    if (members.length === 0) {
      return cannot(`no stored membership of ${row.child} yet, so its reach over the corpus is not known`);
    }
    const names = new Set();
    for (const m of members) for (const n of foldersForTerm(m) || []) names.add(n);
    return hit([...names], `experiments whose host is a known member of ${row.child}`);
  }

  // The practice bridge: protocols, which construction files do not record.
  if (Array.isArray(row.practices)) {
    return cannot('practice coverage is not visible in a construction file corpus');
  }

  // The feature bridge and rules: both need a determination to have been run.
  if (row.feature !== undefined) {
    return cannot('a feature bridge row reaches sequences, which this corpus scan does not read');
  }
  if (row.effect && row.effect.kind) {
    return cannot('a rule reaches whatever facts exist, which needs a determination run');
  }

  return cannot('unrecognised row');
}

/**
 * Should this row go in front of a person, and in which order?
 *
 * A row is HELD BACK only when its reach over real work is known to be zero. Not when it is
 * unknown. The order is by what the row can do first (§ 2.2) and by how much work it touches
 * second, because a reviewer's first ten minutes should go to the row that decides the most.
 *
 * @param {object[]} rows
 * @param {object} corpus
 * @param {{rules?: object[], tables?: object}} ctx
 * @returns {{queue: object[], held: object[]}}
 */
export function queueFor(rows, corpus, ctx = {}) {
  const rank = { universal: 0, exempting: 1, raising: 2 };
  const scored = rows.map((row) => {
    const t = triage(row, ctx);
    const b = blastRadius(row, corpus, ctx.tables || {});
    return { row, tier: t.tier, why: t.why, blast: b, needsSignature: needsSignature(t.tier) };
  });

  const held = scored.filter((s) => s.blast.computable && s.blast.count === 0);
  const queue = scored
    .filter((s) => !(s.blast.computable && s.blast.count === 0))
    .sort((a, b) => (rank[a.tier] - rank[b.tier]) || ((b.blast.count ?? -1) - (a.blast.count ?? -1)));

  return { queue, held };
}

export default { blastRadius, queueFor };
