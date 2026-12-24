import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { apiRouter } from './server/routes.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Mount API routes
  app.use('/api', apiRouter);

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  return app;
}

const isVercel = Boolean(process.env.VERCEL);

if (!isVercel) {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  async function start() {
    const app = createApp();

    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distDir)) {
        app.use(express.static(distDir));
        app.get('*', (_req, res) => {
          res.sendFile(path.join(distDir, 'index.html'));
        });
      }
    }

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`GANGSAR NET server berjalan pada http://localhost:${PORT}`);
    });
  }

  start().catch((err) => {
    console.error('Gagal menjalankan server GANGSAR NET:', err);
    process.exit(1);
  });
}
