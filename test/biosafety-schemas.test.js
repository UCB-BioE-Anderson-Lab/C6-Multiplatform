/**
 * The biosafety schemas hold the line.
 *
 * `docs/BIOSAFETY-SPEC.md` and `docs/BIOSAFETY-ONTOLOGY.md` make a short list of claims that are
 * about the SHAPE of the records rather than about any code, and so can be enforced before a
 * single function exists. They are the claims whose violation would not look like a bug:
 * a `risk_group` field on a term reads like a convenience, a `conclusion` field on a fact reads
 * like a shortcut, and either one quietly undoes the design.
 *
 * **A VOCABULARY THAT DRIFTS BETWEEN TWO SCHEMAS IS THE FAILURE WORTH CATCHING.** If
 * `biosafety.fact.kind` and `biosafety.term.kind` ever list different kinds, every join between
 * them half works, and nothing reports it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SHARABLES = path.join(root, 'sharables');

const files = fs.readdirSync(SHARABLES).filter((f) => /^biosafety\..*\.schema\.json$/.test(f));
const recs = Object.fromEntries(files.map((f) => {
  const rec = JSON.parse(fs.readFileSync(path.join(SHARABLES, f), 'utf8'));
  return [rec.id, { file: f, rec, def: rec.definition }];
}));
const by = (id) => {
  const hit = recs[id];
  if (!hit) throw new Error(`no such schema record: ${id}`);
  return hit;
};

/** The eleven kinds, as `biosafety.term` declares them. Every other list is checked against it. */
const KINDS = by('biosafety.term.schema').def.properties.kind.enum;

/** The nine effect kinds, as `biosafety.rule` declares them. */
const EFFECTS = by('biosafety.rule.schema').def.properties.effect.properties.kind.enum;

describe('the biosafety schema records are well formed', () => {
  it('there are schemas to check', () => expect(files.length).toBeGreaterThan(10));

  for (const [id, { file, rec, def }] of Object.entries(recs)) {
    describe(id, () => {
      it('is a schema with a definition and an index', () => {
        expect(rec.type, file).toBe('schema');
        expect(def, file).toBeTruthy();
        expect(rec.index, file).toBeTruthy();
      });

      it('indexes only fields it defines', () => {
        for (const field of Object.keys(rec.index)) {
          expect(def.properties, `${file}: index names ${field}`).toHaveProperty(field);
        }
      });

      it('says in its notes why it has no instances yet', () => {
        expect(rec.notes, file).toMatch(/NO INSTANCES WRITTEN YET/);
      });
    });
  }
});

describe('a term carries no risk group, containment level or list membership', () => {
  /**
   * BIOSAFETY-ONTOLOGY § 2.2, and the reason the whole module is auditable: Risk Group 2 is not
   * a property of *E. coli* CFT073, it is what Appendix B says about it, as of a date. A field
   * has no date and no citation, so a field cannot hold it.
   */
  const FORBIDDEN = ['risk_group', 'riskGroup', 'risk', 'bsl', 'containment', 'severity', 'score',
    'is_select_agent', 'select_agent', 'hazard', 'level'];

  for (const id of ['biosafety.term.schema', 'biosafety.scope.schema', 'biosafety.within.schema']) {
    it(`${id} defines none of them`, () => {
      const props = Object.keys(by(id).def.properties);
      for (const bad of FORBIDDEN) expect(props, `${id} defines ${bad}`).not.toContain(bad);
    });
  }
});

describe('the line between reduction and determination', () => {
  it('a fact has no conclusion field', () => {
    const props = Object.keys(by('biosafety.fact.schema').def.properties);
    for (const bad of ['conclusion', 'determination', 'requires', 'verdict', 'outcome']) {
      expect(props, `a fact may not carry ${bad}`).not.toContain(bad);
    }
  });

  it('a determination with no facts behind it is refused by the schema itself', () => {
    const def = by('biosafety.determination.schema').def;
    expect(def.required).toContain('facts');
    expect(def.required).toContain('rule');
    expect(def.properties.facts.minItems, 'minItems 1 IS the provenance clause').toBe(1);
  });

  it('a determination carries the date it was evaluated for', () => {
    expect(by('biosafety.determination.schema').def.required).toContain('as_of');
  });

  it('an objection points at a determination or a fact, never at both', () => {
    const def = by('biosafety.objection.schema').def;
    expect(def.oneOf.map((x) => x.required[0]).sort()).toEqual(['determination', 'fact']);
  });
});

