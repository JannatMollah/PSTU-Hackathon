import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { APP_CONFIG } from '@repo/config';
import { apiRouter } from './routes/index.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/error-handler.js';

/**
 * Create and configure the Express application.
 */
export function createApp(): express.Express {
  const app = express();

  // ─── Security ──────────────────────────────────────────
  app.use(helmet());
  app.use(
    cors({
      origin: [...APP_CONFIG.CORS_ORIGINS],
      credentials: true,
    }),
  );

  // ─── Body Parsing ──────────────────────────────────────
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // ─── Logging ───────────────────────────────────────────
  app.use(morgan(process.env['NODE_ENV'] === 'production' ? 'combined' : 'dev'));

  // ─── Routes ────────────────────────────────────────────
  app.get('/', (_req, res) => {
    res.json({
      success: true,
      message: `${APP_CONFIG.NAME} API Server is running`,
      endpoints: {
        health: `${APP_CONFIG.API_PREFIX}/health`,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use(APP_CONFIG.API_PREFIX, apiRouter);

  // ─── Error Handling ────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
