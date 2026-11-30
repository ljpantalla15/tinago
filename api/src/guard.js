// Production guard (BUILD_PLAN.md 13.1). Demo accounts must never exist next to real resident data.
export const DEMO_USERNAMES = ['admin1', 'bhw1', 'bhw2', 'midwife1'];

/** Raised only when demo accounts are found. Any other failure (for example a database that cannot be reached) is a different error. */
export class DemoAccountsError extends Error {
  constructor(found) {
    super(`Refusing to run in production: demo accounts exist (${found.join(', ')}). Use a clean database and create the Admin with scripts/create-admin.js.`);
    this.name = 'DemoAccountsError';
    this.usernames = found;
  }
}

/** Demo usernames that exist in the database, active or not. */
export async function findDemoAccounts(query) {
  const { rows } = await query('SELECT username FROM users WHERE username = ANY($1::text[]) ORDER BY username', [DEMO_USERNAMES]);
  return rows.map((r) => r.username);
}

/** Throws when BHC_ENV is production and any demo account exists. In test, it does nothing. */
export async function assertNoDemoAccounts(query, bhcEnv) {
  if (bhcEnv !== 'production') return;
  const found = await findDemoAccounts(query);
  if (found.length) {
    throw new DemoAccountsError(found);
  }
}
