/**
 * The review rig spends a person's minutes on the rows that can hurt.
 *
 * `docs/BIOSAFETY-BUILD.md` is a plan about one scarce thing: JCA's review minutes. Two functions
 * decide where they go, and both are the kind of code whose failure is silent. A triage that
 * mislabels an exempting row as raising lets it run unreviewed, and nothing anywhere reports it.
 * A blast radius that returns 0 instead of "cannot tell" holds a row back from a human for a
 * reason that was never true.
 *
 * **THE POLARITY TEST IS THE ONE THAT MATTERS.** A `false` edge into a scope that a containment
 * rule tests removes that containment exactly as an exemption would. If this file only ever
 * checked that `exemption` means exempting, the design would look enforced and the dangerous
 * half would be uncovered.
 */
import { describe, it, expect } from 'vitest';
import {
  triage, reachOf, scopePolarity, needsSignature,
  RAISING_EFFECTS, EXEMPTING_EFFECTS, TIERS,
} from '../src/biosafety/review/triage.js';
import { blastRadius, queueFor } from '../src/biosafety/review/blast.js';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// A containment rule: being in the scope ADDS an obligation.
const CONTAIN = {
  id: 'r:bsl2',
  condition: { op: 'satisfies', scope: 'scope:risk-group-2' },
  effect: { kind: 'containment', value: 'BSL-2' },
};
// An exemption rule: being in the scope TAKES one away.
const EXEMPT = {
  id: 'r:appC',
  condition: { op: 'satisfies', scope: 'scope:ecoli-k12-derived' },
  effect: { kind: 'exemption', value: 'Appendix C-II' },
};
const RULES = [CONTAIN, EXEMPT];

const edge = (child, parent, holds) => ({ child, parent, holds, authority: 'local', source: 'x' });

describe('the effect kinds are partitioned, so a new one cannot be ignored', () => {
  it('every rule effect either adds an obligation or removes one', () => {
    // A tenth effect kind added to the rule schema must land in one list or the other. If it
    // lands in neither, this goes red rather than the kind quietly defaulting to harmless.
    const def = JSON.parse(fs.readFileSync(path.join(root, 'sharables/biosafety.rule.schema.json'), 'utf8'));
    const kinds = def.definition.properties.effect.properties.kind.enum;
    const sorted = [...RAISING_EFFECTS, ...EXEMPTING_EFFECTS].sort();
    expect(sorted).toEqual([...kinds].sort());
    expect(RAISING_EFFECTS.filter((k) => EXEMPTING_EFFECTS.includes(k)), 'no kind in both').toEqual([]);
  });

  it('exactly one kind removes an obligation', () => {
    expect(EXEMPTING_EFFECTS).toEqual(['exemption']);
  });
});

describe('a row is tiered by what it can do', () => {
  it('a row about a class is universal whatever it does', () => {
    // BIOSAFETY-ONTOLOGY § 7.4: one row decides every member, including members nobody has
    // written down yet, so it is signed whichever way it points.
    const r = triage({ child: 'scope:ecoli-k12-derived', parent: 'scope:risk-group-1', quantifier: 'every' }, { rules: RULES });
    expect(r.tier).toBe('universal');
    expect(needsSignature(r.tier)).toBe(true);
  });

  it('putting something INTO an exemption scope is exempting', () => {
    const r = triage(edge('org:ecoli-mach1', 'scope:ecoli-k12-derived', true), { rules: RULES });
    expect(r.tier).toBe('exempting');
  });

  it('putting something INTO a containment scope only raises', () => {
    const r = triage(edge('org:ecoli-cft073', 'scope:risk-group-2', true), { rules: RULES });
    expect(r.tier).toBe('raising');
    expect(needsSignature(r.tier)).toBe(false);
  });

  it('keeping something OUT of a containment scope is exempting', () => {
    // THE CLAUSE THIS FILE EXISTS FOR. Saying a strain is not Risk Group 2 removes BSL-2 just as
    // surely as an exemption rule does, and a tier computed from the effect kind alone would
    // have called this harmless and let it run unreviewed.
    const r = triage(edge('org:ecoli-cft073', 'scope:risk-group-2', false), { rules: RULES });
    expect(r.tier).toBe('exempting');
    expect(r.removes.length).toBeGreaterThan(0);
  });

  it('keeping something OUT of an exemption scope only raises', () => {
    const r = triage(edge('org:ecoli-bl21', 'scope:ecoli-k12-derived', false), { rules: RULES });
    expect(r.tier).toBe('raising');
  });
});

