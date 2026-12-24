/**
 * fetch-page.mjs
 * One page of a paginated walk. A page that fails must never look like the end
 * of the list: it is retried twice and then thrown, so the aggregator keeps the
 * previous rows and records the error.
 *
 * A refusal (403, 429, bot challenge) is never retried.
 */
export const RETRY = { delays: [2000, 5000] }; // tests set these to 0

const CHALLENGE = /<title>\s*(?:Just a moment|Attention Required)|cf-browser-verification|Request unsuccessful\. Incapsula/i;

/**
 * @param {object} o
 * @param {string} o.source
 * @param {number} o.page     1-based; 400/404 on page 2 or later is the normal end
 * @param {() => Promise<{status:number, body?:string}>} o.attempt  throws on network errors
 * @param {(body:string) => any} [o.parse]
 * @returns the (parsed) body, or null past the last page
 */
export async function fetchPage({ source, page, attempt, parse = (b) => b }) {
  for (let i = 0; ; i++) {
    let status, body, reason;
    try {
      ({ status, body = '' } = await attempt(i));
    } catch (err) {
      reason = `network error: ${err.message}`;
    }
    const fail = (why) => new Error(`${source}: page ${page} failed (${why})`);
    if (!reason) {
      const challenged = CHALLENGE.test(String(body).slice(0, 5000));
      if (status === 403 || status === 429 || challenged) {
        throw fail(`HTTP ${status}${challenged ? ', bot challenge' : ''}`);
      }
      if (page >= 2 && (status === 400 || status === 404)) return null;
      if (status >= 200 && status < 300) {
        try { return parse(body); } catch (err) { reason = `HTTP ${status}, unreadable body: ${err.message}`; }
      } else {
        reason = `HTTP ${status}`;
      }
    }
    if (i >= RETRY.delays.length) throw fail(reason);
    await new Promise((r) => setTimeout(r, RETRY.delays[i]));
  }
}

/** attempt() for plain fetch. `init` may be a function, for a fresh abort signal per try. */
export const httpAttempt = (url, init) => async () => {
  const res = await fetch(url, typeof init === 'function' ? init() : init);
  return { status: res.status, body: await res.text() };
};

/** attempt() for a Playwright archive page that must show `selector`. */
export const gotoAttempt = (page, url, selector, timeout) => async () => {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
  const status = res?.status() ?? 200;
  if (status < 400) {
    try {
      await page.waitForSelector(selector, { timeout });
    } catch (err) {
      const body = await page.content();
      if (!CHALLENGE.test(body.slice(0, 5000))) throw err;
      return { status, body };
    }
  }
  return { status, body: await page.content() };
};
