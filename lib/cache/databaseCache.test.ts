import { describe, it, expect, vi, beforeEach } from "vitest";
import { getRedis, isRedisConfigured } from "@/lib/redis";
import { logError } from "@/lib/logger-utils";
import { withCache, invalidateCachePattern } from "./databaseCache";

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(),
  isRedisConfigured: vi.fn(),
}));

vi.mock("@/lib/logger-utils", () => ({
  logError: vi.fn(),
}));

// Minimal in-memory stand-in that serializes like @upstash/redis does
function createFakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) =>
      store.has(key) ? JSON.parse(store.get(key)!) : null
    ),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, JSON.stringify(value));
      return "OK";
    }),
    scan: vi.fn(async (_cursor: number, { match }: { match: string }) => {
      const prefix = match.replace(/\*$/, "");
      return [
        "0",
        [...store.keys()].filter((key) => key.startsWith(prefix)),
      ] as const;
    }),
    del: vi.fn(async (...keys: string[]) => {
      keys.forEach((key) => store.delete(key));
      return keys.length;
    }),
  };
}

describe("databaseCache", () => {
  let redis: ReturnType<typeof createFakeRedis>;

  beforeEach(() => {
    vi.clearAllMocks();
    redis = createFakeRedis();
    vi.mocked(getRedis).mockReturnValue(
      redis as unknown as ReturnType<typeof getRedis>
    );
    vi.mocked(isRedisConfigured).mockReturnValue(true);
  });

  describe("withCache", () => {
    it("queries on a miss and serves the next call from cache", async () => {
      const queryFn = vi.fn().mockResolvedValue([{ id: "1" }]);

      const first = await withCache("flights:all", queryFn, { ttl: 60 });
      const second = await withCache("flights:all", queryFn, { ttl: 60 });

      expect(first).toEqual({ success: true, data: [{ id: "1" }], fromCache: false });
      expect(second).toEqual({ success: true, data: [{ id: "1" }], fromCache: true });
      expect(queryFn).toHaveBeenCalledTimes(1);
      expect(redis.set).toHaveBeenCalledWith("db:flights:all", [{ id: "1" }], {
        ex: 60,
      });
      expect(logError).not.toHaveBeenCalled();
    });

    it("uses user-scoped keys", async () => {
      await withCache("user:profile", async () => ({ name: "Leia" }), {
        userSpecific: true,
        userId: "u1",
      });

      expect(redis.store.has("db:user:u1:user:profile")).toBe(true);
    });

    it("falls back to the query when Redis is not configured", async () => {
      vi.mocked(isRedisConfigured).mockReturnValue(false);
      const queryFn = vi.fn().mockResolvedValue("fresh");

      const result = await withCache("key", queryFn);

      expect(result).toEqual({ success: true, data: "fresh", fromCache: false });
      expect(getRedis).not.toHaveBeenCalled();
      expect(logError).not.toHaveBeenCalled();
    });

    it("still answers from the query when the cache read fails", async () => {
      redis.get.mockRejectedValueOnce(new Error("redis down"));

      const result = await withCache("key", async () => "fresh");

      expect(result).toEqual({ success: true, data: "fresh", fromCache: false });
    });

    it("reports a failed query", async () => {
      const result = await withCache("key", async () => {
        throw new Error("db down");
      });

      expect(result.success).toBe(false);
      expect(logError).toHaveBeenCalled();
    });
  });

  describe("invalidateCachePattern", () => {
    it("deletes only the keys matching the pattern", async () => {
      redis.store.set("db:flights:all:{}", "[]");
      redis.store.set("db:flights:current:{}", "[]");
      redis.store.set("db:user:u1:user:profile", "{}");

      const deleted = await invalidateCachePattern("flights");

      expect(deleted).toBe(2);
      expect([...redis.store.keys()]).toEqual(["db:user:u1:user:profile"]);
    });

    it("scopes user invalidation to that user", async () => {
      redis.store.set("db:user:u1:chat:conversation", "{}");
      redis.store.set("db:user:u2:chat:conversation", "{}");

      await invalidateCachePattern("chat", { userSpecific: true, userId: "u1" });

      expect([...redis.store.keys()]).toEqual(["db:user:u2:chat:conversation"]);
    });

    it("is a no-op without Redis", async () => {
      vi.mocked(isRedisConfigured).mockReturnValue(false);

      await expect(invalidateCachePattern("flights")).resolves.toBe(0);
      expect(getRedis).not.toHaveBeenCalled();
    });
  });
});
