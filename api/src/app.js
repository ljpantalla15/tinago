import express from 'express';
import helmet from 'helmet';
import { query, checkDatabase } from './db.js';
import { errorHandler, AppError } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { meRouter } from './routes/me.js';
import { householdsRouter } from './routes/households.js';
import { residentsRouter } from './routes/residents.js';
import { masterlistsRouter } from './routes/masterlists.js';
import { usersRouter } from './routes/users.js';
import { lookupsRouter } from './routes/lookups.js';
import { devicesRouter } from './routes/devices.js';
import { syncRouter } from './routes/sync.js';
import { config } from './config.js';
import { assertNoDemoAccounts, DemoAccountsError } from './guard.js';
import { adminViewLog } from './middleware/viewLog.js';
import { roundsRouter } from './routes/rounds.js';
import { requestsRouter } from './routes/requests.js';

export const app = express();

// Trust reverse proxy (nginx) for rate limiting and IP logging
app.set('trust proxy', 1);

// Security headers
app.use(helmet());

// JSON request body parser
app.use(express.json());

// Records change while a worker is looking at them, so a cached list would
// show a directory that no longer matches the database. Never let the
// browser or a proxy hold on to an API response.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  next();
});

// In production no request is served while a demo account exists, so a host that never runs server.js is guarded too.
let guard;
app.use('/api', async (req, res, next) => {
  if (config.bhcEnv !== 'production') return next();
  try {
    guard ??= assertNoDemoAccounts(query, config.bhcEnv);
    await guard;
    return next();
  } catch (err) {
    guard = undefined; // check again on the next request
    // Only real demo accounts get this message. A failed query (no connection, wrong login, missing table) goes to the
    // error handler as what it is, so it is not mistaken for demo accounts.
    if (err instanceof DemoAccountsError) {
      return next(new AppError(503, 'unsafe_database', 'The server will not run with demo accounts in a production database.'));
    }
    console.error('Production guard could not check the database:', err?.code || err?.name, err?.message);
    return next(err);
  }
});

// Admin views of resident records leave a VIEW entry in change_log (BUILD_PLAN.md 13.2).
app.use('/api', adminViewLog);

// Health check endpoint (verifies database connectivity)
app.get('/api/health', async (req, res, next) => {
  try {
    await checkDatabase();
    res.status(200).json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

// Authentication routes
app.use('/api/auth', authRouter);
app.use('/api/me', meRouter);

// Household routes
app.use('/api/households', householdsRouter);

// Resident routes
app.use('/api/residents', residentsRouter);

// Masterlist routes
app.use('/api/masterlists', masterlistsRouter);

// User administration routes
app.use('/api/users', usersRouter);
app.use('/api/lookups', lookupsRouter);
app.use('/api/devices', devicesRouter);
app.use('/api/sync', syncRouter);
app.use('/api/rounds', roundsRouter);
app.use('/api/requests', requestsRouter);





// 404 handler for unhandled routes
app.use((req, res, next) => {
  next(new AppError(404, 'not_found', 'Route not found.'));
});

// Central error handler
app.use(errorHandler);

// Vercel and the tests use the exported app. src/server.js adds app.listen() for Podman.
export default app;
