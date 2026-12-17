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
