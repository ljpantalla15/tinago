// First run in production: podman exec -it bhc-api node scripts/create-admin.js
// Asks for the Admin username, full name, and password. The password is not shown and not stored anywhere but the database (hashed).
import readline from 'node:readline';
import { createFirstAdmin } from '../src/admin.js';
import { pool } from '../src/db.js';

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (text) => { if (text.includes(question)) rl.output.write(text); }; // echo the prompt, not the typing
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

try {
  const username = (await ask('Admin username: ')).trim();
  const fullName = await ask('Full name: ');
  const password = await ask('Password (at least 12 characters): ', { hidden: true });
  const again = await ask('Type the password again: ', { hidden: true });
  if (password !== again) throw new Error('The two passwords are different.');
  const admin = await createFirstAdmin({ username, password, fullName });
  console.log(`Created Admin "${admin.username}".`);
} catch (err) {
  console.error(`Not created: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
