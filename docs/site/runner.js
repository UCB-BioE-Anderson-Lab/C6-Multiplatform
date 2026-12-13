/**
 * The editors beside the demos: a script, a Run button, and the output it printed.
 *
 * The script is the honest version of what the button above it does, as a reader would write it
 * for `node`. It is editable, and pressing Run executes exactly what is in the box: the worker in
 * `worker.js` evaluates it against this site's copy of `src/`, so the functions are this
 * repository's own, not a transcript of a run somebody else did.
 */
import { track } from './analytics.js';

const VERSION = new URL(import.meta.url).search;
const SITE = new URL('../../', import.meta.url).href;   // the repository root, as Pages serves it
const LIMIT = 20000;                                     // ms before a runaway script is stopped

function line(term, stream, text) {
  const span = document.createElement('span');
  span.className = stream === 'err' ? 'term-err' : 'term-out';
  span.textContent = `${text}\n`;
  term.appendChild(span);
  term.scrollTop = term.scrollHeight;
}

export function wireCode(root = document) {
  for (const panel of root.querySelectorAll('[data-code]')) {
    const area = panel.querySelector('textarea');
    const term = panel.querySelector('[data-term]');
    const runBtn = panel.querySelector('[data-code-run]');
    const resetBtn = panel.querySelector('[data-code-reset]');
    const copyBtn = panel.querySelector('[data-code-copy]');
    if (!area || !term || !runBtn) continue;

    const original = area.value;
    let worker = null;
    let timer = null;

    function stop(note) {
      if (worker) { worker.terminate(); worker = null; }
      clearTimeout(timer);
      runBtn.textContent = 'Run';
      panel.classList.remove('is-running');
      if (note) line(term, 'err', note);
    }

    runBtn.addEventListener('click', () => {
      if (worker) { stop('stopped'); return; }
      term.textContent = '';
      panel.classList.add('is-running');
      runBtn.textContent = 'Stop';
      worker = new Worker(new URL(`./worker.js${VERSION}`, import.meta.url), { type: 'module' });
      worker.onmessage = (event) => {
        const msg = event.data;
        if (msg.done) {
          if (!term.textContent) line(term, 'out', '(the script printed nothing)');
          stop();
          return;
        }
        line(term, msg.stream, msg.text);
      };
      worker.onerror = (event) => {
        line(term, 'err', event.message || 'the script could not be started');
        stop();
      };
      worker.postMessage({ code: area.value, base: SITE });
      timer = setTimeout(() => stop(`stopped after ${LIMIT / 1000} seconds`), LIMIT);
      track('code_run', { demo: panel.dataset.code });
    });

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        area.value = original;
        term.textContent = '';
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const was = copyBtn.textContent;
        try {
          await navigator.clipboard.writeText(area.value);
          copyBtn.textContent = 'Copied';
        } catch {
          area.select();
          copyBtn.textContent = 'Select and copy';
        }
        track('code_copied', { demo: panel.dataset.code });
        setTimeout(() => { copyBtn.textContent = was; }, 1600);
      });
    }

    // Tab belongs to the script, not to the next control: this is an editor. But a box that eats
    // Tab and gives nothing back is a trap for anyone moving through the page by keyboard: there
    // was no way out of it without a mouse. Escape hands the next Tab back to the page, which is
    // the behaviour a screen reader user expects of an editor, and the box says so.
    let leaving = false;
    const noteId = `${panel.id || `code-${panel.dataset.code}`}-tabnote`;
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { leaving = true; return; }
      if (e.key !== 'Tab') { leaving = false; return; }
      if (leaving) { leaving = false; return; }                  // let it move to the next control
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b, value } = area;
      area.value = `${value.slice(0, a)}  ${value.slice(b)}`;
      area.selectionStart = area.selectionEnd = a + 2;
    });
    const note = document.createElement('p');
    note.id = noteId;
    note.className = 'small muted tab-note';
    note.textContent = 'Tab indents. Press Escape, then Tab, to leave the editor.';
    area.after(note);
    area.setAttribute('aria-describedby', noteId);
  }
}
