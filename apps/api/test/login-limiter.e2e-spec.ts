import { describe, it, expect, afterEach } from "vitest";
import { Redis } from "ioredis";
import { LoginLimiter, MAX_LOGIN_FAILURES, LOGIN_WINDOW_MS } from "../src/auth/login-limiter.js";

const REDIS_URL = process.env.REDIS_URL;
const tag = () => `lim-${Math.random().toString(36).slice(2, 10)}@test.local`;
const created: LoginLimiter[] = [];

function limiterFor(url: string | undefined): LoginLimiter {
  const previous = process.env.REDIS_URL;
  if (url) process.env.REDIS_URL = url;
  else delete process.env.REDIS_URL;
  const limiter = new LoginLimiter();
  process.env.REDIS_URL = previous;
  if (previous === undefined) delete process.env.REDIS_URL;
  created.push(limiter);
  return limiter;
}

afterEach(() => {
  for (const l of created.splice(0)) l.onModuleDestroy();
});

describe("login limiter", () => {
  const redisOnly = REDIS_URL ? it : it.skip;
  redisOnly("locks after the threshold and unlocks on clear (Redis)", async () => {
    const limiter = limiterFor(REDIS_URL);
    const key = tag();
    for (let i = 0; i < MAX_LOGIN_FAILURES - 1; i++) await limiter.recordFailure(key);
    expect(await limiter.isLocked(key)).toBe(false);
    await limiter.recordFailure(key);
    expect(await limiter.isLocked(key)).toBe(true);
    await limiter.clear(key);
    expect(await limiter.isLocked(key)).toBe(false);
  });

  redisOnly("sets a window TTL on the first failure only (Redis)", async () => {
    const limiter = limiterFor(REDIS_URL);
    const key = tag();
    await limiter.recordFailure(key);
    await limiter.recordFailure(key);
    const inspector = new Redis(REDIS_URL!);
    try {
      const ttl = await inspector.pttl(`fleetos:login-fail:${key}`);
      expect(ttl).toBeGreaterThan(LOGIN_WINDOW_MS - 60_000);
      expect(ttl).toBeLessThanOrEqual(LOGIN_WINDOW_MS);
    } finally {
      await inspector.del(`fleetos:login-fail:${key}`);
      inspector.disconnect();
    }
  });

  it("fails open when Redis is unreachable", async () => {
    const limiter = limiterFor("redis://127.0.0.1:1");
    const key = tag();
    await expect(limiter.recordFailure(key)).resolves.toBeUndefined();
    await expect(limiter.isLocked(key)).resolves.toBe(false);
  });

  it("uses the in-process store without REDIS_URL", async () => {
    const limiter = limiterFor(undefined);
    const key = tag();
    for (let i = 0; i < MAX_LOGIN_FAILURES; i++) await limiter.recordFailure(key);
    expect(await limiter.isLocked(key)).toBe(true);
  });
});
