'use strict';
const store = require('./src/store');
const auth = require('./src/auth');
const { app } = require('./src/app');

store.load();
auth.initAuth();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`\n  Сайт:      http://${HOST}:${PORT}/`);
  console.log(`  Приложение: http://${HOST}:${PORT}/admin\n`);
});

process.on('SIGTERM', () => {
  store.saveSync();
  server.close(() => process.exit(0));
});
