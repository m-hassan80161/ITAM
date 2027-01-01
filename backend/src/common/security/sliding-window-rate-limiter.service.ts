import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const CONFIG_PASSWORD_FAILURE_LIMIT = 5;
export const CONFIG_PASSWORD_FAILURE_WINDOW_MS = 15 * 60 * 1000;

@Injectable()
export class SlidingWindowRateLimiterService implements OnModuleInit, OnModuleDestroy {
  private readonly attempts = new Map<string, number[]>();
  private cleanupInterval?: ReturnType<typeof setInterval>;

  onModuleInit() {
    this.cleanupInterval = setInterval(() => this.prune(), 60 * 1000);
    this.cleanupInterval.unref?.();
  }

  onModuleDestroy() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
  }

  isBlocked(key: string, maxAttempts: number, windowMs: number, now = Date.now()) {
    const timestamps = this.freshAttempts(key, windowMs, now);
    return timestamps.length >= maxAttempts;
  }

  recordFailure(key: string, windowMs: number, now = Date.now()) {
    const timestamps = this.freshAttempts(key, windowMs, now);
    timestamps.push(now);
    this.attempts.set(key, timestamps);
  }

  reset(key: string) {
    this.attempts.delete(key);
  }

  clear() {
    this.attempts.clear();
  }

  private freshAttempts(key: string, windowMs: number, now: number) {
    const cutoff = now - windowMs;
    const timestamps = (this.attempts.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (timestamps.length === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, timestamps);
    }
    return timestamps;
  }

  private prune() {
    const now = Date.now();
    for (const [key, timestamps] of this.attempts) {
      const fresh = timestamps.filter((timestamp) => timestamp > now - LOGIN_FAILURE_WINDOW_MS);
      if (fresh.length === 0) {
        this.attempts.delete(key);
      } else if (fresh.length !== timestamps.length) {
        this.attempts.set(key, fresh);
      }
    }
  }
}
