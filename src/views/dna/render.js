/**
 * Browser renderer for a `dna.view` payload. A VIEW: it draws and does nothing else.
 *
 * `src/views/dna/layout.js` decides every coordinate, exactly as it does for the Python view in
 * `src/views/dna/dna_view.py`; this file turns those coordinates into SVG for a web page. Same rule as
 * the Python one (C11 § 7.7): no arithmetic on anything a reader will read off the page. The two
 * renderers draw the same payload in two places, so neither is a second answer to "where is this
 * feature" — the layout is the only answer.
 *
 * Difference from the Python view: there, zoom is a link that asks the producer again. Here the
 * producer is `layout()` in this same page, so a zoom control calls it again directly. Still a new
 * request with a full argument set, still no layout in the view.
 */

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, text) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}

const pts = (points) => points.map(([x, y]) => `${x},${y}`).join(' ');

function title(node, text) {
  if (text) node.appendChild(el('title', {}, text));
  return node;
}

/* ---------------------------------------------------------------- levels */

function drawCircular(d, svg) {
  for (const r of d.rings) svg.appendChild(el('circle', { cx: r.cx, cy: r.cy, r: r.r, class: 'dv-ring' }));
  for (const t of d.ticks) {
    svg.appendChild(el('line', { x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2, class: 'dv-tick' }));
    svg.appendChild(el('text', { x: t.lx, y: t.ly, 'text-anchor': t.anchor, class: 'dv-ticklabel' }, t.label));
  }
  if (d.origin) {
    const o = d.origin;
    svg.appendChild(el('line', { x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, class: 'dv-origin' }));
    svg.appendChild(el('text', { x: o.lx, y: o.ly, 'text-anchor': 'middle', class: 'dv-ticklabel' }, o.label));
  }
  for (const f of d.features) {
    svg.appendChild(title(el('polygon', { points: pts(f.points), fill: f.color, class: 'dv-feature' }), f.name));
  }
  for (const l of d.labels) {
    if (l.leader) svg.appendChild(el('line', { x1: l.leader.x1, y1: l.leader.y1, x2: l.leader.x2, y2: l.leader.y2, class: 'dv-leader' }));
    svg.appendChild(el('text', { x: l.x, y: l.y, 'text-anchor': l.anchor, class: 'dv-label' }, l.text));
  }
  if (d.centre) {
    d.centre.lines.forEach((line, i) => {
      svg.appendChild(el('text', {
        x: d.centre.x, y: d.centre.y + i * 20, 'text-anchor': 'middle',
        class: i === 0 ? 'dv-centre-name' : 'dv-centre-sub',
      }, line));
    });
  }
  for (const m of d.marks || []) drawMark(m, svg);
}

function drawLinear(d, svg) {
  const b = d.backbone;
  svg.appendChild(el('line', { x1: b.x1, y1: b.y, x2: b.x2, y2: b.y, class: 'dv-backbone' }));
  if (d.ruler) svg.appendChild(el('line', { x1: d.ruler.x1, y1: d.ruler.y, x2: d.ruler.x2, y2: d.ruler.y, class: 'dv-ruler' }));
  for (const t of d.ticks) {
    svg.appendChild(el('line', { x1: t.x, y1: t.y1, x2: t.x, y2: t.y2, class: 'dv-tick' }));
    svg.appendChild(el('text', { x: t.x, y: t.ly, 'text-anchor': 'middle', class: 'dv-ticklabel' }, t.label));
  }
  for (const e of d.ends || []) {
    svg.appendChild(el('text', {
      x: e.x + (e.side === 'left' ? -10 : 10), y: e.y + 4,
      'text-anchor': e.side === 'left' ? 'end' : 'start', class: 'dv-end',
    }, e.text));
  }
  for (const f of d.features) {
    svg.appendChild(title(el('polygon', { points: pts(f.points), fill: f.color, class: 'dv-feature' }), f.name));
    if (f.label) {
      svg.appendChild(el('text', { x: f.label.x, y: f.label.y, 'text-anchor': f.label.anchor || 'middle', class: 'dv-label' }, f.label.text));
    }
  }
  for (const m of d.marks || []) drawMark(m, svg);
}

