import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkGlobalRateLimit, RATE_LIMIT_CONFIGS } from "./rateLimit";
import { isRedisConfigured } from "@/lib/redis";

const mockLimit = vi.fn();

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = vi.fn();
    limit = mockLimit;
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
