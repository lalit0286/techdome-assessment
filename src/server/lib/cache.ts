/**
 * Master-data cache with versioned keys.
 *
 * Key = `<ns>:v<version>:<key>`. A master write bumps the namespace version, so every
 * existing key for that namespace becomes unreachable at once — on every instance — without
 * having to enumerate and delete keys. Old entries simply expire by TTL.
 *
 * Backend: Redis when REDIS_URL is set (needed with >1 instance, e.g. Vercel), otherwise
 * an in-process Map (correct for a single long-running instance only).
 * Only master data goes through here. Patient / visit / bill data is never cached.
 */
import Redis from "ioredis";
import { CACHE_TTL_SECONDS } from "@/lib/config";

export type Namespace =
  | "complaints"
  | "medicines"
  | "diagnoses"
  | "history"
  | "services"
  | "rates"
  | "packages"
  | "holidays"
  | "doctors";

interface Backend {
  getVersion(ns: string): Promise<number>;
  bump(ns: string): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttl: number): Promise<void>;
}

class MemoryBackend implements Backend {
  private versions = new Map<string, number>();
  private store = new Map<string, { exp: number; v: string }>();
  async getVersion(ns: string) {
    return this.versions.get(ns) ?? 1;
  }
  async bump(ns: string) {
    this.versions.set(ns, (this.versions.get(ns) ?? 1) + 1);
    // drop stale entries eagerly to keep memory bounded
    for (const k of this.store.keys()) if (k.startsWith(ns + ":")) this.store.delete(k);
  }
  async get(key: string) {
    const e = this.store.get(key);
    if (!e) return null;
    if (e.exp < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return e.v;
  }
  async set(key: string, v: string, ttl: number) {
    if (this.store.size > 5000) this.store.clear();
    this.store.set(key, { exp: Date.now() + ttl * 1000, v });
  }
}

class RedisBackend implements Backend {
  constructor(private r: Redis) {}
  async getVersion(ns: string) {
    const v = await this.r.get(`ver:${ns}`);
    return v ? Number(v) : 1;
  }
  async bump(ns: string) {
    // first bump on a fresh Redis must land above the implicit version 1
    const v = await this.r.incr(`ver:${ns}`);
    if (v === 1) await this.r.incr(`ver:${ns}`);
  }
  async get(key: string) {
    return this.r.get(key);
  }
  async set(key: string, v: string, ttl: number) {
    await this.r.set(key, v, "EX", ttl);
  }
}

const g = globalThis as unknown as { __eyeCache?: Backend };
function backend(): Backend {
  if (!g.__eyeCache) {
    const url = process.env.REDIS_URL;
    g.__eyeCache = url
      ? new RedisBackend(new Redis(url, { maxRetriesPerRequest: 2, lazyConnect: false }))
      : new MemoryBackend();
  }
  return g.__eyeCache;
}

export const cacheMode = () => (process.env.REDIS_URL ? "redis" : "memory");

export async function cached<T>(ns: Namespace, key: string, load: () => Promise<T>): Promise<{ value: T; hit: boolean }> {
  const b = backend();
  let fullKey: string | null = null;
  try {
    fullKey = `${ns}:v${await b.getVersion(ns)}:${key}`;
    const raw = await b.get(fullKey);
    if (raw != null) return { value: JSON.parse(raw) as T, hit: true };
  } catch (e) {
    console.warn("[cache] read failed, falling back to DB", (e as Error).message);
  }
  const value = await load();
  if (fullKey) {
    try {
      await b.set(fullKey, JSON.stringify(value), CACHE_TTL_SECONDS);
    } catch (e) {
      console.warn("[cache] write failed", (e as Error).message);
    }
  }
  return { value, hit: false };
}

/** Call after the DB write commits. */
export async function invalidate(...namespaces: Namespace[]) {
  const b = backend();
  for (const ns of namespaces) await b.bump(ns);
}

/** Helper for routes: set X-Cache to HIT only if every lookup in the request hit. */
export function markCache(headers: Record<string, string>, hit: boolean) {
  const prev = headers["X-Cache"];
  headers["X-Cache"] = prev === "MISS" || !hit ? "MISS" : "HIT";
}