function drawSequence(d, svg) {
  for (const row of d.rows) {
    svg.appendChild(el('text', { x: d.label_x, y: row.label_y, 'text-anchor': 'end', class: 'dv-ticklabel' }, row.left_label));
    svg.appendChild(el('text', { x: row.right_x, y: row.label_y, class: 'dv-ticklabel' }, row.right_label));
    for (const strand of [row.top, row.bottom]) {
      if (!strand) continue;
      svg.appendChild(el('text', {
        x: strand.x, y: strand.y, class: 'dv-seq',
        textLength: strand.width, lengthAdjust: 'spacing',
      }, strand.text));
    }
    for (const f of row.features || []) {
      svg.appendChild(title(el('rect', { x: f.x, y: f.y, width: f.width, height: f.height, fill: f.color, class: 'dv-seqfeature' }), f.name));
      if (f.label) svg.appendChild(el('text', { x: f.label.x, y: f.label.y, class: 'dv-label' }, f.label.text));
    }
    for (const m of row.marks || []) {
      svg.appendChild(title(el('rect', { x: m.x, y: m.y, width: m.width, height: m.height, class: 'dv-mark' }), m.label));
    }
  }
  if (d.strand_note) svg.appendChild(el('text', { x: 8, y: 14, class: 'dv-note' }, d.strand_note));
}

function drawMolecule(d, svg) {
  for (const r of d.ruler || []) svg.appendChild(el('text', { x: r.x, y: r.y, 'text-anchor': 'middle', class: 'dv-ticklabel' }, r.label));
  for (const o of d.overhangs || []) {
    svg.appendChild(title(el('rect', { x: o.x, y: o.y, width: o.w, height: o.h, class: 'dv-overhang' }), o.label));
    svg.appendChild(el('text', { x: o.x + o.w / 2, y: o.y - 6, 'text-anchor': 'middle', class: 'dv-note' }, o.label));
  }
  for (const p of d.pairs || []) svg.appendChild(el('line', { x1: p.x, y1: p.y1, x2: p.x, y2: p.y2, class: 'dv-hbond' }));
  for (const s of d.strands || []) {
    svg.appendChild(el('text', { x: s.label_x, y: s.label_y, class: 'dv-note' }, s.direction));
    for (const b of s.backbone || []) svg.appendChild(el('line', { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, class: 'dv-strandline' }));
    for (const n of s.nucleotides || []) {
      svg.appendChild(title(el('polygon', { points: pts(n.sugar), class: 'dv-sugar' }), d.sugar_name));
      svg.appendChild(el('line', { x1: n.glyco.x1, y1: n.glyco.y1, x2: n.glyco.x2, y2: n.glyco.y2, class: 'dv-glyco' }));
      svg.appendChild(el('rect', { x: n.base.x, y: n.base.y, width: n.base.w, height: n.base.h, rx: 3, class: 'dv-base' }));
      svg.appendChild(el('text', { x: n.base.tx, y: n.base.ty, 'text-anchor': 'middle', class: 'dv-baseletter' }, n.base.letter));
    }
    for (const p of s.phosphates || []) svg.appendChild(title(el('circle', { cx: p.x, cy: p.y, r: 5, class: 'dv-phos' }), 'phosphate'));
    for (const e of s.ends || []) {
      svg.appendChild(el('line', { x1: e.x1, y1: e.y, x2: e.x2, y2: e.y, class: 'dv-strandline' }));
      if (e.chem) svg.appendChild(title(el('circle', { cx: e.gx, cy: e.gy, r: 5, class: e.kind === 'phosphate' ? 'dv-phos' : 'dv-oh' }), e.title));
      svg.appendChild(title(el('text', { x: e.px, y: e.py, 'text-anchor': e.anchor, class: 'dv-note' }, e.prime), e.title));
    }
  }
  for (const f of d.features || []) {
    svg.appendChild(title(el('rect', { x: f.x, y: f.y, width: f.width, height: f.height, fill: f.color, class: 'dv-seqfeature' }), f.name));
  }
  for (const m of d.marks || []) drawMark(m, svg);
}

