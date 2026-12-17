import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  FirestoreQuotaError,
  getFirestoreDocumentAdmin,
  invalidateFirestoreReadCache,
  listFirestoreCollectionAdmin,
} from '../src/lib/firebaseServerAdmin';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

describe('firebaseServerAdmin TTL Cache & Quota Resilience', () => {
  beforeEach(() => {
    invalidateFirestoreReadCache();
    process.env.FIREBASE_CLIENT_EMAIL = 'test-sa@bhsedu-e0906.iam.gserviceaccount.com';
    process.env.FIREBASE_PRIVATE_KEY = privateKey;
    process.env.FIREBASE_PROJECT_ID = 'bhsedu-e0906';
  });

  it('caches document reads within TTL and serves stale cached data when Firestore returns 429 Quota Exceeded', async () => {
    let firestoreCalls = 0;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-123', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      firestoreCalls++;
      if (firestoreCalls === 1) {
        return new Response(
          JSON.stringify({
            fields: {
              exams: {
                arrayValue: {
                  values: [
                    {
                      mapValue: {
                        fields: {
                          id: { stringValue: 'ex-1' },
                          title: { stringValue: 'Annual Examination 2026' },
                          isPublished: { booleanValue: true },
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const first = await getFirestoreDocumentAdmin('academic_data', 'exam_setup', mockFetch, {
      cacheTtlMs: 60_000,
      staleOnError: true,
      throwOnQuota: true,
    });
    expect(first?.exams).toHaveLength(1);
    expect(firestoreCalls).toBe(1);

    // Within TTL -> zero Firestore network reads
    const second = await getFirestoreDocumentAdmin('academic_data', 'exam_setup', mockFetch, {
      cacheTtlMs: 60_000,
      staleOnError: true,
      throwOnQuota: true,
    });
    expect(second?.exams).toHaveLength(1);
    expect(firestoreCalls).toBe(1);

    // Force bypass TTL check (`cacheTtlMs: 0`) on existing cache -> hits 429 -> serves stale cached entry
    const stale = await getFirestoreDocumentAdmin('academic_data', 'exam_setup', mockFetch, {
      cacheTtlMs: 0,
      staleOnError: true,
      throwOnQuota: true,
    });
    expect(stale?.exams).toHaveLength(1);
    expect(firestoreCalls).toBe(2);
  });

  it('throws FirestoreQuotaError when collection read hits 429 with no stale cache and throwOnQuota is true', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-123', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await expect(
      listFirestoreCollectionAdmin('students', mockFetch, {
        cacheTtlMs: 60_000,
        staleOnError: true,
        throwOnQuota: true,
      })
    ).rejects.toBeInstanceOf(FirestoreQuotaError);
  });
});
