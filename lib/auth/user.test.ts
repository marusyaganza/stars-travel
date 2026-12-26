import { describe, it, expect, vi } from "vitest";
import { db } from "@/lib/db";
import { createUser, getCurrentUser } from "./user";
import { getSession } from "./session";

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      create: vi.fn().mockResolvedValue({ id: "user-1" }),
      findUnique: vi.fn(),
    },
  },
}));
vi.mock("./password", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed"),
}));
vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/logger-utils", () => ({ logError: vi.fn() }));
// A pass-through cache, as without Redis
vi.mock("@/lib/cache/secureCache", () => ({
  SecureCache: {
    cacheForUser: async (_id: string, _key: string, fn: () => unknown) => ({
      success: true,
      data: await fn(),
    }),
  },
  CACHE_CONFIG: { USER: { PROFILE: 600 } },
  CacheKeys: { user: { profile: (id: string) => `user:${id}` } },
}));

describe("createUser", () => {
  it("always creates a regular user, even if a role is passed in", async () => {
    const input = {
      email: "luke@example.com",
      password: "ValidPass123!",
      name: "Luke",
      role: "ADMIN",
    };

    await createUser(input);

    expect(db.user.create).toHaveBeenCalledWith({
      data: {
        email: "luke@example.com",
        password: "hashed",
        name: "Luke",
        role: "USER",
      },
    });
  });
});

describe("getCurrentUser", () => {
  it("reports a session whose account was deleted as not found", async () => {
    vi.mocked(getSession).mockResolvedValue({ userId: "deleted-user" } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);

    const result = await getCurrentUser();

    expect(result).toEqual({
      success: false,
      error: "User not found. Please try signing in again.",
    });
  });
});
