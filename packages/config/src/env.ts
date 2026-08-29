/**
 * Type-safe, validated environment configuration.
 *
 * All secrets/URLs/knobs are read once at process startup and exposed as a
 * typed `ENV` object. Required variables throw at startup when missing in
 * production (no silent failures); development supplies safe defaults.
 *
 * The low-level helpers `getEnvVar` / `getEnvVarAsNumber` / `getEnvVarAsBool`
 * remain exported for cases that need raw access (e.g. server bootstrap).
 */

import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

/** Walk up from CWD to find the monorepo root .env file. */
function findEnvFile(): string | undefined {
  let dir = process.cwd();
  const root = dirname(dir); // filesystem root guard
  while (dir !== root) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

try {
  if (typeof process.loadEnvFile === 'function') {
    const envPath = findEnvFile();
    if (envPath) {
      process.loadEnvFile(envPath);
    }
  }
} catch {
  // .env may not exist in CI or already loaded
}

export function getEnvVar(key: string, fallback?: string): string {
  const value = process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export function getEnvVarAsNumber(key: string, fallback?: number): number {
  const raw = process.env[key];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required environment variable: ${key}`);
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${key} is not a valid number: ${raw}`);
  }
  return parsed;
}

export function getEnvVarAsBool(key: string, fallback?: boolean): boolean {
  const raw = process.env[key];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function getEnvVarOrThrow(key: string): string {
  return getEnvVar(key);
}

function getEnvVarOrDefault(key: string, fallback: string): string {
  const value = process.env[key];
  return value === undefined || value === '' ? fallback : value;
}

/** Parse a comma-separated list of CORS origins into a trimmed array. */
function parseOriginList(raw: string): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

const NODE_ENV = getEnvVarOrDefault('NODE_ENV', 'development');
const isProduction = NODE_ENV === 'production';

/**
 * Environment variables required in every environment.
 * In development these fall back to safe defaults; in production a missing
 * value is a hard startup failure.
 */
function required(key: string, devDefault: string): string {
  return isProduction ? getEnvVarOrThrow(key) : getEnvVarOrDefault(key, devDefault);
}

/**
 * Secrets that must be explicitly provided. In development a placeholder
 * value is accepted so local boot works, but production throws if absent.
 */
function secret(key: string): string {
  return isProduction ? getEnvVarOrThrow(key) : getEnvVarOrDefault(key, '');
}

const intFromEnv = (key: string, fallback: number): number => {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Environment variable ${key} must be a non-negative integer, got: ${raw}`);
  }
  return parsed;
};

/**
 * Validated environment configuration. Constructed once at module load.
 *
 * Throws at startup if any required variable is missing (production) or
 * malformed, preventing silent misconfiguration.
 */
export const ENV = {
  /** Runtime mode: development | test | production */
  NODE_ENV,

  /** True when NODE_ENV === 'production' */
  IS_PRODUCTION: isProduction,

  /** Port the API server listens on */
  PORT: intFromEnv('PORT', 4000),

  /** Public base URL of the API (used for OIDC redirects / absolute links) */
  API_PUBLIC_BASE_URL: required('API_PUBLIC_BASE_URL', 'http://localhost:4000'),

  /** Base URL of the web application */
  WEB_APP_BASE_URL: required('WEB_APP_BASE_URL', 'http://localhost:3000'),

  /** Comma-separated list of allowed CORS origins */
  CORS_ORIGINS: parseOriginList(required('CORS_ORIGINS', 'http://localhost:3000')),

  /** Database connection string (also consumed directly by Prisma) */
  DATABASE_URL: required('DATABASE_URL', 'postgresql://postgres:jmjm@localhost:5432/pstu_hackathon'),

  /** Google OIDC (used from PART 2 onwards) */
  GOOGLE: {
    CLIENT_ID: secret('GOOGLE_CLIENT_ID'),
    CLIENT_SECRET: secret('GOOGLE_CLIENT_SECRET'),
    REDIRECT_URI: required('GOOGLE_REDIRECT_URI', 'http://localhost:4000/api/v1/auth/google/callback'),
  },

  /** Session/token signing secrets (used from PART 2 onwards) */
  AUTH_SECRETS: {
    SESSION_COOKIE_SECRET: secret('SESSION_COOKIE_SECRET'),
    ACCESS_TOKEN_SECRET: secret('ACCESS_TOKEN_SECRET'),
    REFRESH_TOKEN_SECRET: secret('REFRESH_TOKEN_SECRET'),
    /** TTL of short-lived access tokens (seconds) */
    ACCESS_TOKEN_TTL_SECONDS: intFromEnv('ACCESS_TOKEN_TTL_SECONDS', 900),
    /** TTL of refresh tokens (seconds) */
    REFRESH_TOKEN_TTL_SECONDS: intFromEnv('REFRESH_TOKEN_TTL_SECONDS', 2_592_000),
  },

  /** Server-side pepper used when hashing the transaction PIN (PART 2) */
  PIN_PEPPER: secret('PIN_PEPPER'),

  /** Redis connection string (used from PART 4 onwards) */
  REDIS_URL: required('REDIS_URL', 'redis://localhost:6379'),

  /** Rate-limit knobs (PRD §16.6) */
  RATE_LIMIT: {
    /** General per-user requests per minute */
    GENERAL_PER_MINUTE: intFromEnv('RATE_LIMIT_GENERAL_PER_MINUTE', 120),
    /** Transfers per user per minute */
    TRANSFER_PER_MINUTE: intFromEnv('RATE_LIMIT_TRANSFER_PER_MINUTE', 10),
    /** Transfers per user per day */
    TRANSFER_PER_DAY: intFromEnv('RATE_LIMIT_TRANSFER_PER_DAY', 100),
    /** PIN verification failures before lockout */
    PIN_FAILURES_BEFORE_LOCK: intFromEnv('RATE_LIMIT_PIN_FAILURES_BEFORE_LOCK', 5),
    /** PIN lockout window (seconds) */
    PIN_LOCK_SECONDS: intFromEnv('RATE_LIMIT_PIN_LOCK_SECONDS', 900),
  },
} as const;

export type AppEnv = typeof ENV;
