import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { APP_CONFIG, ENV } from '@repo/config';
import { apiRouter } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { metricsMiddleware } from './metrics.js';

/**
 * Create and configure the Express application.
 */
export function createApp(): express.Express {
  const app = express();

  // ─── Metrics Middleware ─────────────────────────────────
  app.use(metricsMiddleware);

  // ─── Security ──────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          connectSrc: ["'self'", ...APP_CONFIG.CORS_ORIGINS],
          imgSrc: ["'self'", 'data:', 'https:'],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: [...APP_CONFIG.CORS_ORIGINS],
      credentials: true,
    }),
  );

  // ─── Cookie & Body Parsing ─────────────────────────────
  app.use(cookieParser(ENV.AUTH_SECRETS.SESSION_COOKIE_SECRET));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // ─── Request correlation ───────────────────────────────
  // Must run before routes and the error handler so every response carries
  // `meta.requestId` (PRD §14.1) and logs are correlatable.
  app.use(requestIdMiddleware);

  // ─── Logging ───────────────────────────────────────────
  app.use(morgan(process.env['NODE_ENV'] === 'production' ? 'combined' : 'dev'));

  // ─── Routes ────────────────────────────────────────────
  app.get('/', (req, res) => {
    res.json({
      data: {
        name: APP_CONFIG.NAME,
        message: 'API Server is running',
        endpoints: {
          health: `${APP_CONFIG.API_PREFIX}/health`,
        },
      },
      meta: { requestId: req.requestId },
    });
  });

  app.use(APP_CONFIG.API_PREFIX, apiRouter);
  // Also mount under /api so callbacks matching GOOGLE_REDIRECT_URI (http://localhost:4000/api/auth/google/callback) resolve
  app.use('/api', apiRouter);

  // ─── Error Handling ────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
