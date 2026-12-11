import { describe, it, expect, vi } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "./user";

vi.mock("@/lib/db", () => ({
  db: { user: { create: vi.fn().mockResolvedValue({ id: "user-1" }) } },
}));
vi.mock("./password", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed"),
}));
vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/cache/secureCache", () => ({
  SecureCache: {},
  CACHE_CONFIG: {},
  CacheKeys: {},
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
