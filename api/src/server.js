import { app } from './app.js';
import { config } from './config.js';
import { pool, query } from './db.js';
import { assertNoDemoAccounts } from './guard.js';

try {
  await assertNoDemoAccounts(query, config.bhcEnv);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const server = app.listen(config.port, () => {
  console.log(`BHC API server running on port ${config.port} (${config.nodeEnv})`);
});

// Graceful shutdown handling
const shutdown = async () => {
  console.log('Shutting down BHC API server...');
  server.close(async () => {
    try {
      await pool.end();
      console.log('Database pool closed.');
      process.exit(0);
    } catch (err) {
      console.error('Error closing database pool:', err);
      process.exit(1);
    }
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
