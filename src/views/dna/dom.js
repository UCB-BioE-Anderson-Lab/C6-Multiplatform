/**
 * The view's Node variant: just enough of a document for `render.js` to draw into, and a
 * serialiser that turns what it drew into SVG text.
 *
 * WHY NOT A SECOND RENDERER. `render.js` only ever builds nodes and sets attributes, so the way
 * to draw a map in a build script is to give it somewhere to build them, not to write a second
 * renderer that would answer "where is this feature" differently the first time one of them
 * changed. The Python view next door is a renderer of the same payload for the same reason: one
 * layout, many media.
 *
 * It lived as thirty copied lines inside each site builder until the folders were sorted out,
 * which is how a thing that belongs to the view ends up maintained in two places at once.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const escapeXml = (s) => String(s).replace(/[&<>"]/g, (c) => ESCAPES[c]);

// One node. The surface is what the renderer actually touches, and nothing more.
export class MiniNode {
  constructor(name) { this.name = name; this.attrs = {}; this.kids = []; this.text = ''; }
  setAttribute(k, v) { this.attrs[k] = v; }
  appendChild(c) { this.kids.push(c); return c; }
  addEventListener() {}
  querySelector() { return new MiniNode('span'); }
  set textContent(t) { this.text = t; this.kids = []; }
  get textContent() { return this.text; }
  set innerHTML(_) {}
  set className(c) { this.attrs.class = c; }
  get className() { return this.attrs.class || ''; }
}

// A `document` with the two methods the renderer calls.
export const miniDocument = () => ({
  createElementNS: (_ns, name) => new MiniNode(name),
  createElement: (name) => new MiniNode(name),
});

// Serialise a node tree to SVG or HTML text.
export function serialise(node) {
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
  if (node.kids.length) return `<${node.name}${attrs}>${node.kids.map(serialise).join('')}</${node.name}>`;
  if (node.text) return `<${node.name}${attrs}>${escapeXml(node.text)}</${node.name}>`;
  return `<${node.name}${attrs}/>`;
}

// The first node of this name anywhere in the tree, or null.
export const findNode = (node, name) =>
  (node.name === name ? node : node.kids.reduce((hit, kid) => hit || findNode(kid, name), null));

// Put a mini document in place of the browser's, so `render.js` can be imported and run here.
// Does nothing where a real document exists, so importing this in a page is harmless.
export function installDocument() {
  if (!globalThis.document) globalThis.document = miniDocument();
  return globalThis.document;
}
