import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { TooManyRequests } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * Rate limit de janela fixa, em memória.
 *
 * Limitação consciente (KISS): a memória é por processo. Com várias instâncias
 * (ex.: ECS na AWS), cada uma conta separado e um restart zera os contadores.
 * Nesse momento troca-se o Store por Redis/ElastiCache sem mudar quem usa.
 */
export interface RateLimitStore {
  hit(key: string, windowMs: number): { count: number; resetAt: number };
  reset(key: string): void;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  hit(key: string, windowMs: number) {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
      if (this.buckets.size > 10_000) this.sweep(now); // evita crescer sem limite
    }
    bucket.count++;
    return bucket;
  }
  reset(key: string) {
    this.buckets.delete(key);
  }
  private sweep(now: number) {
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
}

interface Options {
  name: string;
  windowMs: number;
  max: number;
  key: (c: Context<AppEnv>) => string | Promise<string>;
  store: RateLimitStore;
}

export const rateLimit = ({ name, windowMs, max, key, store }: Options) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const { count, resetAt } = store.hit(`${name}:${await key(c)}`, windowMs);
    if (count > max) throw TooManyRequests(Math.ceil((resetAt - Date.now()) / 1000));
    await next();
  });
