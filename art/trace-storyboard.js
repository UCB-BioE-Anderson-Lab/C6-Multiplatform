/**
 * Trace the twelve panel storyboard into vector line art, in the C6 palette.
 *
 * RUN ONCE, AND KEPT FOR PROVENANCE. This is not part of the build: it needs `potrace` and
 * `pngjs`, which are not dependencies of this project, and the panels it produced are committed as
 * artwork under docs/site/art/traced/. It is here so that anybody can see exactly how that artwork
 * was made from art/storyboard-12.png, and redo it:
 *
 *     npm i potrace pngjs && node art/trace-storyboard.js art/storyboard-12.png docs/site/art/traced
 *
 * The source is a raster comic. What is wanted from it is the DRAWING, not its colours: the
 * picture was made by an image model and its hues are its own, while the page has an adopted
 * guide where colour is an attention ladder and not an identity. So each panel is separated into
 * colour classes, each class is traced on its own, and the fill it gets on the way out is the
 * rung the guide gives it, not the hue it came in with.
 *
 *   ink        #111111  the drawing: every contour, and anything merely present
 *   blue       #004373  the subject of the panel
 *   vermillion #ba3a13  a second thing, where the drawing already marked one
 *   amber      #a99011  the fourth rung, used only where the art marks a measured call
 *
 * Captions are NOT traced. Text baked into artwork cannot be selected, searched, translated or
 * restyled, and it traces into hundreds of paths that mean nothing. The caption strip under each
 * panel is read out as a bitmap crop for reference and the page sets the words as live text.
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const potrace = require('potrace');

/* The holes. A panel whose science is drawn gets that region cut out of every layer, so the art
   keeps the hand, the tube and the bench and the real C6 drawing goes in where the invented one
   was. Fractions of the panel's art box: x0, y0, x1, y1. Panels not named here are traced whole:
   09, 10 and 12 are physical acts, and 12's box is drawn in perspective, which no flat grid of
   real wells can be honestly fitted into. */
const HOLES = {
  '03': [0.42, 0.06, 0.99, 0.99],
  '04': [0.50, 0.06, 0.99, 0.99],
  '05': [0.02, 0.08, 0.99, 0.95],
  '06': [0.02, 0.04, 0.99, 0.98],
  '07': [0.03, 0.02, 0.93, 0.99],
  '11': [0.01, 0.01, 0.94, 0.99],
};

/* Words baked into a drawing cannot be selected, searched, translated or corrected, and two of
   these panels label a tube with a plasmid that is not the one C6 actually found. So the lettering
   is painted out: each rect here is forced solid on the ink layer, and the page writes the real
   name over it as live text. */
const FILL_INK = {
  '02': [[0.32, 0.13, 0.96, 0.70]],
  '03': [[0.225, 0.585, 0.44, 0.775]],
  '04': [[0.295, 0.575, 0.535, 0.80], [0.045, 0.615, 0.205, 0.775]],
};

const SRC = process.argv[2] || 'src.png';
const OUT = process.argv[3] || 'out';
fs.mkdirSync(OUT, { recursive: true });

const png = PNG.sync.read(fs.readFileSync(SRC));
const { width: W, height: H, data } = png;
const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
const lum = (p) => p[0] * 0.3 + p[1] * 0.6 + p[2] * 0.1;

/* ------------------------------------------------------------------ the grid */

const gutter = at(0, 0);
const isGut = (p) => p.every((v, i) => Math.abs(v - gutter[i]) < 28);
const runs = (a) => {
  const r = []; let s = null;
  a.forEach((v, i) => { if (v > 0.8) { if (s === null) s = i; } else { if (s !== null) { r.push([s, i - 1]); s = null; } } });
  if (s !== null) r.push([s, a.length - 1]);
  return r.filter(([u, v]) => v - u >= 2);
};
const colF = []; for (let x = 0; x < W; x += 1) { let n = 0; for (let y = 0; y < H; y += 4) if (isGut(at(x, y))) n += 1; colF.push(n / (H / 4)); }
const rowF = []; for (let y = 0; y < H; y += 1) { let n = 0; for (let x = 0; x < W; x += 4) if (isGut(at(x, y))) n += 1; rowF.push(n / (W / 4)); }
const between = (gs, end) => { const out = []; for (let i = 0; i < gs.length - 1; i += 1) out.push([gs[i][1] + 1, gs[i + 1][0] - 1]); return out.filter(([a, b]) => b - a > 40 && b < end); };
const cols = between(runs(colF), W);
const rows = between(runs(rowF), H);

