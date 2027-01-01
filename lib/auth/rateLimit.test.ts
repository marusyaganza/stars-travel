import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  checkGlobalRateLimit,
  checkUserRateLimit,
  getUserRateLimitInfo,
  RATE_LIMIT_CONFIGS,
} from "./rateLimit";
import { isRedisConfigured } from "@/lib/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { CHAT_USER_LIMIT } from "@/constants";

const mockLimit = vi.fn();
const mockGetRemaining = vi.fn();

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = vi.fn();
    static fixedWindow = vi.fn();
    limit = mockLimit;
    getRemaining = mockGetRemaining;
  },
}));
vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(),
  isRedisConfigured: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  default: { warn: vi.fn(), error: vi.fn() },
}));

const mockIsRedisConfigured = vi.mocked(isRedisConfigured);
const config = RATE_LIMIT_CONFIGS.CHAT_DAILY;

describe("checkGlobalRateLimit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRedisConfigured.mockReturnValue(true);
  });

  it("allows requests within the limit, using one key for all clients", async () => {
    mockLimit.mockResolvedValue({ success: true, remaining: 5, reset: 0 });

    const result = await checkGlobalRateLimit(config, "chat");

    expect(result).toMatchObject({ success: true, remaining: 5 });
    expect(mockLimit).toHaveBeenCalledWith("global:chat");
  });

  it("refuses requests over the limit", async () => {
    mockLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });

    const result = await checkGlobalRateLimit(config, "chat");

    expect(result).toMatchObject({
      success: false,
      message: config.message,
      statusCode: 429,
    });
  });

  it("fails closed when Redis is not configured", async () => {
    mockIsRedisConfigured.mockReturnValue(false);

    const result = await checkGlobalRateLimit(config, "chat");

    expect(result).toMatchObject({ success: false, statusCode: 503 });
    expect(mockLimit).not.toHaveBeenCalled();
  });

  it("fails closed when Redis errors", async () => {
    mockLimit.mockRejectedValue(new Error("connection refused"));

    const result = await checkGlobalRateLimit(config, "chat");

    expect(result).toMatchObject({ success: false, statusCode: 503 });
  });
});

describe("checkUserRateLimit", () => {
  const userConfig = RATE_LIMIT_CONFIGS.CHAT_USER;
  const RESET = Date.parse("2027-01-01T12:00:00Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRedisConfigured.mockReturnValue(true);
  });

  it("counts messages per user in fixed 12-hour windows", async () => {
    mockLimit.mockResolvedValue({ success: true, remaining: 9, reset: RESET });

    const result = await checkUserRateLimit(userConfig, "chat", "user-1");

    expect(Ratelimit.fixedWindow).toHaveBeenCalledWith(CHAT_USER_LIMIT, `${12 * 60 * 60 * 1000}ms`);
    expect(mockLimit).toHaveBeenCalledWith("chat-user:user-1");
    expect(result).toEqual({ success: true, remaining: 9, resetTime: new Date(RESET) });
  });

  it(`refuses message ${CHAT_USER_LIMIT + 1} in a window, with the window's end`, async () => {
    const used = new Map<string, number>();
    mockLimit.mockImplementation(async (key: string) => {
      used.set(key, (used.get(key) ?? 0) + 1);
      const count = used.get(key)!;
      return { success: count <= CHAT_USER_LIMIT, remaining: Math.max(0, CHAT_USER_LIMIT - count), reset: RESET };
    });

    for (let i = 0; i < CHAT_USER_LIMIT; i++) {
      expect((await checkUserRateLimit(userConfig, "chat", "user-1")).success).toBe(true);
    }
    const refused = await checkUserRateLimit(userConfig, "chat", "user-1");
    const otherUser = await checkUserRateLimit(userConfig, "chat", "user-2");

    expect(refused).toEqual({
      success: false,
      message: userConfig.message,
      statusCode: 429,
      remaining: 0,
      resetTime: new Date(RESET),
    });
    expect(otherUser.success).toBe(true);
  });

  it("fails closed when Redis is not configured", async () => {
    mockIsRedisConfigured.mockReturnValue(false);

    const result = await checkUserRateLimit(userConfig, "chat", "user-1");

    expect(result).toMatchObject({ success: false, statusCode: 503 });
    expect(mockLimit).not.toHaveBeenCalled();
  });
});

describe("getUserRateLimitInfo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRedisConfigured.mockReturnValue(true);
  });

  it("reads what is left without using a message", async () => {
    const reset = Date.parse("2027-01-01T12:00:00Z");
    mockGetRemaining.mockResolvedValue({ remaining: 7, reset });

    const info = await getUserRateLimitInfo(RATE_LIMIT_CONFIGS.CHAT_USER, "chat", "user-1");

    expect(mockGetRemaining).toHaveBeenCalledWith("chat-user:user-1");
    expect(mockLimit).not.toHaveBeenCalled();
    expect(info).toEqual({ remaining: 7, limit: CHAT_USER_LIMIT, resetTime: new Date(reset) });
  });

  it("returns null when Redis errors or is missing", async () => {
    mockGetRemaining.mockRejectedValue(new Error("connection refused"));
    expect(await getUserRateLimitInfo(RATE_LIMIT_CONFIGS.CHAT_USER, "chat", "user-1")).toBeNull();

    mockIsRedisConfigured.mockReturnValue(false);
    expect(await getUserRateLimitInfo(RATE_LIMIT_CONFIGS.CHAT_USER, "chat", "user-1")).toBeNull();
  });
});
