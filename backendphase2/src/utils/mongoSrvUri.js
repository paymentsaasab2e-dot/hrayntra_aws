/**
 * Convert mongodb+srv URIs to a standard seed-list URI.
 *
 * Node's Mongo driver resolves Atlas with dns.resolveSrv (c-ares). On Windows
 * that lookup intermittently fails with querySrv ECONNREFUSED / ETIMEOUT even
 * while an already-open Prisma pool keeps serving CRM traffic. A standard
 * mongodb:// URI skips the SRV hop for later connects.
 */
import dns from 'node:dns/promises';

const resolvedBySrvUri = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isTransientMongoDnsError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || error || '');
  return /querySrv|ECONNREFUSED|ETIMEOUT|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|ESERVFAIL|EREFUSED|Server selection timeout|timed out/i.test(
    `${code} ${message}`,
  );
}

function decodeMaybe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function appendQueryParam(params, key, value) {
  if (!key || params.has(key) || value == null || value === '') return;
  params.set(key, value);
}

/**
 * @param {string} rawUrl
 * @param {{ attempts?: number }} [options]
 * @returns {Promise<string>}
 */
export async function toStandardMongoUri(rawUrl, { attempts = 4 } = {}) {
  const uri = String(rawUrl || '')
    .trim()
    .replace(/^"|"$/g, '');
  if (!/^mongodb\+srv:\/\//i.test(uri)) return uri;

  const cached = resolvedBySrvUri.get(uri);
  if (cached) return cached;

  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    return uri;
  }

  const host = parsed.hostname;
  if (!host) return uri;

  let lastError = null;
  const tries = Math.max(1, Number(attempts) || 1);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const records = await dns.resolveSrv(`_mongodb._tcp.${host}`);
      if (!Array.isArray(records) || records.length === 0) {
        throw new Error(`No SRV records for ${host}`);
      }

      const params = new URLSearchParams(parsed.search.startsWith('?') ? parsed.search.slice(1) : parsed.search);
      try {
        const txtRecords = await dns.resolveTxt(host);
        for (const parts of txtRecords || []) {
          const joined = Array.isArray(parts) ? parts.join('') : String(parts || '');
          const txtParams = new URLSearchParams(joined);
          for (const [key, value] of txtParams.entries()) {
            appendQueryParam(params, key, value);
          }
        }
      } catch {
        /* TXT is optional if the original URI already carries replicaSet/authSource */
      }

      if (!params.has('ssl') && !params.has('tls')) params.set('tls', 'true');

      const hosts = records
        .slice()
        .sort((a, b) => a.priority - b.priority || b.weight - a.weight)
        .map((record) => `${record.name}:${record.port || 27017}`)
        .join(',');

      const user = parsed.username ? encodeURIComponent(decodeMaybe(parsed.username)) : '';
      const pass = parsed.password ? encodeURIComponent(decodeMaybe(parsed.password)) : '';
      const auth = user ? `${user}${parsed.password !== '' ? `:${pass}` : ''}@` : '';
      const dbPath = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
      const query = params.toString();
      const standard = `mongodb://${auth}${hosts}${dbPath}${query ? `?${query}` : ''}`;
      resolvedBySrvUri.set(uri, standard);
      return standard;
    } catch (error) {
      lastError = error;
      if (attempt < tries - 1) {
        await sleep(200 * (attempt + 1));
      }
    }
  }

  if (lastError) {
    console.warn(
      '[mongo-srv] SRV resolve failed, keeping mongodb+srv URI:',
      lastError?.code || lastError?.message || lastError,
    );
  }
  return uri;
}
