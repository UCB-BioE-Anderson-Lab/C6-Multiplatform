/**
 * The small amount of DOM each demo shares. No C6 in here: this file knows about tables and
 * elements, and nothing about DNA, freezers or plates.
 *
 * Kept deliberately thin. A demo that needs a shape of its own builds it itself, because the
 * alternative is a growing component library whose job is to hide what each demo is doing, and
 * the point of these demos is that what they are doing is visible.
 */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const T = '\t';

/** An element, with attributes and text. */
export function el(name, attrs = {}, text) {
  const n = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v);
  }
  if (text !== undefined) n.textContent = text;
  return n;
}

/**
 * `tag-ok` / `tag-bad` with a word beside it: the one line that says what a run produced.
 *
 * It is also what gets said out loud. The demo's live region is put in place by `wireStatus()`
 * in app.js before anything runs, because a region that arrives with its own text is announced
 * by some screen readers and not by others. Writing the same words there is the whole of it.
 */
export function badge(host, kind, word, aside = '') {
  const row = el('div', { class: 'badge-row' });
  row.appendChild(el('span', { class: `tag tag-${kind}` }, word));
  if (aside) row.appendChild(el('span', { class: 'muted small' }, aside));
  host.appendChild(row);
  const live = host.closest('[data-demo]')?.querySelector('.demo-live');
  if (live) live.textContent = aside ? `${word}, ${aside}` : word;
  return row;
}

/**
 * A table from rows of cells. A cell is a string, or `{text, class, html}`.
 * `head` is the column names, or null for a table with no header.
 */
export function table(head, rows, cls = 'steps') {
  const t = el('table', { class: cls });
  if (head) {
    const thead = el('thead');
    const tr = el('tr');
    for (const h of head) tr.appendChild(el('th', {}, h));
    thead.appendChild(tr);
    t.appendChild(thead);
  }
  const body = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    for (const cell of row) {
      const c = typeof cell === 'string' ? { text: cell } : (cell || {});
      const td = el('td', { class: c.class });
      if (c.html !== undefined) td.innerHTML = c.html; else td.textContent = c.text ?? '';
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  t.appendChild(body);
  return t;
}

/** The red box a demo prints instead of a result. Never an empty panel: absence is not zero. */
export function fail(host, message) {
  host.innerHTML = '';
  badge(host, 'bad', 'did not run');
  const pre = el('pre', { class: 'out result-bad' }, message);
  host.appendChild(pre);
}

/** Fetch a file out of the repository the page is served from. Throws with the path in it. */
export async function fetchText(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`could not fetch ${path}: the server answered ${res.status}`);
  return res.text();
}

export async function fetchJson(path) {
  return JSON.parse(await fetchText(path));
}

/** Wait a beat so the browser paints what was just appended, for a demo that draws in steps. */
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
