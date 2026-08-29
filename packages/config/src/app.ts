/**
 * Application-wide configuration constants.
 * Values that don't change between environments belong here.
 * Environment-specific values (ports, URLs, secrets, CORS origins) live in
 * `ENV` (see `env.ts`).
 */
import { ENV } from './env.js';

export const APP_CONFIG = {
  /** Application name */
  NAME: 'PSTU Hackathon',

  /** API version prefix */
  API_PREFIX: '/api/v1',

  /** Default pagination settings */
  PAGINATION: {
    DEFAULT_PAGE: 1,
    DEFAULT_LIMIT: 20,
    MAX_LIMIT: 100,
  },

  /** CORS allowed origins (from environment) */
  CORS_ORIGINS: ENV.CORS_ORIGINS,

  /** Token expiry durations */
  AUTH: {
    TOKEN_EXPIRY: '7d',
    REFRESH_TOKEN_EXPIRY: '30d',
    SALT_ROUNDS: 12,
  },
} as const;
