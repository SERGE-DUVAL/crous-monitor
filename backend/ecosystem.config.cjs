/**
 * PM2 process definition for the CROUS Monitor backend.
 *
 *   cd backend
 *   npm ci && npm run build
 *   pm2 start ecosystem.config.cjs
 *   pm2 save && pm2 startup   # survive reboots
 */
module.exports = {
  apps: [
    {
      name: 'crous-monitor',
      script: 'dist/index.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 20,
      restart_delay: 5000,
      min_uptime: '30s',
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
      },
      // Reads backend/.env at runtime via dotenv; keep secrets out of here.
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      time: true,
    },
  ],
};