describe('one vocabulary, not several', () => {
  it('there are eleven kinds', () => expect(KINDS).toHaveLength(11));

  it('a fact uses exactly the term kinds', () => {
    expect(by('biosafety.fact.schema').def.properties.kind.enum).toEqual(KINDS);
  });

  it('a brief may emit exactly the term kinds', () => {
    expect(by('biosafety.brief.schema').def.properties.emits.items.enum).toEqual(KINDS);
  });

  it('there are nine effect kinds and a determination carries the same nine', () => {
    expect(EFFECTS).toHaveLength(9);
    expect(by('biosafety.determination.schema').def.properties.conclusion.properties.kind.enum)
      .toEqual(EFFECTS);
  });

  it('concern and prohibition are both among them, and are not the same thing', () => {
    expect(EFFECTS).toContain('concern');
    expect(EFFECTS).toContain('prohibition');
  });

  it('every kind has exactly one id prefix, and every prefix exactly one kind', () => {
    // BIOSAFETY-ONTOLOGY § 3.1: the prefix repeats `kind` so a mis-typed reference is visible in
    // a printed table. That is only true while the mapping stays one to one.
    const pattern = by('biosafety.term.schema').def.properties.id.pattern;
    const prefixes = pattern.replace(/^\^\(|\):.*$/g, '').split('|');
    expect(prefixes).toHaveLength(KINDS.length);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });
});

describe('absence is stated, never implied', () => {
  it('an assessment must say what is open, unscreened and out of scope', () => {
    const def = by('biosafety.assessment.schema').def;
    for (const field of ['open', 'not_screened', 'out_of_scope', 'manifest', 'as_of']) {
      expect(def.required, `an empty ${field} is a claim and must be written down`).toContain(field);
    }
  });

  it('an open item says which determination it would change', () => {
    expect(by('biosafety.assessment.schema').def.properties.open.items.required)
      .toContain('why_needed');
  });

  it('a manifest names the rulesets, tables, briefs and code that produced the output', () => {
    expect(by('biosafety.assessment.schema').def.properties.manifest.required)
      .toEqual(['rulesets', 'tables', 'briefs', 'code']);
  });
});

