import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { CacheInvalidation } from "@/lib/cache/databaseCache";
import { cleanupDemoData } from "./cleanup";

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    user: { findMany: vi.fn(), deleteMany: vi.fn() },
    flight: { deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/cache/databaseCache", () => ({
  CacheInvalidation: {
    invalidateUserCaches: vi.fn(),
    invalidateFlights: vi.fn(),
  },
}));

describe("cleanupDemoData", () => {
  const now = new Date("2026-12-11T04:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.user.findMany).mockResolvedValue([
      { id: "user-1" },
      { id: "user-2" },
    ] as never);
    vi.mocked(db.user.deleteMany).mockResolvedValue({ count: 2 });
    vi.mocked(db.flight.deleteMany).mockResolvedValue({ count: 1 });
  });

  it("deletes regular accounts older than 24 hours, never admins", async () => {
    await cleanupDemoData(now);

    expect(db.user.findMany).toHaveBeenCalledWith({
      where: {
        role: "USER",
        createdAt: { lt: new Date("2026-12-10T04:00:00.000Z") },
      },
      select: { id: true },
    });
    expect(db.user.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["user-1", "user-2"] } },
    });
  });

  it("deletes flights that departed more than 30 days ago", async () => {
    await cleanupDemoData(now);

    expect(db.flight.deleteMany).toHaveBeenCalledWith({
      where: { date: { lt: new Date("2026-11-11T04:00:00.000Z") } },
    });
  });

  it("deletes in one transaction, clears the caches and returns the counts", async () => {
    const result = await cleanupDemoData(now);

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(CacheInvalidation.invalidateUserCaches).toHaveBeenCalledTimes(2);
    expect(CacheInvalidation.invalidateUserCaches).toHaveBeenCalledWith(
      "user-1"
    );
    expect(CacheInvalidation.invalidateFlights).toHaveBeenCalled();
    expect(result).toEqual({ users: 2, flights: 1 });
  });

  it("leaves the caches alone when nothing was deleted", async () => {
    vi.mocked(db.user.findMany).mockResolvedValue([]);
    vi.mocked(db.user.deleteMany).mockResolvedValue({ count: 0 });
    vi.mocked(db.flight.deleteMany).mockResolvedValue({ count: 0 });

    await cleanupDemoData(now);

    expect(CacheInvalidation.invalidateFlights).not.toHaveBeenCalled();
  });
});
