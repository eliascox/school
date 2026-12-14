import { createSign } from 'node:crypto';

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
  return parseServiceAccountFromEnv(env) !== null;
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

export async function getFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fetchFn: typeof fetch = fetch
): Promise<Record<string, unknown> | null> {
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token.accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404 || !res.ok) return null;
  const data = (await res.json()) as { fields?: Record<string, unknown> };
  return decodeFirestoreFields(data.fields);
}

export async function listFirestoreCollectionAdmin(
  collection: string,
  fetchFn: typeof fetch = fetch,
  maxPages: number = 6
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return [];

  const allDocs: Array<Record<string, unknown> & { id: string }> = [];
  let pageToken: string | undefined;

  for (let page = 0; page < Math.max(1, maxPages); page++) {
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?pageSize=500`;
    const url = pageToken ? `${baseUrl}&pageToken=${encodeURIComponent(pageToken)}` : baseUrl;
    const res = await fetchFn(url, {
      headers: { Authorization: `Bearer ${token.accessToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) break;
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

  return allDocs;
}

export async function setFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fields: Record<string, unknown>,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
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
  return res.ok;
}

export async function patchFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fields: Record<string, unknown>,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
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
  return res.ok;
}

export async function deleteFirestoreDocumentAdmin(
  collection: string,
  docId: string,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  const token = await getGoogleAccessToken(undefined, fetchFn);
  if (!token) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(token.projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetchFn(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token.accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  return res.ok || res.status === 404;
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

export async function updateFirebaseAuthPasswordAdmin(
  uid: string,
  newPassword: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; email?: string; error?: string }> {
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