describe('there is no vocabulary for safe', () => {
  /**
   * BIOSAFETY-SPEC § 11.3. The module can say which rules fired on which facts. It cannot say
   * that an experiment is safe, and the shortest path to it accidentally saying so is a field
   * name or an enum value that a renderer will print.
   */
  const BANNED = /^(safe|unsafe|clear|cleared|clean|passed|pass|fail|approved|ok)$/i;

  const walk = (node, where, out) => {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${where}[${i}]`, out)); return out; }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'properties') for (const name of Object.keys(v)) {
        if (BANNED.test(name)) out.push(`${where}: property "${name}"`);
      }
      if (k === 'enum') for (const val of v) {
        if (typeof val === 'string' && BANNED.test(val)) out.push(`${where}: enum value "${val}"`);
      }
      walk(v, `${where}.${k}`, out);
    }
    return out;
  };

  for (const [id, { def }] of Object.entries(recs)) {
    it(`${id} has no field or value that reads as a clean bill of health`, () => {
      expect(walk(def, id, [])).toEqual([]);
    });
  }
});

describe('scopes: defining is closed, membership is open', () => {
  /**
   * JCA 2026-12-17: *"you refer to the 'k12' lineage, and all that is in it, so hb101, mg1655
   * etc. It is an abstraction, but one upon which NIH has specifically defined rules about ...
   * A user may define their own scopes too, so how does that work?"*
   *
   * K-12 is a scope with regime authority; a lab's own strain set is a scope with local
   * authority; and the difference has to survive into every conclusion that used one.
   */
  const AUTHORITIES = ['regime', 'institution', 'local'];

  it('a scope says who stands behind it', () => {
    const def = by('biosafety.scope.schema').def;
    expect(def.required).toContain('authority');
    expect(def.properties.authority.enum).toEqual(AUTHORITIES);
  });

  it('an edge says who asserts it, separately from who owns the scope', () => {
    const def = by('biosafety.within.schema').def;
    expect(def.required).toContain('authority');
    expect(def.properties.authority.enum).toEqual(AUTHORITIES);
  });

  it('a determination carries the weakest link in its chain', () => {
    // BIOSAFETY-ONTOLOGY § 6.6.3. An exemption resting on a local membership claim is exactly
    // what a reviewer must be shown, because an exemption is what makes obligations go away.
    const def = by('biosafety.determination.schema').def;
    expect(def.required).toContain('rests_on');
    expect(def.properties.rests_on.properties.authority.enum).toEqual(AUTHORITIES);
    expect(def.properties.rests_on.properties.edges, 'the weak edges must be nameable').toBeTruthy();
  });

  it('there is no taxon-descendant basis, and nothing walks a tree', () => {
    // § 6.7. Membership is stored edges, so a basis meaning "everything beneath this" is either
    // a walk of a taxonomy we do not own or a synonym for the edges. And K-12 derivation is
    // laboratory genealogy, which no published taxonomy contains at all.
    const def = by('biosafety.scope.schema').def;
    expect(def.properties.basis.enum).toEqual(['term', 'feature', 'explicit', 'expression']);
    expect(Object.keys(def.properties), 'parent was only there for the tree walk')
      .not.toContain('parent');
  });

  it('the host bridge carries no lineage column', () => {
    // § 5.1.2, and the whole reason this section exists: a lineage string is a classification a
    // regime has rules about, stored with no citation and no date. Same mistake as risk_group,
    // one table over.
    const props = Object.keys(by('biosafety.host.schema').def.properties);
    for (const bad of ['lineage', 'strain_background', 'derivation', 'k12']) {
      expect(props, `lineage belongs in a scope edge, not in a ${bad} column`).not.toContain(bad);
    }
  });
});

describe('the three bridges each carry their evidence', () => {
  for (const id of ['biosafety.host.schema', 'biosafety.practice-of.schema', 'biosafety.feature-of.schema']) {
    it(`${id} requires a source`, () => {
      expect(by(id).def.required, 'a bridge row nobody is answerable for cannot be argued with')
        .toContain('source');
    });
  }

  it('the host bridge does not require a term, because an unknown host is an open item', () => {
    // BIOSAFETY-ONTOLOGY § 5.1.1. Requiring `term` would force a guess, and the guess would be
    // E. coli K-12, which is how an assessment becomes wrong silently.
    expect(by('biosafety.host.schema').def.required).not.toContain('term');
  });
});

describe('a question asked over a scope', () => {
  // BIOSAFETY-ONTOLOGY § 7. JCA 2026-12-17: "sans scopes, this biosafety thing is pretty
  // trivial. But with scopes ... all the reasoning has to essentially say for all the things in
  // this scope, if you made the modifications or did the practices with any of that, would the
  // risk assessment change?" A scope in the predicate is a membership test. A scope in the
  // SUBJECT is a universal, and these are the shape claims that keep a universal honest.

  it('every scope says whether its members can be listed', () => {
    // § 7.6. closure is not implied by any basis: Appendix B's list is explicit and closed, a
    // lab's own strain collection is explicit and open, and a feature scope is open always.
    const def = by('biosafety.scope.schema').def;
    expect(def.required).toContain('closure');
    expect(def.properties.closure.enum).toEqual(['closed', 'open']);
  });

  const withinBranch = () => {
    const def = by('biosafety.within.schema').def;
    const branch = (def.allOf || []).find((b) => b?.if?.properties?.child?.pattern === '^scope:');
    expect(branch, 'a scope child must be told apart from a term child by the schema').toBeTruthy();
    return branch;
  };

  it('an edge about a class carries a quantifier, and never a bare true or false', () => {
    // § 7.5. "K-12 strains are not Risk Group 2" can mean no member is, or not every member is.
    // A module that reads the second as the first has written an exemption.
    const branch = withinBranch();
    expect(branch.then.required).toContain('quantifier');
    expect(branch.then.not.required, 'holds over a class is the ambiguity').toContain('holds');
  });

  it('an edge about one thing still carries true or false', () => {
    const branch = withinBranch();
    expect(branch.else.required).toContain('holds');
    expect(branch.else.not.required).toContain('quantifier');
  });

  it('only one quantifier proves a universal, and overlap proves nothing', () => {
    // § 7.4: `every` is the row a universal is proved with, and it is proved without listing a
    // single member, which is what keeps the answer true when an unheard-of strain arrives.
    expect(by('biosafety.within.schema').def.properties.quantifier.enum)
      .toEqual(['every', 'none', 'some']);
  });

  it('an overlap edge must name a witness', () => {
    // § 7.2. The witnesses are the deliverable. "Some of what you described" with nothing
    // pointed at is a refusal that teaches the reader nothing.
    const def = by('biosafety.within.schema').def;
    const branch = (def.allOf || []).find((b) => b?.if?.properties?.quantifier?.const === 'some');
    expect(branch, 'a some edge with no witnesses is a shrug').toBeTruthy();
    expect(branch.then.required).toContain('witnesses');
    expect(def.properties.witnesses.minItems).toBe(1);
  });

  it('a conclusion over a scope says whether it holds for every member or only some', () => {
    // § 7.2. The difference between "BSL-2 for all of this" and "BSL-2 for one of these" is the
    // whole answer, and a report that prints the first when it means the second tells a PI to
    // contain everything at the level of the worst thing they may never do.
    const def = by('biosafety.determination.schema').def;
    expect(def.properties.holds_for.enum).toEqual(['every', 'some']);
    const needs = (def.allOf || []).find((b) => b?.if?.required?.includes('quantified_over'));
    expect(needs, 'a quantified subject with no holds_for is the failure').toBeTruthy();
    expect(needs.then.required).toContain('holds_for');
  });

  it('undetermined is not a kind of conclusion', () => {
    // § 7.3, the safety property of the whole section. An empty result meaning "no rule reaches
    // any of this" and one meaning "we could not tell for any of this" read identically to
    // anybody who is not looking for the difference, so the second is an open item, never a
    // determination and never silence.
    const def = by('biosafety.determination.schema').def;
    for (const bad of ['undetermined', 'unknown', 'none', 'cannot-tell']) {
      expect(def.properties.holds_for.enum).not.toContain(bad);
    }
    expect(by('biosafety.assessment.schema').def.required, 'where undetermined goes instead')
      .toContain('open');
  });

  it('a determination that holds for only some members carries the ones it holds for', () => {
    const def = by('biosafety.determination.schema').def;
    const branch = (def.allOf || []).find((b) => b?.if?.properties?.holds_for?.const === 'some');
    expect(branch).toBeTruthy();
    expect(branch.then.required).toContain('witnesses');
    expect(def.properties.witnesses.properties.fires.minItems).toBe(1);
  });

  it('a subject may be a class, and then it names a scope per slot', () => {
    // § 7.8. "Any fluorescent reporter into any K-12 strain by electroporation" is three slots,
    // and § 7.10: an unknown sequence has no identity either, only features, which is a class
    // by another name. The fourth audience and the first run the same evaluation.
    const subject = by('biosafety.assessment.schema').def.properties.subject;
    expect(subject.properties.kind.enum).toContain('scope');
    const branch = (subject.allOf || []).find((b) => b?.if?.properties?.kind?.const === 'scope');
    expect(branch.then.required).toContain('slots');
  });

  it('nothing in the records offers to sample a class', () => {
    // § 7.7. Where a product is too large and no universal edge exists, the answer is
    // undetermined. Not the first twenty members, not the ones the lab has used before, and not
    // a model asked whether anything in the class looks worrying. A sampled universal is a guess
    // wearing a determination's citation.
    const BAD = /^(sample|sampled|sampling|representative|typical|spot_check|worst_case|approximate)$/i;
    const walk = (node, where) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, where));
      if (!node || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node)) {
        if (k === 'properties' && v && typeof v === 'object') {
          for (const name of Object.keys(v)) {
            expect(BAD.test(name), `${where}: a ${name} field is a sampled answer`).toBe(false);
          }
        }
        if (k === 'enum' && Array.isArray(v)) {
          for (const val of v) {
            expect(BAD.test(String(val)), `${where}: ${val} is a sampled answer`).toBe(false);
          }
        }
        walk(v, where);
      }
    };
    for (const [id, { def }] of Object.entries(recs).map(([id, r]) => [id, r])) walk(def, id);
  });
});
