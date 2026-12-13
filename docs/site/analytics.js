/**
 * Counting visits to this page, and nothing else.
 *
 * ONE PLACE TO TURN IT ON. Put a Google Analytics 4 measurement ID in `MEASUREMENT_ID` below and
 * this file loads gtag.js and reports page views and the handful of events named in `track()`
 * calls elsewhere on the page. Leave it empty and NOTHING IS LOADED: no third-party script, no
 * request, no cookie. That is the shipped state, so a fork of this repository does not silently
 * report to somebody else's property.
 *
 * WHAT IS REPORTED, EXACTLY. Which demo was pressed, which prompt was opened or copied, and the
 * page view gtag.js sends by itself. The arguments are fixed strings from `index.html`; nothing a
 * reader types, pastes or uploads is read here, and no demo passes its input to `track`. The
 * privacy note on the page says this in the reader's words, and the two must agree: if an event
 * is ever added that carries anything of the reader's, that note is wrong and has to change first.
 *
 * WHY NOT A COUNTER THAT NEEDS NO CONSENT. Because the question being asked is partly "did the
 * people who cloned it also read the page", and the repository's own traffic is on GitHub. One
 * service answering both halves is worth more than a purer counter answering half. A privacy-only
 * alternative (GoatCounter, Plausible, Umami) drops in at the same seam: the same `track` calls,
 * a different loader here.
 *
 * GITHUB'S OWN NUMBERS are not here and cannot be: clones, views and referrers come from the
 * repository traffic API, which needs push access, so they are collected by a scheduled job
 * outside this public repository. The page cannot see them and does not try.
 */

/** A GA4 measurement ID, like `G-XXXXXXXXXX`. Empty means no analytics at all. */
const MEASUREMENT_ID = '';

let gtag = () => {};

if (MEASUREMENT_ID) {
  window.dataLayer = window.dataLayer || [];
  gtag = function () { window.dataLayer.push(arguments); };
  gtag('js', new Date());
  // No ad personalisation, and the IP is not kept in full: the question is how many and from
  // where, not who.
  gtag('config', MEASUREMENT_ID, { anonymize_ip: true, allow_google_signals: false });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  // THE PRIVACY NOTE SAYS WHAT IS ACTUALLY RUNNING. It is written for the deployed case, where
  // there is no measurement ID and nothing is loaded; a reviewer read the page claiming visits
  // were counted while no counter existed. Turning one on rewrites the sentence with it.
  const sayCounted = () => {
    const said = document.getElementById('counting');
    if (said) {
      said.textContent = 'Visits are counted, as pages are, along with which demo was pressed and'
        + ' which prompt was copied; the counter never sees your sequences, because nothing hands'
        + ' them to it.';
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sayCounted);
  else sayCounted();
  document.head.appendChild(s);
}

/** Report one named thing a reader did. A no-op when no measurement ID is set. */
export function track(event, params = {}) {
  if (!MEASUREMENT_ID) return;
  gtag('event', event, params);
}

export const analyticsOn = Boolean(MEASUREMENT_ID);
