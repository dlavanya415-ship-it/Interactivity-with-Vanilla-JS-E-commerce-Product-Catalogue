import fs from 'node:fs';
import path from 'node:path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'serve-and-copy-external-config',
        configureServer(server) {
          server.middlewares.use('/config/catalogue.config.json', (_req, res) => {
            const configPath = path.resolve(__dirname, 'config/catalogue.config.json');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(fs.readFileSync(configPath, 'utf8'));
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcConfig = path.resolve(__dirname, 'config/catalogue.config.json');
          const distConfigDir = path.resolve(distDir, 'config');
          if (fs.existsSync(distDir) && fs.existsSync(srcConfig)) {
            fs.mkdirSync(distConfigDir, {recursive: true});
            fs.copyFileSync(srcConfig, path.resolve(distConfigDir, 'catalogue.config.json'));
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