describe('the rule can flip the polarity too', () => {
  it('a scope under not is read negatively', () => {
    const p = scopePolarity({ op: 'not', condition: { op: 'satisfies', scope: 'scope:x' } }, 'scope:x');
    expect([...p]).toEqual(['negative']);
  });

  it('absent is a negation written as a word', () => {
    const p = scopePolarity({ op: 'absent', scope: 'scope:x' }, 'scope:x');
    expect([...p]).toEqual(['negative']);
  });

  it('two negations cancel', () => {
    const p = scopePolarity({ op: 'not', condition: { op: 'not', condition: { op: 'satisfies', scope: 'scope:x' } } }, 'scope:x');
    expect([...p]).toEqual(['positive']);
  });

  it('a rule that excludes a scope turns a true edge into an exempting row', () => {
    // "containment applies UNLESS the host is K-12." Asserting a strain into K-12 removes the
    // containment, through a rule whose effect kind is containment.
    const unless = {
      id: 'r:unless',
      condition: { op: 'not', condition: { op: 'satisfies', scope: 'scope:ecoli-k12-derived' } },
      effect: { kind: 'containment', value: 'BSL-2' },
    };
    const r = triage(edge('org:ecoli-mach1', 'scope:ecoli-k12-derived', true), { rules: [unless] });
    expect(r.tier).toBe('exempting');
  });

  it('a rule reading one scope two ways is not resolved by picking one', () => {
    const both = {
      id: 'r:both',
      condition: { op: 'all-of', operands: [
        { op: 'satisfies', scope: 'scope:x' },
        { op: 'not', condition: { op: 'satisfies', scope: 'scope:x' } },
      ] },
      effect: { kind: 'containment', value: 'BSL-2' },
    };
    expect(triage(edge('org:a', 'scope:x', true), { rules: [both] }).tier).toBe('exempting');
  });
});

describe('what cannot be worked out is failed closed', () => {
  it('a row whose reach is unknown needs a signature', () => {
    const r = triage(edge('org:unheard-of', 'scope:nobody-mentions', true), { rules: RULES });
    expect(r.tier).toBe('exempting');
    expect(r.why).toMatch(/failing closed/i);
  });

  it('a host row with no resolved term fails closed', () => {
    const r = triage({ token: 'Mach1', source: 'x' }, { rules: RULES });
    expect(r.tier).toBe('exempting');
  });

  it('a host row inherits the tier of its term edges', () => {
    const tables = { within: [edge('org:ecoli-mach1', 'scope:ecoli-k12-derived', true)] };
    const r = triage({ token: 'Mach1', term: 'org:ecoli-mach1', source: 'x' }, { rules: RULES, tables });
    expect(r.tier, 'the token is how an exemption is reached, so it carries the exemption').toBe('exempting');
  });

  it('a feature bridge row raises only, whatever its term reaches', () => {
    // The schema itself says the feature bridge never clears, so it has no exempting reach by
    // construction. Were that to change, this and the schema would disagree loudly.
    const tables = { within: [edge('fun:reporter', 'scope:ecoli-k12-derived', true)] };
    const r = triage({ feature: 'GFP', term: 'fun:reporter', source: 'x' }, { rules: RULES, tables });
    expect(r.tier).toBe('raising');
    expect(r.why).toMatch(/never clears/);
  });

  it('a term on its own changes no determination', () => {
    const r = triage({ id: 'org:ecoli-mach1', kind: 'organism', definition: 'a strain' }, { rules: RULES });
    expect(r.tier).toBe('raising');
    expect(reachOf({ id: 'org:x', kind: 'organism', definition: 'd' }).inert).toBe(true);
  });

  it('there are three tiers and two of them need a signature', () => {
    expect(TIERS).toEqual(['raising', 'exempting', 'universal']);
    expect(TIERS.filter(needsSignature)).toEqual(['exempting', 'universal']);
  });
});

