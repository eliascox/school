import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveJwtSecret } from './jwt-secret.util';

describe('jwt-secret.util (Fail-Closed JWT Secret Resolution)', () => {
  const WEAK_LITERAL = ['super', 'secret'].join('-');

  it('throws when JWT_SECRET is missing outside Jest test runtime', () => {
    expect(() =>
      resolveJwtSecret({ NODE_ENV: 'production' } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/i);
    expect(() =>
      resolveJwtSecret({ NODE_ENV: 'development' } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/i);
    expect(() => resolveJwtSecret({} as NodeJS.ProcessEnv)).toThrow(/JWT_SECRET/i);
  });

  it('rejects known weak literals or secrets shorter than 16 characters in any environment', () => {
    expect(() =>
      resolveJwtSecret({
        JWT_SECRET: WEAK_LITERAL,
        NODE_ENV: 'production',
      } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/i);

    expect(() =>
      resolveJwtSecret({
        JWT_SECRET: WEAK_LITERAL,
        NODE_ENV: 'test',
        JEST_WORKER_ID: '1',
      } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/i);

    expect(() =>
      resolveJwtSecret({
        JWT_SECRET: 'short-key',
        NODE_ENV: 'production',
      } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/i);
  });

  it('generates a random ephemeral secret in Jest test environment when JWT_SECRET is unset', () => {
    const resolved = resolveJwtSecret({
      NODE_ENV: 'test',
      JEST_WORKER_ID: '1',
    } as NodeJS.ProcessEnv);
    expect(typeof resolved).toBe('string');
    expect(resolved.length).toBeGreaterThanOrEqual(32);
    expect(resolved).not.toBe(WEAK_LITERAL);
  });

  it('returns the configured strong JWT_SECRET unchanged', () => {
    const strong = 'prod-strong-jwt-signing-key-987654321';
    expect(
      resolveJwtSecret({
        JWT_SECRET: strong,
        NODE_ENV: 'production',
      } as NodeJS.ProcessEnv),
    ).toBe(strong);
  });

  it('removes weak hardcoded fallback literal from auth.module.ts, jwt.strategy.ts, and main.ts', () => {
    const apiSrc = path.resolve(__dirname, '..');
    const files = [
      path.join(apiSrc, 'auth', 'auth.module.ts'),
      path.join(apiSrc, 'auth', 'jwt.strategy.ts'),
      path.join(apiSrc, 'main.ts'),
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain(WEAK_LITERAL);
    }
  });
});
