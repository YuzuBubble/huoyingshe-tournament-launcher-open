import { createApp } from '../server/app.mjs';

// Separate from the main E2E suite: loopback only, in-memory database, no production credentials.
const { app, close } = createApp({ dbPath: ':memory:', publicRegistrationCode: 'Spectator-only-register' });
const server = app.listen(18789, '127.0.0.1', () => console.log('Isolated spectator E2E server: 18789'));
function shutdown() { server.close(() => { close(); process.exit(0); }); }
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