/* --------------------------------------------------------- the colour classes
   Every pixel is put on the nearest of these, in the source's own colours, and comes out on the
   rung named. `drop` means the region is decoration: it loses its fill and keeps only whatever
   contour the ink layer draws around it. */
const CLASSES = [
  { name: 'ink',   match: (p) => lum(p) < 110,                                   fill: '#111111' },
  { name: 'blue',  match: (p) => p[2] > 120 && p[2] - p[0] > 45 && lum(p) >= 110, fill: '#004373' },
  { name: 'verm',  match: (p) => p[0] > 120 && p[0] - p[2] > 55 && p[0] - p[1] > 45 && p[1] < 150, fill: '#ba3a13' },
  { name: 'amber', match: (p) => p[0] > 130 && p[1] > 110 && p[2] < 120 && p[0] - p[2] > 60 && p[1] - p[2] > 45, fill: '#a99011' },
];

const traceMask = (mask, w, h, fill) => new Promise((resolve, reject) => {
  const out = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i += 1) {
    const v = mask[i] ? 0 : 255;
    out.data[i * 4] = v; out.data[i * 4 + 1] = v; out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
  }
  const tmp = path.join(OUT, `.mask-${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(tmp, PNG.sync.write(out));
  potrace.trace(tmp, { threshold: 128, turdSize: 6, alphaMax: 1, optCurve: true, optTolerance: 0.25, color: fill, background: 'transparent' },
    (err, svg) => { fs.unlinkSync(tmp); if (err) reject(err); else resolve(svg); });
});

const dOf = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

(async () => {
  const panels = [];
  let n = 0;
  for (const [y0, y1] of rows) {
    for (const [x0, x1] of cols) {
      n += 1;
      // the art box ends at the last full width rule inside the cell; the caption lives below it
      let cut = y1;
      for (let y = y1 - 8; y > y0 + 40; y -= 1) {
        let run = 0, best = 0;
        for (let x = x0; x <= x1; x += 1) { if (lum(at(x, y)) < 110) { run += 1; best = Math.max(best, run); } else run = 0; }
        if (best / (x1 - x0 + 1) > 0.88) { cut = y; break; }
      }
      const w = x1 - x0 + 1, h = cut - y0 + 1;
      const id0 = String(n).padStart(2, '0');
      const hole = HOLES[id0];
      const hx0 = hole ? Math.round(hole[0] * w) : 0, hy0 = hole ? Math.round(hole[1] * h) : 0;
      const hx1 = hole ? Math.round(hole[2] * w) : -1, hy1 = hole ? Math.round(hole[3] * h) : -1;
      const fills = (FILL_INK[id0] || []).map(([a, b, c, d]) =>
        [Math.round(a * w), Math.round(b * h), Math.round(c * w), Math.round(d * h)]);
      const inFill = (x, y) => fills.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
      const layers = [];
      for (const cls of CLASSES) {
        const mask = new Uint8Array(w * h);
        let on = 0;
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            if (hole && x >= hx0 && x <= hx1 && y >= hy0 && y <= hy1) continue;
            if (inFill(x, y)) { if (cls.name === 'ink') { mask[y * w + x] = 1; on += 1; } continue; }
            const p = at(x0 + x, y0 + y);
            if (cls.match(p)) { mask[y * w + x] = 1; on += 1; }
          }
        }
        if (on < 60) continue;
        layers.push({ cls, d: dOf(await traceMask(mask, w, h, cls.fill)) });
      }
      const id = id0;
      const body = layers.map(({ cls, d }) =>
        `  <g class="ly-${cls.name}" fill="${cls.fill}" fill-rule="evenodd">\n`
        + d.map((dd) => `    <path d="${dd}"/>`).join('\n') + '\n  </g>').join('\n');
      const holeAttr = hole ? ` data-hole="${hx0} ${hy0} ${hx1 - hx0 + 1} ${hy1 - hy0 + 1}"` : '';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="panel" id="p${id}"${holeAttr}>\n${body}\n</svg>\n`;
      fs.writeFileSync(path.join(OUT, `panel-${id}.svg`), svg);
      panels.push({ id, w, h, layers: layers.map((l) => `${l.cls.name}:${l.d.length}`).join(' ') });
      console.log(`  panel ${id}  ${w}x${h}  ${panels[panels.length - 1].layers}`);
    }
  }
  console.log(`  ${panels.length} panels into ${OUT}/`);
})();
