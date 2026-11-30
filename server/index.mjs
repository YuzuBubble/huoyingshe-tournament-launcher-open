import { createApp } from './app.mjs';

const { app, close } = createApp({ dbPath: process.env.DB_PATH || undefined });
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => console.log(`赛事服务已启动：http://${host}:${port}`));
function shutdown() { server.close(() => { close(); process.exit(0); }); }
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
