import { createApp } from '../server/app.mjs';

// Only this process owns this in-memory database. Production data is never opened.
const { app, close } = createApp({ dbPath: ':memory:', publicRegistrationCode: 'Browser-only-register' });
const server = app.listen(18787, '127.0.0.1', () => console.log('Isolated E2E server: http://127.0.0.1:18787'));
function shutdown() { server.close(() => { close(); process.exit(0); }); }
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
