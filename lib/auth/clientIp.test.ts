import { describe, it, expect } from "vitest";
import { getClientIpFromHeaders } from "./clientIp";

const headers = (values: Record<string, string>) => new Headers(values);

describe("getClientIpFromHeaders", () => {
  it("uses the first address in x-forwarded-for on Vercel", () => {
    expect(
      getClientIpFromHeaders(
        headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }),
        true,
      ),
    ).toBe("203.0.113.7");
  });

  it("ignores headers Vercel doesn't overwrite", () => {
    expect(
      getClientIpFromHeaders(
        headers({
          "x-forwarded-for": "203.0.113.7",
          "x-vercel-ip": "198.51.100.1",
          "x-vercel-forwarded-for": "198.51.100.2",
          "x-real-ip": "198.51.100.3",
        }),
        true,
      ),
    ).toBe("203.0.113.7");
  });

  it("trusts no header outside Vercel", () => {
    expect(
      getClientIpFromHeaders(
        headers({ "x-forwarded-for": "203.0.113.7" }),
        false,
      ),
    ).toBe("local");
  });

  it.each([
    ["2001:db8:85a3:8d3:1319:8a2e:370:7348", "2001:db8:85a3:8d3::/64"],
    ["2001:db8:85a3:8d3::1", "2001:db8:85a3:8d3::/64"],
    ["2001:DB8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
  ])("groups IPv6 %s by its /64", (ip, expected) => {
    expect(
      getClientIpFromHeaders(headers({ "x-forwarded-for": ip }), true),
    ).toBe(expected);
  });

  it.each([[""], ["not-an-ip"], ["1.2.3"]])(
    "returns unknown for a missing or invalid address (%j)",
    (ip) => {
      expect(
        getClientIpFromHeaders(headers({ "x-forwarded-for": ip }), true),
      ).toBe("unknown");
    },
  );
});
