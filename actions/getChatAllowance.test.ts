import { describe, it, expect, vi, beforeEach } from "vitest";
import { getChatAllowance } from "./getChatAllowance";
import { getSession } from "@/lib/auth/session";
import { getUserRateLimitInfo } from "@/lib/auth/rateLimit";

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/rateLimit", () => ({
  getUserRateLimitInfo: vi.fn(),
  RATE_LIMIT_CONFIGS: { CHAT_USER: { name: "user" } },
}));

const mockGetSession = vi.mocked(getSession);
const mockInfo = vi.mocked(getUserRateLimitInfo);

describe("getChatAllowance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({ userId: "user-1" });
  });

  it("returns the user's messages left and the reset time", async () => {
    mockInfo.mockResolvedValue({ remaining: 7, limit: 10, resetTime: new Date("2027-01-01T12:00:00Z") });

    const result = await getChatAllowance();

    expect(mockInfo).toHaveBeenCalledWith({ name: "user" }, "chat", "user-1");
    expect(result).toMatchObject({
      success: true,
      allowance: { remaining: 7, limit: 10, resetTime: "2027-01-01T12:00:00.000Z" },
    });
  });

  it("requires authentication", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await getChatAllowance();

    expect(result).toMatchObject({ success: false, error: "User not authenticated" });
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it("reports when the allowance can't be read", async () => {
    mockInfo.mockResolvedValue(null);

    expect(await getChatAllowance()).toMatchObject({ success: false, error: "Chat limit unavailable" });
  });
});
