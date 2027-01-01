import { describe, it, expect } from "vitest";
import { allowanceText, formatResetTime, limitMessage } from "./limitMessages";

// 00:00 UTC is 21:00 in Asunción (UTC-3 in December)
const RESET = "2027-01-01T00:00:00.000Z";

describe("formatResetTime", () => {
  it("shows the reset in the user's time zone and clock format", () => {
    expect(formatResetTime(RESET, "en-GB", "America/Asuncion")).toBe("21:00");
    expect(formatResetTime(RESET, "en-GB", "Europe/Berlin")).toBe("01:00");
    expect(formatResetTime(RESET, "en-US", "America/Asuncion")).toBe("09:00 PM");
  });
});

describe("limitMessage", () => {
  it.each([
    ["yoda", "Return at 21:00, when the Force renews, you can."],
    ["c3po", "Please come back at 21:00!"],
  ] as const)("tells a user out of messages when %s can chat again", (character, text) => {
    expect(limitMessage(character, "user", RESET, "en-GB", "America/Asuncion")).toContain(text);
  });

  it("says later when the reset time is unknown", () => {
    expect(limitMessage("c3po", "user")).toContain("Please come back later!");
  });

  it.each([
    ["yoda", "The Force is tired across the whole galaxy today."],
    ["c3po", "The whole galaxy has been chatting today"],
  ] as const)("explains the shared cap in %s's voice, without a time", (character, text) => {
    const message = limitMessage(character, "global", RESET);
    expect(message).toContain(text);
    expect(message).not.toMatch(/\d\d:\d\d/);
  });
});

describe("allowanceText", () => {
  it("counts the messages left", () => {
    expect(allowanceText(7, 10, RESET)).toBe("Force reserve: 7 of 10 messages left");
  });

  it("says when messages come back once none are left", () => {
    expect(allowanceText(0, 10, RESET, "en-GB", "America/Asuncion")).toBe(
      "Force reserve: 0 of 10 messages left, back at 21:00"
    );
  });
});
