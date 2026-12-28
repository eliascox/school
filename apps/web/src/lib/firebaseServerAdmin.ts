import { createSign } from 'node:crypto';
import {
  commitBatchAdmin,
  deleteDocumentAdmin,
  findOnlineApplicationsByQueryAdmin,
  findStaffAccountForLoginAdmin,
  findStudentForPublicResultAdmin,
  findTeacherForLoginAdmin,
  findVerificationRecordAdmin,
  getDocumentAdmin,
  getPublicStudentCountsAdmin,
  applyBatchedResultViewDeltasAdmin,
  incrementResultViewCountersAdmin,
  invalidateSupabaseReadCache,
  isSupabaseAdminConfigured,
  listCohortStudentsAdmin,
  listCollectionAdmin,
  listExamMarksByGradeAdmin,
  offloadPayloadAssetsToStorageAdmin,
  patchDocumentAdmin,
  setDocumentAdmin,
} from './supabaseServerAdmin';
import {
  mintSupabaseSessionTokenForIdentity,
  updateSupabaseAuthPasswordAdmin,
} from './supabaseAuthBridge';

export {
  findOnlineApplicationsByQueryAdmin,
  findStaffAccountForLoginAdmin,
  findStudentForPublicResultAdmin,
  findTeacherForLoginAdmin,
  findVerificationRecordAdmin,
  getPublicStudentCountsAdmin,
  applyBatchedResultViewDeltasAdmin,
  incrementResultViewCountersAdmin,
  isSupabaseAdminConfigured,
  listCohortStudentsAdmin,
  listExamMarksByGradeAdmin,
  offloadPayloadAssetsToStorageAdmin,
};

export interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedAccessToken: CachedToken | null = null;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function parseServiceAccountFromEnv(
  env: NodeJS.ProcessEnv = process.env
): FirebaseServiceAccount | null {
  const rawJson = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const decoded = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        return {
          projectId:
            parsed.project_id ||
            env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
            'bhsedu-e0906',
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }

  const clientEmail = (env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (env.FIREBASE_PRIVATE_KEY || '').trim();
  if (clientEmail && privateKey) {
    return {
      projectId:
        (env.FIREBASE_PROJECT_ID || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'bhsedu-e0906').trim(),
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    };
  }

  return null;
}

export function isServiceAccountConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSupabaseAdminConfigured(env) || parseServiceAccountFromEnv(env) !== null;
}

export async function getGoogleAccessToken(
  sa?: FirebaseServiceAccount | null,
  fetchFn: typeof fetch = fetch
): Promise<{ accessToken: string; projectId: string } | null> {
  const account = sa ?? parseServiceAccountFromEnv();
  if (!account) return null;

  const cacheKey = `${account.projectId}:${account.clientEmail}`;
  if (
    cachedAccessToken &&
    cachedAccessToken.cacheKey === cacheKey &&
    cachedAccessToken.expiresAtMs > Date.now() + 60_000
  ) {
    return { accessToken: cachedAccessToken.accessToken, projectId: account.projectId };
  }

  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: account.clientEmail,
      scope:
        'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(account.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    return null;
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  cachedAccessToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + (data.expires_in || 3600) * 1000,
    cacheKey,
  };
  return { accessToken: data.access_token, projectId: account.projectId };
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export function jsToFirestoreValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => jsToFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = jsToFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function firestoreValueToJs(value: unknown): unknown {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map((item) => firestoreValueToJs(item));
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    const obj: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      obj[k] = firestoreValueToJs(fv);
    }
    return obj;
  }
  return null;
}

function decodeFirestoreFields(
  fields?: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = firestoreValueToJs(v);
  }
  return out;
}

export interface FirestoreReadOptions {
  cacheTtlMs?: number;
  staleOnError?: boolean;
  throwOnQuota?: boolean;
}

export class FirestoreQuotaError extends Error {
  status = 429;
  code = 'FIRESTORE_QUOTA_EXCEEDED';

  constructor(message = 'Firebase Firestore daily quota exceeded (429 RESOURCE_EXHAUSTED).') {
    super(message);
    this.name = 'FirestoreQuotaError';
  }
}

interface FirestoreReadCacheEntry<T> {
  data: T;
  cachedAtMs: number;
}

