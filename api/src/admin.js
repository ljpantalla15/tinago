import bcrypt from 'bcryptjs';
import { passwordProblem } from '@bhc/shared';
import { withTransaction } from './db.js';

const USERNAME_RE = /^[a-z0-9._-]{3,50}$/;

/**
 * Creates the first Admin (BUILD_PLAN.md 13.1). Refuses when an Admin already exists: more accounts come from the Users screen.
 * No default password exists anywhere, so the caller must give one.
 */
export async function createFirstAdmin({ username, password, fullName }, tx = withTransaction) {
  if (!USERNAME_RE.test(username ?? '')) throw new Error('The username must be 3 to 50 characters: lowercase letters, digits, dot, dash, or underscore.');
  if (!fullName || !fullName.trim()) throw new Error('The full name is required.');
  const problem = passwordProblem(password, { username });
  if (problem) throw new Error(problem);
  const hash = await bcrypt.hash(password, 12);
  return tx(null, async (client) => {
    const existing = await client.query("SELECT username FROM users WHERE role = 'ADMIN' LIMIT 1");
    if (existing.rows.length) throw new Error('An Admin account already exists. Add more accounts from the Users screen.');
    const { rows } = await client.query(
      "INSERT INTO users (username, password_hash, full_name, role) VALUES ($1, $2, $3, 'ADMIN') RETURNING id, username",
      [username, hash, fullName.trim()]
    );
    return rows[0];
  });
}
