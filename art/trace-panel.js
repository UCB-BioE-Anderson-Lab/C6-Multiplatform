/**
 * Trace ONE storyboard frame into vector line art, in the C6 palette.
 *
 * RUN ONCE, AND KEPT FOR PROVENANCE, exactly as art/trace-storyboard.js is. That script cuts a
 * twelve panel contact sheet into cells and traces each one. This one takes a single frame that
 * was drawn on its own, which is how the three scenes the first sheet never had (the packet
 * printing out, the gel being photographed, the sequencing facility) arrived. The colour handling
 * is that script's, unchanged, because the two sets of panels have to look like one hand:
 *
 *   ink        #111111  the drawing: every contour, and anything merely present
 *   blue       #004373  the subject of the panel
 *   vermillion #ba3a13  a second thing, where the drawing already marked one
 *   amber      #a99011  the fourth rung, used only where the art marks a measured call
 *
 *     npm i potrace pngjs
 *     node art/trace-panel.js art/beat-05-gel.png docs/site/art/traced/beat-05.svg \
 *          --width 366 --hole 0.443,0.304,0.778,0.495
 *
 * `--width N` box averages the frame down to N pixels across before tracing. The storyboard's own
 * cells are about 366 across and the later frames came back four times that, and a trace carries
 * its source's scale into its line weight: traced at full size beside a storyboard cell, the new
 * scenes draw with a visibly finer pen. Every panel in the film is reduced to one width first, so
 * the seven look like one hand.
 *
 * `--hole x0,y0,x1,y1` cuts that fraction of the frame out of every colour layer and records it on
 * the <svg> as `data-hole`. The build composites real output there: a photograph of a real gel
 * into the phone the drawing put in her hands, a real trace into the blank strip the instrument
 * is feeding out. The drawing keeps the hands and the bench in front of it, so the data sits
 * inside the scene rather than beside it.
 */
import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import potrace from 'potrace';

const [, , SRC, OUT] = process.argv;
if (!SRC || !OUT) {
  console.error('usage: node art/trace-panel.js <frame.png> <out.svg> [--hole x0,y0,x1,y1]');
  process.exit(2);
}
const holeArg = process.argv[process.argv.indexOf('--hole') + 1];
const HOLE = process.argv.includes('--hole') ? holeArg.split(',').map(Number) : null;
const WIDTH = process.argv.includes('--width')
  ? Number(process.argv[process.argv.indexOf('--width') + 1]) : 0;

/** Box average to `w` across: every source pixel counts once, so a hairline does not drop out. */
function reduce(png, w) {
  if (!w || w >= png.width) return png;
  const h = Math.round(png.height * w / png.width);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) {
    const sy0 = Math.floor(y * png.height / h);
    const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * png.height / h));
    for (let x = 0; x < w; x += 1) {
      const sx0 = Math.floor(x * png.width / w);
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * png.width / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        for (let sx = sx0; sx < sx1; sx += 1) {
          const i = (sy * png.width + sx) * 4;
          r += png.data[i]; g += png.data[i + 1]; b += png.data[i + 2]; n += 1;
        }
      }
      const j = (y * w + x) * 4;
      out.data[j] = r / n; out.data[j + 1] = g / n; out.data[j + 2] = b / n; out.data[j + 3] = 255;
    }
  }
  return out;
}

const png = reduce(PNG.sync.read(fs.readFileSync(SRC)), WIDTH);
const { width: W, height: H, data } = png;
const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
const lum = (p) => p[0] * 0.3 + p[1] * 0.6 + p[2] * 0.1;

const CLASSES = [
  { name: 'ink',   match: (p) => lum(p) < 110,                                    fill: '#111111' },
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
  const tmp = path.join(path.dirname(OUT), `.mask-${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(tmp, PNG.sync.write(out));
  potrace.trace(tmp, { threshold: 128, turdSize: 6, alphaMax: 1, optCurve: true, optTolerance: 0.25, color: fill, background: 'transparent' },
    (err, svg) => { fs.unlinkSync(tmp); if (err) reject(err); else resolve(svg); });
});

const dOf = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

(async () => {
  const hx0 = HOLE ? Math.round(HOLE[0] * W) : 0, hy0 = HOLE ? Math.round(HOLE[1] * H) : 0;
  const hx1 = HOLE ? Math.round(HOLE[2] * W) : -1, hy1 = HOLE ? Math.round(HOLE[3] * H) : -1;
  const layers = [];
  for (const cls of CLASSES) {
    const mask = new Uint8Array(W * H);
    let on = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (HOLE && x >= hx0 && x <= hx1 && y >= hy0 && y <= hy1) continue;
        if (cls.match(at(x, y))) { mask[y * W + x] = 1; on += 1; }
      }
    }
    if (on < 60) continue;
    layers.push({ cls, d: dOf(await traceMask(mask, W, H, cls.fill)) });
  }
  const id = path.basename(OUT, '.svg');
  const body = layers.map(({ cls, d }) =>
    `  <g class="ly-${cls.name}" fill="${cls.fill}" fill-rule="evenodd">\n`
    + d.map((dd) => `    <path d="${dd}"/>`).join('\n') + '\n  </g>').join('\n');
  const holeAttr = HOLE ? ` data-hole="${hx0} ${hy0} ${hx1 - hx0 + 1} ${hy1 - hy0 + 1}"` : '';
  fs.writeFileSync(OUT, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"`
    + ` class="panel" id="${id}"${holeAttr}>\n${body}\n</svg>\n`);
  console.log(`  ${OUT}  ${W}x${H}  ${layers.map((l) => `${l.cls.name}:${l.d.length}`).join(' ')}`);
})();
