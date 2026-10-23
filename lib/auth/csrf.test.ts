import { describe, it, expect, vi, beforeEach } from "vitest";
import { cookies } from "next/headers";
import {
  generateCSRFToken,
  validateCSRFToken,
  validateCSRFTokenFromRequest,
} from "./csrf";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

const mockCookies = vi.mocked(cookies);

function mockCookieToken(value?: string) {
  mockCookies.mockResolvedValue({
    get: vi.fn().mockReturnValue(value ? { value } : undefined),
  } as unknown as Awaited<ReturnType<typeof cookies>>);
}

function formWith(token?: string) {
  const formData = new FormData();
  if (token) formData.set("csrf_token", token);
  return formData;
}

describe("CSRF", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("CSRF_SECRET", "test-secret");
  });

  describe("validateCSRFToken", () => {
    it("accepts a freshly generated token", () => {
      expect(validateCSRFToken(generateCSRFToken())).toBe(true);
    });

    it("rejects a token with a tampered signature", () => {
      const [token, timestamp] = generateCSRFToken().split(".");
      expect(validateCSRFToken(`${token}.${timestamp}.deadbeef`)).toBe(false);
    });

    it("rejects a token signed with another secret", () => {
      const token = generateCSRFToken();
      vi.stubEnv("CSRF_SECRET", "other-secret");
      expect(validateCSRFToken(token)).toBe(false);
    });

    it("rejects malformed tokens", () => {
      expect(validateCSRFToken("not-a-token")).toBe(false);
    });

    it("rejects expired tokens", () => {
      vi.useFakeTimers();
      const token = generateCSRFToken();
      vi.advanceTimersByTime(25 * 60 * 60 * 1000);
      expect(validateCSRFToken(token)).toBe(false);
      vi.useRealTimers();
    });
  });

  describe("validateCSRFTokenFromRequest", () => {
    it("accepts a form token that matches the cookie", async () => {
      const token = generateCSRFToken();
      mockCookieToken(token);
      await expect(validateCSRFTokenFromRequest(formWith(token))).resolves.toBe(
        true
      );
    });

    it("rejects a valid token that does not match the cookie", async () => {
      mockCookieToken(generateCSRFToken());
      await expect(
        validateCSRFTokenFromRequest(formWith(generateCSRFToken()))
      ).resolves.toBe(false);
    });

    it("rejects when the cookie is missing", async () => {
      mockCookieToken(undefined);
      await expect(
        validateCSRFTokenFromRequest(formWith(generateCSRFToken()))
      ).resolves.toBe(false);
    });

    it("rejects when the form token is missing", async () => {
      mockCookieToken(generateCSRFToken());
      await expect(validateCSRFTokenFromRequest(formWith())).resolves.toBe(
        false
      );
    });
  });
});
