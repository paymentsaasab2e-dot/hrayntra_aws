/** PM2 config for production (api2.hryantra.com). Run from backendphase2:
 *   npm run setup
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 */
module.exports = {
  apps: [
    {
      name: 'backendphase2',
      cwd: __dirname,
      script: 'src/server.js',
      interpreter: 'node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
        PORT: '5001',
        NODE_OPTIONS: '--dns-result-order=ipv4first',
      },
    },
    {
      name: 'gci-indexer',
      cwd: __dirname,
      script: 'scripts/gci-indexer.mjs',
      interpreter: 'node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 20,
      min_uptime: '5s',
      error_file: '/var/log/gci/gci-indexer.pm2-error.log',
      out_file: '/var/log/gci/gci-indexer.pm2-out.log',
      env: {
        NODE_ENV: 'production',
        HQ_GCI_ENABLED: '0',
        GCI_INDEXER_BATCH: '500',
        GCI_INDEXER_POLL_MS: '2000',
        GCI_INDEXER_LOG: '/var/log/gci/gci-indexer.log',
      },
    },
    // Optional: run when ../backendphase3/hrms-backend is on the host.
    // Phase 2 also auto-spawns this as a child; PM2 keeps it up across restarts.
    {
      name: 'hrms-backend',
      cwd: `${__dirname}/../backendphase3/hrms-backend`,
      script: 'dist/server.js',
      interpreter: 'node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 15,
      min_uptime: '10s',
      env: {
        NODE_ENV: 'production',
        PORT: '5000',
      },
    },
  ],
};
