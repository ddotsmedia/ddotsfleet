import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { Redis } from "ioredis";

export const MAX_LOGIN_FAILURES = 10;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

interface Store {
  isLocked(key: string): Promise<boolean>;
  recordFailure(key: string): Promise<void>;
  clear(key: string): Promise<void>;
}

/** Single-process fallback for local development and tests (no REDIS_URL). */
class MemoryStore implements Store {
  private readonly failures = new Map<string, { count: number; windowStart: number }>();

  async isLocked(key: string): Promise<boolean> {
    const record = this.failures.get(key);
    if (!record) return false;
    if (Date.now() - record.windowStart > LOGIN_WINDOW_MS) {
      this.failures.delete(key);
      return false;
    }
    return record.count >= MAX_LOGIN_FAILURES;
  }

  async recordFailure(key: string): Promise<void> {
    const now = Date.now();
    const record = this.failures.get(key);
    if (!record || now - record.windowStart > LOGIN_WINDOW_MS) {
      this.failures.set(key, { count: 1, windowStart: now });
    } else {
      record.count += 1;
    }
  }

  async clear(key: string): Promise<void> {
    this.failures.delete(key);
  }
}

/** Shared across API replicas. A fixed window starts at the first failure and expires with it. */
class RedisStore implements Store {
  constructor(private readonly redis: Redis) {}

  private k(key: string): string {
    return `fleetos:login-fail:${key}`;
  }

  async isLocked(key: string): Promise<boolean> {
    const count = Number((await this.redis.get(this.k(key))) ?? 0);
    return count >= MAX_LOGIN_FAILURES;
  }

  async recordFailure(key: string): Promise<void> {
    await this.redis.multi().incr(this.k(key)).pexpire(this.k(key), LOGIN_WINDOW_MS, "NX").exec();
  }

  async clear(key: string): Promise<void> {
    await this.redis.del(this.k(key));
  }

  close(): void {
    this.redis.disconnect();
  }
}

/**
 * Login lockout counter. Uses Redis when REDIS_URL is set. If Redis is unreachable, it logs a
 * warning and fails open, so a Redis outage does not lock every user out of the platform.
 */
@Injectable()
export class LoginLimiter implements OnModuleDestroy {
  private readonly logger = new Logger(LoginLimiter.name);
  private readonly store: Store;
  private readonly redis?: RedisStore;

  constructor() {
    const url = process.env.REDIS_URL;
    if (url) {
      const client = new Redis(url, { maxRetriesPerRequest: 1 });
      client.on("error", (e) => this.logger.warn(`redis: ${e.message}`));
      this.redis = new RedisStore(client);
      this.store = this.redis;
    } else {
      this.store = new MemoryStore();
    }
  }

  async isLocked(key: string): Promise<boolean> {
    return this.guard(() => this.store.isLocked(key), false);
  }

  async recordFailure(key: string): Promise<void> {
    await this.guard(() => this.store.recordFailure(key), undefined);
  }

  async clear(key: string): Promise<void> {
    await this.guard(() => this.store.clear(key), undefined);
  }

  onModuleDestroy(): void {
    this.redis?.close();
  }

  private async guard<T>(op: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await op();
    } catch (e) {
      this.logger.warn(`login limiter unavailable: ${e instanceof Error ? e.message : String(e)}`);
      return fallback;
    }
  }
}
