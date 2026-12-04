import { createHash, randomBytes } from 'node:crypto';

const DISALLOWED_JWT_SECRET_HASHES = new Set([
  'aec8084845b41a6952d46cbaa1c9b798659487ffd133796d95d05ba45d9096c2',
  '2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b',
  'dd8d38af8ca3b7e5cc8990aecfd9bf8ee8d30491fbcdcc53aafd53453ce03e7c',
  '057ba03d6c44104863dc7361fe4578965d1887360f90a0895882e58a6248fc86',
  '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
  '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92',
]);

let cachedEphemeralTestSecret: string | null = null;

/**
 * Resolves the JWT signing secret strictly from environment variables.
 * Rejects missing, short (<16 chars), or known weak default secrets at startup,
 * while generating a process-ephemeral CSPRNG key exclusively inside Jest tests.
 */
export function resolveJwtSecret(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = env.JWT_SECRET?.trim();
  const isTestEnv = env.NODE_ENV === 'test' || Boolean(env.JEST_WORKER_ID);

  if (raw) {
    const hash = createHash('sha256').update(raw, 'utf8').digest('hex');
    if (raw.length < 16 || DISALLOWED_JWT_SECRET_HASHES.has(hash)) {
      throw new Error(
        'FATAL SECURITY ERROR: JWT_SECRET must be at least 16 non-trivial characters and must not use weak default values.',
      );
    }
    return raw;
  }

  if (isTestEnv) {
    if (!cachedEphemeralTestSecret) {
      cachedEphemeralTestSecret = randomBytes(48).toString('hex');
    }
    return cachedEphemeralTestSecret;
  }

  throw new Error(
    'FATAL SECURITY ERROR: JWT_SECRET environment variable must be configured (minimum 16 characters).',
  );
}
