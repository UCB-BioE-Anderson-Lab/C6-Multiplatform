// src/biosafety/review/triage.js
//
// A candidate row in, a review tier out. `docs/BIOSAFETY-BUILD.md` § 2.2.
//
// THE POINT OF THIS FILE IS TO SPEND A REVIEWER'S MINUTES ON THE ROWS THAT CAN HURT. A row that
// can only ADD an obligation is wrong in the cautious direction: somebody does more work than
// they had to. A row that can REMOVE one is wrong in the direction where somebody skips a
// control. Those two should not cost the same review, and which one a row is must be computed
// rather than guessed, or the policy is a paragraph nobody applies.
//
// THE POLARITY IS NOT THE EFFECT KIND. A `false` edge into a scope that a containment rule tests
// removes that containment just as surely as an exemption does, and a rule written with `not` or
// `absent` flips it again. So the tier is the XOR of what the row asserts and how the rule reads
// the scope, and getting that wrong in either direction is the failure this file exists to stop.
//
// Nothing here reads a date, a file or a network. Pure, like everything below the line.

/** Effect kinds that only ever ADD an obligation. */
export const RAISING_EFFECTS = Object.freeze([
  'containment', 'oversight', 'registration', 'attestation',
  'referral', 'procurement', 'concern', 'prohibition',
]);

/** Effect kinds that take an obligation AWAY. */
export const EXEMPTING_EFFECTS = Object.freeze(['exemption']);

export const TIERS = Object.freeze(['raising', 'exempting', 'universal']);

/**
 * Where a scope is named inside a rule condition, and under how many negations.
 *
 * Returns a Set of 'positive' and 'negative'. Empty means the rule never mentions the scope.
 * BOTH means the rule reads it two ways, and the caller fails closed rather than picking one.
 *
 * @param {object} condition a biosafety.rule condition
 * @param {string} scopeId
 * @param {boolean} [negated] internal
 * @returns {Set<string>}
 */
export function scopePolarity(condition, scopeId, negated = false) {
  const found = new Set();
  if (!condition || typeof condition !== 'object') return found;

  // `absent` is a negation written as a word.
  const flipped = negated !== (condition.op === 'not' || condition.op === 'absent');

  if (condition.scope === scopeId) found.add(flipped ? 'negative' : 'positive');

  const kids = [];
  if (Array.isArray(condition.operands)) kids.push(...condition.operands);
  if (condition.condition) kids.push(condition.condition);
  for (const kid of kids) {
    for (const p of scopePolarity(kid, scopeId, flipped)) found.add(p);
  }
  return found;
}

/**
 * The (scope, asserted) pairs a row can establish.
 *
 * `asserted` is what the row says about membership: true for an edge that puts something IN a
 * scope, false for one that keeps it out. A row that reaches nothing returns an empty list, and
 * the caller decides whether that is inertness or ignorance. They are not the same.
 *
 * @param {object} row
 * @param {{within?: object[]}} tables
 * @returns {{reach: {scope: string, asserted: boolean}[], inert: boolean, why: string}}
 */
export function reachOf(row, tables = {}) {
  const within = tables.within || [];
  const edgesOf = (termId) => within
    .filter((e) => e.child === termId && typeof e.holds === 'boolean')
    .map((e) => ({ scope: e.parent, asserted: e.holds }));

  // A falls-within edge: the row IS the reach.
  if (row.child && row.parent) {
    if (typeof row.holds === 'boolean') {
      return { reach: [{ scope: row.parent, asserted: row.holds }], inert: false, why: 'the edge itself' };
    }
    return { reach: [], inert: false, why: 'a quantified edge is handled before reach' };
  }

  // A rule: its own effect decides it, with no reach to compute.
  if (row.effect && row.effect.kind) {
    return { reach: [], inert: false, why: 'a rule carries its own effect' };
  }

  // The host bridge: a token resolves to a term, and the term's edges are the reach.
  if (row.token !== undefined) {
    if (!row.term) return { reach: [], inert: false, why: 'an unresolved host reaches nothing yet' };
    return { reach: edgesOf(row.term), inert: false, why: `the edges of ${row.term}` };
  }

  // The practice bridge: one protocol, many practice terms.
  if (Array.isArray(row.practices)) {
    const reach = row.practices.flatMap(edgesOf);
    return { reach, inert: false, why: 'the edges of the practices it names' };
  }

  // The feature bridge RAISES ONLY and never clears, which the schema itself states. So it has
  // no exempting reach by construction, whatever its term's edges say.
  if (row.feature !== undefined) {
    return { reach: [], inert: true, why: 'the feature bridge raises only and never clears' };
  }

  // A term on its own fires no rule. It becomes dangerous only once an edge references it, and
  // that edge is its own row with its own tier.
  if (row.id && row.kind && row.definition) {
    return { reach: [], inert: true, why: 'a term alone changes no determination' };
  }

  return { reach: [], inert: false, why: 'unrecognised row' };
}

