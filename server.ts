import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Health checks leves sem nenhum banco de dados local/remoto
  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true, mode: 'google-sheets-exclusive', ts: Date.now() });
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, mode: 'google-sheets-exclusive', ts: Date.now() });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      if (req.path.endsWith('/@vite/client')) {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (transformed?.code) {
            const safeCode = transformed.code
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '// HMR WebSocket disabled'
              )
              .replace(
                /new WebSocket\([^)]*\)/g,
                '({ addEventListener(){}, removeEventListener(){}, close(){}, send(){}, readyState: 3, OPEN: 1, CLOSED: 3 })'
              );
            res.setHeader('Content-Type', 'application/javascript');
            res.setHeader('Cache-Control', 'no-store');
            res.send(safeCode);
            return;
          }
        } catch {
          // Fallback to standard Vite middleware
        }
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath).toLowerCase();
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'firebase-messaging-sw.js' ||
            base === 'manifest.json'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor EMEB Candelário (Google Sheets Exclusivo) rodando em http://localhost:${PORT}`);
  });
}

startServer();
