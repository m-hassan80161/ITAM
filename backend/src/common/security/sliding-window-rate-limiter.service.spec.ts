import {
  CONFIG_PASSWORD_FAILURE_LIMIT,
  CONFIG_PASSWORD_FAILURE_WINDOW_MS,
  LOGIN_FAILURE_LIMIT,
  LOGIN_FAILURE_WINDOW_MS,
  SlidingWindowRateLimiterService,
} from "./sliding-window-rate-limiter.service";

describe("SlidingWindowRateLimiterService", () => {
  it("blocks after the configured number of failures within the window", () => {
    const limiter = new SlidingWindowRateLimiterService();
    limiter.onModuleInit();
    try {
      const now = 1_000_000;
      for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT; attempt += 1) {
        limiter.recordFailure("login:user", LOGIN_FAILURE_WINDOW_MS, now);
      }
      expect(limiter.isBlocked("login:user", LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, now)).toBe(true);
      expect(limiter.isBlocked("login:user", LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, now + LOGIN_FAILURE_WINDOW_MS + 1)).toBe(false);
    } finally {
      limiter.onModuleDestroy();
    }
  });

  it("resets a key after a successful authentication", () => {
    const limiter = new SlidingWindowRateLimiterService();
    limiter.onModuleInit();
    try {
      const now = 2_000_000;
      for (let attempt = 0; attempt < CONFIG_PASSWORD_FAILURE_LIMIT; attempt += 1) {
        limiter.recordFailure("agent-config", CONFIG_PASSWORD_FAILURE_WINDOW_MS, now);
      }
      expect(limiter.isBlocked("agent-config", CONFIG_PASSWORD_FAILURE_LIMIT, CONFIG_PASSWORD_FAILURE_WINDOW_MS, now)).toBe(true);
      limiter.reset("agent-config");
      expect(limiter.isBlocked("agent-config", CONFIG_PASSWORD_FAILURE_LIMIT, CONFIG_PASSWORD_FAILURE_WINDOW_MS, now)).toBe(false);
    } finally {
      limiter.onModuleDestroy();
    }
  });

  it("keeps counters isolated by key", () => {
    const limiter = new SlidingWindowRateLimiterService();
    limiter.onModuleInit();
    try {
      const now = 3_000_000;
      for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT; attempt += 1) {
        limiter.recordFailure("login:a", LOGIN_FAILURE_WINDOW_MS, now);
      }
      expect(limiter.isBlocked("login:a", LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, now)).toBe(true);
      expect(limiter.isBlocked("login:b", LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, now)).toBe(false);
    } finally {
      limiter.onModuleDestroy();
    }
  });
});
