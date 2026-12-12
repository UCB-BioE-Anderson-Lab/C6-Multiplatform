/**
 * The script runner, off the main thread.
 *
 * Each demo on the front page carries the same work written as a script, in an editor the reader
 * can change. Pressing Run sends that text here, to a module worker, which evaluates it and sends
 * back whatever it printed. The scripts are ordinary Node scripts: saved at the root of a clone
 * of this repository they run under `node` unchanged, and that is the point of showing them.
 *
 * Two specifiers are rewritten on the way in, and nothing else is touched:
 *
 *   './src/...'   the library itself, rewritten to this site's copy of the same file. The reader
 *                 is running the repository's own source either way.
 *   'node:fs'     a shim below, whose `readFileSync` fetches the path out of the site instead of
 *                 off a disk. The repository's files are all served here, so a script that reads
 *                 `test/fixtures/tlib3/inventory.txt` gets that file, the same bytes Node reads.
 *
 * A worker is used for three reasons: a script that loops forever cannot lock the page (the main
 * thread terminates it), the fetch `readFileSync` needs is allowed to be synchronous here, and
 * the reader's code cannot reach the document.
 */

const SHIM = (base) => `
const BASE = ${JSON.stringify(base)};

function slurp(path) {
  const req = new XMLHttpRequest();
  req.open('GET', new URL(String(path).replace(/^\\.\\//, ''), BASE).href, false);
  req.send(null);
  if (req.status >= 400) throw new Error("ENOENT: no such file or directory, open '" + path + "'");
  return req.responseText;
}

export function readFileSync(path) { return slurp(path); }
export function existsSync(path) { try { slurp(path); return true; } catch (e) { return false; } }
export function writeFileSync() {
  throw new Error('a page cannot write files; run this script under node for that');
}
export default { readFileSync, existsSync, writeFileSync };
`;

/** Node's console prints a string as itself and everything else inspected. This is that, roughly. */
function inspect(value, depth = 0) {
  if (typeof value === 'string') return depth ? JSON.stringify(value) : value;
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'function') return `[Function: ${value.name || 'anonymous'}]`;
  if (typeof value !== 'object') return String(value);
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
  if (depth > 2) return Array.isArray(value) ? '[Array]' : '[Object]';
  if (value instanceof Map) return `Map(${value.size}) ${inspect([...value.entries()], depth + 1)}`;
  if (value instanceof Set) return `Set(${value.size}) ${inspect([...value], depth + 1)}`;
  if (Array.isArray(value)) {
    const parts = value.slice(0, 100).map((v) => inspect(v, depth + 1));
    if (value.length > 100) parts.push(`... ${value.length - 100} more items`);
    return `[ ${parts.join(', ')} ]`;
  }
  const parts = Object.entries(value).slice(0, 50)
    .map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${inspect(v, depth + 1)}`);
  return parts.length ? `{ ${parts.join(', ')} }` : '{}';
}

const format = (args) => args.map((a) => inspect(a)).join(' ');

/** Only import specifiers are rewritten: a path inside a string the script prints stays as typed. */
function rewrite(code, base, fsUrl) {
  return code.replace(/(\bfrom\s*|\bimport\s*\(\s*)(['"])([^'"\n]+)\2/g,
    (whole, lead, quote, spec) => lead + quote + resolve(spec, base, fsUrl) + quote);
}

function resolve(spec, base, fsUrl) {
  if (spec === 'node:fs' || spec === 'fs') return fsUrl;
  if (/^(https?:|blob:|data:)/.test(spec)) return spec;
  return new URL(spec.replace(/^\.\//, ''), base).href;
}

self.onmessage = async (event) => {
  const { code, base } = event.data;
  const print = (stream, text) => self.postMessage({ stream, text });

  self.console = {
    log: (...a) => print('out', format(a)),
    info: (...a) => print('out', format(a)),
    debug: (...a) => print('out', format(a)),
    warn: (...a) => print('err', format(a)),
    error: (...a) => print('err', format(a)),
    table: (...a) => print('out', format(a)),
    group: () => {}, groupEnd: () => {}, time: () => {}, timeEnd: () => {},
  };

  let url;
  try {
    const fsUrl = URL.createObjectURL(new Blob([SHIM(base)], { type: 'text/javascript' }));
    url = URL.createObjectURL(new Blob([rewrite(code, base, fsUrl)], { type: 'text/javascript' }));
  } catch (err) {
    print('err', String(err && err.message ? err.message : err));
    self.postMessage({ done: true, failed: true });
    return;
  }

  try {
    await import(/* @vite-ignore */ url);
    self.postMessage({ done: true });
  } catch (err) {
    // A syntax error in the reader's own editing lands here too, which is what should happen.
    // The blob URL the script was evaluated from would say nothing to anybody: call it "script".
    const trace = err && err.stack ? err.stack : String(err);
    print('err', trace.split(url).join('script'));
    self.postMessage({ done: true, failed: true });
  }
};
