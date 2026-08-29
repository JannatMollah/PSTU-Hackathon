/**
 * Application-wide configuration constants.
 * Values that don't change between environments belong here.
 */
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

  /** CORS allowed origins for development */
  CORS_ORIGINS: ['http://localhost:3000', 'http://localhost:3001'],

  /** Token expiry durations */
  AUTH: {
    TOKEN_EXPIRY: '7d',
    REFRESH_TOKEN_EXPIRY: '30d',
    SALT_ROUNDS: 12,
  },
} as const;
