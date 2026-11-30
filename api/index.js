// Entry point for Vercel (project root: api). It only re-exports the Express app. Nothing listens here.
// Podman uses src/server.js, which adds app.listen().
export { default } from './src/app.js';