function drawMark(m, svg) {
  if (m.points) svg.appendChild(title(el('polygon', { points: pts(m.points), class: 'dv-mark' }), m.label));
  else if (m.width !== undefined) svg.appendChild(title(el('rect', { x: m.x, y: m.y, width: m.width, height: m.height, class: 'dv-mark' }), m.label));
}

const DRAW = { circular: drawCircular, linear: drawLinear, sequence: drawSequence, molecule: drawMolecule };

/* ------------------------------------------------------------- the view */

/**
 * Render one payload into `host`. `onRequest(args)` is called with a complete argument set when
 * the reader asks for a different view (a level, a zoom, a feature); the caller runs `layout()`
 * again and renders the result. Without it, those controls are not drawn.
 */
export function renderDna(payload, host, onRequest) {
  const p = payload;
  host.textContent = '';
  const wrap = document.createElement('div');
  wrap.className = 'dv';

  const head = document.createElement('div');
  head.className = 'dv-head';
  head.innerHTML = `<span class="dv-name"></span><span class="dv-facts"></span>`;
  head.querySelector('.dv-name').textContent = p.name || 'DNA';
  if (p.molecule) {
    const m = p.molecule;
    head.querySelector('.dv-facts').textContent =
      [m.length_label, m.topology, m.strands === 'single' ? 'single-stranded' : null, p.region && !p.region.whole ? p.region.label : null]
        .filter(Boolean).join(' · ');
  }
  wrap.appendChild(head);

  if (p.status !== 'drawn') {
    const note = document.createElement('p');
    note.className = 'dv-absence';
    note.textContent = p.problem || 'Nothing could be drawn.';
    wrap.appendChild(note);
    host.appendChild(wrap);
    return;
  }

  if (onRequest && p.levels) {
    const bar = document.createElement('div');
    bar.className = 'dv-controls';
    for (const lv of p.levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = lv.label;
      b.className = 'dv-btn' + (lv.current ? ' is-current' : '');
      b.disabled = !lv.available || lv.current;
      if (!lv.available) b.title = 'Too much sequence to draw this way';
      b.addEventListener('click', () => onRequest(lv.args));
      bar.appendChild(b);
    }
    for (const n of p.nav || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n.label;
      b.className = 'dv-btn dv-btn-nav';
      b.addEventListener('click', () => onRequest(n.args));
      bar.appendChild(b);
    }
    wrap.appendChild(bar);
  }

  const d = p.drawing;
  // The drawing's own size, so it renders at the size it was laid out for and shrinks only when
  // the screen is narrower than that. Stretching a plasmid map to fill a wide page makes a
  // 2,686 bp circle a metre across and tells the reader nothing extra.
  const svg = el('svg', {
    viewBox: `0 0 ${d.width} ${d.height}`, width: d.width, height: d.height, class: 'dv-svg',
    role: 'img', 'aria-label': `${p.name}, ${p.level} view`,
  });
  (DRAW[d.kind] || (() => {}))(d, svg);
  wrap.appendChild(svg);
  if (d.caption) {
    const cap = document.createElement('p');
    cap.className = 'dv-caption';
    cap.textContent = d.caption;
    wrap.appendChild(cap);
  }

  const f = p.features;
  if (f) {
    const note = document.createElement('p');
    note.className = 'dv-note-line';
    if (f.status === 'annotated') {
      note.textContent = `${f.total} feature${f.total === 1 ? '' : 's'} annotated` + (f.table_note ? ` · ${f.table_note}` : '');
    } else if (f.status === 'none_annotated') {
      note.textContent = 'This file carries no features.';
    } else {
      note.textContent = 'This format cannot carry features, so none are shown.';
    }
    wrap.appendChild(note);
  }

  host.appendChild(wrap);
}

export default renderDna;
