import { describe, it, expect } from "vitest";
import { FlightCreateSchema } from "./flight";
import { FLIGHT_LOGOS } from "@/constants";

const logoSchema = FlightCreateSchema.shape.logo;

describe("FlightCreateSchema logo", () => {
  it.each(FLIGHT_LOGOS.map((logo) => logo.value))("accepts %s", (value) => {
    expect(logoSchema.safeParse(value).success).toBe(true);
  });

  it.each([undefined, ""])("accepts no logo (%j)", (value) => {
    expect(logoSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    "https://example.com/logo.png",
    "/img/unknown.png",
    "javascript:alert(1)",
  ])("rejects %s", (value) => {
    expect(logoSchema.safeParse(value).success).toBe(false);
  });
});
