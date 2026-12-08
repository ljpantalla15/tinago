// Tests write, change, and remove rows, so they may only run against a database on this computer.
// .env can hold the production DATABASE_URL, and config.js loads .env.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True under `node --test`, and when a test file is run directly with `node`. */
export const isTestRun = (env = process.env, argv = process.argv) => Boolean(env.NODE_TEST_CONTEXT) || /\.test\.js$/.test(argv[1] || '');

/** Throws unless the URL points at this computer. The message never repeats any part of the URL. */
export function assertLocalDatabase(databaseUrl) {
  let local = false;
  try {
    const url = new URL(databaseUrl);
    // A ?host= parameter would override the host in the URL.
    local = LOCAL_HOSTS.has(url.hostname) && !url.searchParams.has('host');
  } catch { /* a URL that cannot be read is not proven local */ }
  if (!local) {
    throw new Error('Tests refused: DATABASE_URL is not a database on this computer. Set DATABASE_URL to the local test database (127.0.0.1) and run the tests again.');
  }
}
