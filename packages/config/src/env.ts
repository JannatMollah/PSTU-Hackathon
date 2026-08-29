/**
 * Type-safe environment variable access.
 * Throws at startup if a required variable is missing, preventing silent failures.
 */
export function getEnvVar(key: string, fallback?: string): string {
  const value = process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

/**
 * Get an environment variable as a number.
 */
export function getEnvVarAsNumber(key: string, fallback?: number): number {
  const raw = process.env[key];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required environment variable: ${key}`);
  }
  const parsed = Number(raw);
  if (isNaN(parsed)) {
    throw new Error(`Environment variable ${key} is not a valid number: ${raw}`);
  }
  return parsed;
}

/**
 * Get an environment variable as a boolean.
 */
export function getEnvVarAsBool(key: string, fallback?: boolean): boolean {
  const raw = process.env[key];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return raw === 'true' || raw === '1' || raw === 'yes';
}