const MAX_READ_CACHE_ENTRIES = 128;
const docReadCache = new Map<string, FirestoreReadCacheEntry<Record<string, unknown> | null>>();
const colReadCache = new Map<string, FirestoreReadCacheEntry<Array<Record<string, unknown> & { id: string }>>>();

function setBoundedCacheEntry<T>(
  cache: Map<string, FirestoreReadCacheEntry<T>>,
  key: string,
  data: T
) {
  if (cache.size >= MAX_READ_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { data, cachedAtMs: Date.now() });
}

export function invalidateFirestoreReadCache(collection?: string, docId?: string) {
  invalidateSupabaseReadCache(collection, docId);
  if (!collection) {
    docReadCache.clear();
    colReadCache.clear();
    return;
  }
  colReadCache.delete(collection);
  if (docId) {
    docReadCache.delete(`${collection}/${docId}`);
  } else {
    for (const key of docReadCache.keys()) {
      if (key.startsWith(`${collection}/`)) {
        docReadCache.delete(key);
      }
    }
  }
}

export async function getFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fetchFnOrOptions: typeof fetch | FirestoreReadOptions = fetch,
  maybeOptions?: FirestoreReadOptions
): Promise<Record<string, unknown> | null> {
  const hasCustomFetch = typeof fetchFnOrOptions === 'function' && fetchFnOrOptions !== fetch;
  const options = typeof fetchFnOrOptions === 'function' ? maybeOptions : fetchFnOrOptions;
  if (!hasCustomFetch && isSupabaseAdminConfigured()) {
    return getDocumentAdmin(collection, docId, options);
  }
  const fetchFn = typeof fetchFnOrOptions === 'function' ? fetchFnOrOptions : fetch;
  const cacheKey = `${collection}/${docId}`;
  const cacheTtlMs = options?.cacheTtlMs && options.cacheTtlMs > 0 ? options.cacheTtlMs : 0;
  const staleOnError = options?.staleOnError ?? true;
  const cached = docReadCache.get(cacheKey);

  if (cacheTtlMs > 0 && cached && Date.now() - cached.cachedAtMs < cacheTtlMs) {
    return cached.data;
  }

  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    if (staleOnError && cached) return cached.data;
    return null;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  try {
    const res = await fetchFn(url, {
      headers: { Authorization: `Bearer ${token.accessToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 429) {
      if (staleOnError && cached) return cached.data;
      if (options?.throwOnQuota) {
        throw new FirestoreQuotaError(`Firestore quota exceeded reading ${cacheKey}`);
      }
      return null;
    }
    if (res.status === 404) {
      if (cacheTtlMs > 0) setBoundedCacheEntry(docReadCache, cacheKey, null);
      return null;
    }
    if (!res.ok) {
      if (staleOnError && cached) return cached.data;
      return null;
    }
    const data = (await res.json()) as { fields?: Record<string, unknown> };
    const decoded = decodeFirestoreFields(data.fields);
    if (cacheTtlMs > 0 || cached) {
      setBoundedCacheEntry(docReadCache, cacheKey, decoded);
    }
    return decoded;
  } catch (err) {
    if (err instanceof FirestoreQuotaError) throw err;
    if (staleOnError && cached) return cached.data;
    return null;
  }
}

export async function listFirestoreCollectionAdmin(
  collection: string,
  fetchFnOrOptions: typeof fetch | (FirestoreReadOptions & { maxPages?: number }) = fetch,
  maxPagesOrOptions: number | FirestoreReadOptions = 6
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const hasCustomFetch = typeof fetchFnOrOptions === 'function' && fetchFnOrOptions !== fetch;
  const fetchFn = typeof fetchFnOrOptions === 'function' ? fetchFnOrOptions : fetch;
  const options: (FirestoreReadOptions & { maxPages?: number }) | undefined =
    typeof fetchFnOrOptions === 'function'
      ? typeof maxPagesOrOptions === 'object'
        ? maxPagesOrOptions
        : undefined
      : fetchFnOrOptions;
  const maxPages =
    typeof maxPagesOrOptions === 'number'
      ? maxPagesOrOptions
      : options?.maxPages ?? 6;
  if (!hasCustomFetch && isSupabaseAdminConfigured()) {
    return listCollectionAdmin(collection, { ...options, maxPages });
  }
  const cacheTtlMs = options?.cacheTtlMs && options.cacheTtlMs > 0 ? options.cacheTtlMs : 0;
  const staleOnError = options?.staleOnError ?? true;
  const cached = colReadCache.get(collection);

  if (cacheTtlMs > 0 && cached && Date.now() - cached.cachedAtMs < cacheTtlMs) {
    return cached.data;
  }

  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    if (staleOnError && cached) return cached.data;
    return [];
  }

  const allDocs: Array<Record<string, unknown> & { id: string }> = [];
  let pageToken: string | undefined;
  let fetchComplete = true;

  try {
    for (let page = 0; page < Math.max(1, maxPages); page++) {
      const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?pageSize=500`;
      const url = pageToken ? `${baseUrl}&pageToken=${encodeURIComponent(pageToken)}` : baseUrl;
      const res = await fetchFn(url, {
        headers: { Authorization: `Bearer ${token.accessToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429) {
        if (staleOnError && cached) return cached.data;
        if (options?.throwOnQuota) {
          throw new FirestoreQuotaError(`Firestore quota exceeded listing ${collection}`);
        }
        return allDocs;
      }
      if (!res.ok) {
        if (staleOnError && cached) return cached.data;
        fetchComplete = false;
        break;
      }
      const data = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
        nextPageToken?: string;
      };
      const docs = data.documents || [];
      for (const d of docs) {
        const id = d.name ? d.name.split('/').pop() || '' : '';
        allDocs.push({
          ...decodeFirestoreFields(d.fields),
          id,
        });
      }
      if (!data.nextPageToken || docs.length === 0) break;
      pageToken = data.nextPageToken;
    }

    if (fetchComplete && (cacheTtlMs > 0 || cached)) {
      setBoundedCacheEntry(colReadCache, collection, allDocs);
    }
    return allDocs;
  } catch (err) {
    if (err instanceof FirestoreQuotaError) throw err;
    if (staleOnError && cached) return cached.data;
    return allDocs;
  }
}

export async function setFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fields: Record<string, unknown>,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    return setDocumentAdmin(collection, docId, fields);
  }
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return false;

  const encodedFields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) {
      encodedFields[k] = jsToFirestoreValue(v);
    }
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetchFn(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: encodedFields }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok) invalidateFirestoreReadCache(collection, docId);
  return res.ok;
}

export async function patchFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fields: Record<string, unknown>,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    return patchDocumentAdmin(collection, docId, fields);
  }
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return false;

  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return true;

  const maskParams = entries
    .map(([k]) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const encodedFields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of entries) {
    encodedFields[k] = jsToFirestoreValue(v);
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?${maskParams}`;
  const res = await fetchFn(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: encodedFields }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok) invalidateFirestoreReadCache(collection, docId);
  return res.ok;
}

export async function deleteFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    return deleteDocumentAdmin(collection, docId);
  }
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetchFn(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token.accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok || res.status === 404) {
    invalidateFirestoreReadCache(collection, docId);
    return true;
  }
  return false;
}

export type FirestoreAdminBatchWriteOp =
  | {
      type: 'set' | 'patch';
      collection: string;
      docId: string;
      fields: Record<string, unknown>;
    }
  | {
      type: 'delete';
      collection: string;
      docId: string;
    };

/**
 * Commits up to 450 writes per atomic HTTP call via Firestore REST v1 `documents:commit`.
 * Eliminates 200x parallel HTTP PATCH throttling and purges legacy fields cleanly when `type === 'set'`.
 */
export async function commitFirestoreBatchAdmin(
  ops: FirestoreAdminBatchWriteOp[],
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; committed: number; error?: string }> {
  if (!Array.isArray(ops) || ops.length === 0) {
    return { ok: true, committed: 0 };
  }
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    return commitBatchAdmin(ops);
  }

  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    return { ok: false, committed: 0, error: 'Service account access token unavailable.' };
  }

  const chunkSize = 450;
  let committed = 0;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents:commit`;

  for (let offset = 0; offset < ops.length; offset += chunkSize) {
    const slice = ops.slice(offset, offset + chunkSize);
    const writes: Array<Record<string, unknown>> = [];

    for (const op of slice) {
      const docName = `projects/${token.projectId}/databases/(default)/documents/${op.collection}/${op.docId}`;
      if (op.type === 'delete') {
        writes.push({ delete: docName });
        continue;
      }

      const entries = Object.entries(op.fields).filter(([, v]) => v !== undefined);
      const encodedFields: Record<string, FirestoreRestValue> = {};
      for (const [k, v] of entries) {
        encodedFields[k] = jsToFirestoreValue(v);
      }

      if (op.type === 'patch') {
        writes.push({
          update: {
            name: docName,
            fields: encodedFields,
          },
          updateMask: {
            fieldPaths: entries.map(([k]) => k),
          },
        });
      } else {
        writes.push({
          update: {
            name: docName,
            fields: encodedFields,
          },
        });
      }
    }

    if (writes.length === 0) continue;

    const res = await fetchFn(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        committed,
        error: errBody ? errBody.slice(0, 300) : `Firestore batch commit failed (${res.status})`,
      };
    }

    committed += writes.length;
  }

  return { ok: true, committed };
}

/**
 * Atomically increments integer counter fields on a Firestore document using the
 * REST v1 `documents:commit` fieldTransform API (creates the document if missing).
 */
export async function incrementFirestoreCountersAdmin(
  collection: string,
  docId: string,
  counters: Record<string, number>,
  serverTimestampFields: string[] = ['updatedAt'],
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; error?: string }> {
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    const perExamEntry = Object.entries(counters).find(([k]) => k.startsWith('perExam.'));
    const examKey = perExamEntry ? perExamEntry[0].slice('perExam.'.length) : 'default_exam';
    if (docId === 'result_views') {
      const totalDelta = Math.trunc(Number(counters.totalViews || 0));
      const perExamCount = Object.keys(counters).filter((k) => k.startsWith('perExam.')).length;
      if (totalDelta > 1 || perExamCount > 1) {
        return applyBatchedResultViewDeltasAdmin(counters);
      }
      const rpcRes = await incrementResultViewCountersAdmin({
        examKey,
        isUniqueVisitor: Number(counters.uniqueVisitors || 0) > 0,
        isWithheld: Number(counters.withheldViews || 0) > 0,
      });
      return { ok: rpcRes.ok, error: rpcRes.error };
    }
    const current = (await getDocumentAdmin(collection, docId)) || {};
    const next: Record<string, unknown> = { ...current };
    for (const [k, delta] of Object.entries(counters)) {
      const d = Math.trunc(Number(delta));
      if (!Number.isFinite(d) || d === 0) continue;
      next[k] = Number(next[k] || 0) + d;
    }
    const nowIso = new Date().toISOString();
    for (const ts of serverTimestampFields) {
      if (ts) next[ts] = nowIso;
    }
    const ok = await setDocumentAdmin(collection, docId, next);
    return { ok };
  }
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    return { ok: false, error: 'Service account access token unavailable.' };
  }

  const fieldTransforms: Array<Record<string, unknown>> = [];
  for (const [fieldPath, delta] of Object.entries(counters)) {
    const cleanDelta = Math.trunc(Number(delta));
    if (!fieldPath || !Number.isFinite(cleanDelta) || cleanDelta === 0) continue;
    fieldTransforms.push({
      fieldPath,
      increment: { integerValue: String(cleanDelta) },
    });
  }
  for (const tsField of serverTimestampFields) {
    if (!tsField) continue;
    fieldTransforms.push({
      fieldPath: tsField,
      setToServerValue: 'REQUEST_TIME',
    });
  }

  if (fieldTransforms.length === 0) {
    return { ok: true };
  }

  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents:commit`;
  const docName = `projects/${token.projectId}/databases/(default)/documents/${collection}/${docId}`;

  const res = await fetchFn(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          transform: {
            document: docName,
            fieldTransforms,
          },
        },
      ],
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    return {
      ok: false,
      error: errBody ? errBody.slice(0, 300) : `Firestore counter increment failed (${res.status})`,
    };
  }

  return { ok: true };
}

