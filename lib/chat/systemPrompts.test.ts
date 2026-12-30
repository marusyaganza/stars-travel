import { describe, it, expect } from "vitest";
import { getSystemPrompt } from "./systemPrompts";

const NOW = new Date("2026-12-26T12:00:00Z");

describe("getSystemPrompt", () => {
  it("gives today and the next days with their weekdays", () => {
    const prompt = getSystemPrompt("yoda", NOW);

    expect(prompt).toContain("Today is Saturday 26 December (2026-12-26)");
    expect(prompt).toContain("Monday 28 December = 2026-12-28");
    expect(prompt).toContain("Friday 1 January = 2027-01-01");
  });

  it.each(["yoda", "c3po"] as const)("keeps %s to real flights and its own character", (character) => {
    const prompt = getSystemPrompt(character, NOW);

    expect(prompt).toContain(character === "yoda" ? "Master Yoda" : "C-3PO");
    expect(prompt).toContain("Never invent a flight");
    expect(prompt).toContain("Never write code");
    expect(prompt).not.toMatch(/urge users to book|best path to adventure begins/i);
  });
});