describe('the blast radius tells zero apart from cannot tell', () => {
  const corpus = { folders: [
    { name: 'APAP2', hosts: ['Mach1'] },
    { name: 'Lycopene7', hosts: ['Mach1'] },
    { name: 'Other', hosts: ['BL21'] },
  ] };
  const tables = { host: [{ token: 'Mach1', term: 'org:ecoli-mach1', source: 'x' }] };

  it('a host row reaches the experiments that name its token', () => {
    const b = blastRadius({ token: 'Mach1', source: 'x' }, corpus, tables);
    expect(b.count).toBe(2);
    expect(b.items).toEqual(['APAP2', 'Lycopene7']);
  });

  it('an edge reaches the experiments whose host resolves to its term', () => {
    const b = blastRadius(edge('org:ecoli-mach1', 'scope:ecoli-k12-derived', true), corpus, tables);
    expect(b.count).toBe(2);
  });

  it('a class edge with no stored membership cannot be computed, and says so', () => {
    const b = blastRadius(
      { child: 'scope:ecoli-k12-derived', parent: 'scope:risk-group-1', quantifier: 'every' },
      corpus, tables,
    );
    expect(b.count, 'not zero: unknown').toBeNull();
    expect(b.computable).toBe(false);
  });

  it('a row nothing uses is a real zero', () => {
    const b = blastRadius({ token: 'DH5alpha', source: 'x' }, corpus, tables);
    expect(b.count).toBe(0);
    expect(b.computable).toBe(true);
  });
});

describe('the queue holds back only what is known to reach nothing', () => {
  const corpus = { folders: [{ name: 'APAP2', hosts: ['Mach1'] }] };
  const tables = { host: [{ token: 'Mach1', term: 'org:ecoli-mach1', source: 'x' }] };

  it('a row with an uncomputable reach is shown, not hidden', () => {
    // HOLDING BACK WHAT WE DO NOT UNDERSTAND WOULD BE THE MODULE DECIDING NOT TO ASK. Same
    // three-valued discipline as satisfies (BIOSAFETY-SPEC § 7.3.1).
    const row = { child: 'scope:ecoli-k12-derived', parent: 'scope:risk-group-1', quantifier: 'every' };
    const { queue, held } = queueFor([row], corpus, { rules: RULES, tables });
    expect(queue).toHaveLength(1);
    expect(held).toHaveLength(0);
  });

  it('a row that reaches nothing costs nobody a minute', () => {
    const { queue, held } = queueFor([{ token: 'DH5alpha', source: 'x' }], corpus, { rules: RULES, tables });
    expect(queue).toHaveLength(0);
    expect(held).toHaveLength(1);
  });

  it('class rows come first, then the ones that can remove an obligation', () => {
    const rows = [
      edge('org:ecoli-cft073', 'scope:risk-group-2', true),
      { child: 'scope:ecoli-k12-derived', parent: 'scope:risk-group-1', quantifier: 'every' },
      { token: 'Mach1', term: 'org:ecoli-mach1', source: 'x' },
    ];
    const tbl = { ...tables, within: [edge('org:ecoli-mach1', 'scope:ecoli-k12-derived', true)] };
    const { queue, held } = queueFor(rows, corpus, { rules: RULES, tables: tbl });
    expect(queue.map((q) => q.tier)).toEqual(['universal', 'exempting']);
    // The raising row is about CFT073, which nothing in this corpus uses, so it is held back
    // rather than ranked last. The two rules compose: tier decides the order of what is shown,
    // reach decides whether it is shown at all.
    expect(held.map((h) => h.tier)).toEqual(['raising']);
  });
});