/**
 * The review tier of a candidate row.
 *
 * @param {object} row a candidate biosafety record
 * @param {{rules?: object[], tables?: object}} [ctx]
 * @returns {{tier: string, why: string, removes: {scope: string, rule: string}[]}}
 */
export function triage(row, ctx = {}) {
  const rules = ctx.rules || [];
  const tables = ctx.tables || {};

  // A row about a CLASS decides every member at once, present and future, so it is reviewed
  // whatever it does. BIOSAFETY-ONTOLOGY § 7.4.
  if (typeof row.child === 'string' && row.child.startsWith('scope:')) {
    return {
      tier: 'universal',
      why: `an edge about ${row.child} decides every member of it at once, including members nobody has written down`,
      removes: [],
    };
  }

  // A rule is tiered by its own effect.
  if (row.effect && row.effect.kind) {
    const exempting = EXEMPTING_EFFECTS.includes(row.effect.kind);
    return {
      tier: exempting ? 'exempting' : 'raising',
      why: `a rule whose effect is ${row.effect.kind}`,
      removes: exempting ? [{ scope: null, rule: row.id || null }] : [],
    };
  }

  const { reach, inert, why } = reachOf(row, tables);

  if (inert) return { tier: 'raising', why, removes: [] };

  if (reach.length === 0) {
    // FAIL CLOSED. A row whose reach cannot be computed is treated as able to remove an
    // obligation, because the alternative is a row that quietly can. Its blast radius will
    // usually be zero, so this costs a reviewer nothing until something actually uses it.
    return {
      tier: 'exempting',
      why: `${why}, so what it can reach is not known. Failing closed`,
      removes: [],
    };
  }

  const removes = [];
  let sawRule = false;

  for (const { scope, asserted } of reach) {
    for (const rule of rules) {
      const polarity = scopePolarity(rule.condition, scope);
      if (polarity.size === 0) continue;
      sawRule = true;

      // Two readings of the same scope in one rule: do not pick one.
      if (polarity.size > 1) {
        removes.push({ scope, rule: rule.id || null });
        continue;
      }

      const positive = polarity.has('positive');
      // Does this row push the rule TOWARDS firing?
      const pushesTowards = asserted === positive;
      const exemptingRule = EXEMPTING_EFFECTS.includes(rule.effect?.kind);

      // Firing an exemption removes an obligation. So does NOT firing a raising rule.
      if (pushesTowards ? exemptingRule : !exemptingRule) {
        removes.push({ scope, rule: rule.id || null });
      }
    }
  }

  if (removes.length) {
    return {
      tier: 'exempting',
      why: `it can take an obligation away through ${removes.length} rule reference${removes.length === 1 ? '' : 's'}`,
      removes,
    };
  }

  if (!sawRule) {
    return {
      tier: 'exempting',
      why: 'no rule in the table reads the scopes it reaches, so its effect is not known. Failing closed',
      removes: [],
    };
  }

  return { tier: 'raising', why: 'every rule it reaches can only add an obligation', removes: [] };
}

/** Does a row of this tier need a signature before it may produce a determination? */
export function needsSignature(tier) {
  return tier === 'exempting' || tier === 'universal';
}

export default { triage, reachOf, scopePolarity, needsSignature, RAISING_EFFECTS, EXEMPTING_EFFECTS, TIERS };