export async function updateFirebaseAuthPasswordAdmin(
  uid: string,
  newPassword: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; email?: string; error?: string }> {
  if (fetchFn === fetch && isSupabaseAdminConfigured()) {
    return updateSupabaseAuthPasswordAdmin(uid, newPassword);
  }
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    return { ok: false, error: 'Firebase Service Account is not configured on server.' };
  }

  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/accounts:update`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      localId: uid,
      password: newPassword,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: errText || 'Firebase Auth password update failed' };
  }
  const data = (await res.json()) as { email?: string };
  return { ok: true, email: data.email };
}

/**
 * Mints a standard RS256 Firebase Custom Token JWT (1-hour lifetime) using the
 * Firebase Service Account private key. Clients pass this to `signInWithCustomToken`
 * so Super Admin, Admin, Accounts, and Teachers get a verified Cloud Firestore
 * session carrying server-signed custom claims without typing a Firebase Console email.
 */
export async function issueCloudSessionTokenAdmin(
  uid: string,
  claims: Record<string, unknown> = {}
): Promise<string | null> {
  if (isSupabaseAdminConfigured()) {
    return mintSupabaseSessionTokenForIdentity(uid, claims);
  }
  return createFirebaseCustomTokenAdmin(uid, claims);
}

export function createFirebaseCustomTokenAdmin(
  uid: string,
  claims: Record<string, unknown> = {},
  sa?: FirebaseServiceAccount | null,
): string | null {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || cleanUid.length > 128) return null;

  const account = sa ?? parseServiceAccountFromEnv();
  if (!account) return null;

  try {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payloadObj: Record<string, unknown> = {
      iss: account.clientEmail,
      sub: account.clientEmail,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat,
      exp,
      uid: cleanUid,
    };
    const filteredClaims: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(claims)) {
      if (v !== undefined) filteredClaims[k] = v;
    }
    if (Object.keys(filteredClaims).length > 0) {
      payloadObj.claims = filteredClaims;
    }

    const payload = base64UrlEncode(JSON.stringify(payloadObj));
    const signingInput = `${header}.${payload}`;
    const signer = createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(account.privateKey));
    return `${signingInput}.${signature}`;
  } catch {
    return null;
  }
}

const FIRESTORE_MIGRATION_COLLECTIONS = [
  'settings',
  'landing_page',
  'classes',
  'notices',
  'academic_data',
  'workspace_config',
  'staff_accounts',
  'teachers',
  'students',
  'exam_marks',
  'attendance_records',
  'certificates',
  'ssc_testimonials',
  'online_applications',
  'fee_invoices',
  'fee_ledgers',
  'payroll_records',
  'expense_records',
  'ledger_records',
  'stipend_students',
  'fee_payment_transactions',
  'teacher_leaves',
  'class_routines',
  'routine_substitutions',
  'exam_seat_plans',
  'homework_assignments',
  'library_books',
  'library_loans',
  'transport_routes',
  'hostel_allocations',
  'alumni_archive',
  'sms_gateway',
  'sms_logs',
  'result_views',
] as const;

export async function exportFirestoreCollectionsFromFirebaseRestAdmin(
  fetchFn: typeof fetch = fetch
): Promise<{
  ok: boolean;
  quotaExceeded?: boolean;
  missingServiceAccount?: boolean;
  collections: Record<string, Array<Record<string, unknown> & { id: string }>>;
  error?: string;
}> {
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) {
    return {
      ok: false,
      missingServiceAccount: true,
      collections: {},
      error: 'সার্ভারে FIREBASE_SERVICE_ACCOUNT_JSON পাওয়া যায়নি।',
    };
  }

  const collections: Record<string, Array<Record<string, unknown> & { id: string }>> = {};

  for (const col of FIRESTORE_MIGRATION_COLLECTIONS) {
    const docs: Array<Record<string, unknown> & { id: string }> = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 20; page++) {
      const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(col)}?pageSize=300`;
      const url = pageToken ? `${baseUrl}&pageToken=${encodeURIComponent(pageToken)}` : baseUrl;

      const res = await fetchFn(url, {
        headers: { Authorization: `Bearer ${token.accessToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });

      if (res.status === 429) {
        return {
          ok: false,
          quotaExceeded: true,
          collections,
          error:
            'Firebase Firestore-এর আজকের ফ্রি রিড কোটা (50,000/day) এখনো শেষ হয়ে আছে। বাংলাদেশ সময় দুপুর ২টার দিকে কোটা রিসেট হওয়া মাত্রই আবার এই বাটনে ক্লিক করলে সব ডেটা চলে আসবে।',
        };
      }

      if (!res.ok) break;

      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
        nextPageToken?: string;
      };
      const items = body.documents || [];
      for (const d of items) {
        const id = d.name ? d.name.split('/').pop() || '' : '';
        if (!id) continue;
        docs.push({
          ...decodeFirestoreFields(d.fields),
          id,
        });
      }
      if (!body.nextPageToken || items.length === 0) break;
      pageToken = body.nextPageToken;
    }

    if (docs.length > 0) {
      collections[col] = docs;
    }
  }

  return { ok: true, collections };
}
