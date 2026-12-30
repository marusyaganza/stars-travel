// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { findFlights, findFlightsArgs } from "./findFlights";
import { db } from "@/lib/db";

vi.mock("@/lib/db", () => ({ db: { flight: { findMany: vi.fn() } } }));

const mockFindMany = vi.mocked(db.flight.findMany);
const NOW = new Date("2026-12-26T12:00:00Z");

const flight = {
  date: new Date("2026-12-28T10:00:00Z"),
  origin: { name: "Bespin" },
  destination: { name: "Endor", climate: "temperate", terrain: "forests, mountains, lakes" },
  starship: { name: "B-wing" },
};

describe("findFlightsArgs", () => {
  it("accepts optional planets and ISO dates", () => {
    expect(findFlightsArgs.safeParse({ destination: " Hoth ", from_date: "2026-12-28" }).data).toEqual({
      destination: "Hoth",
      from_date: "2026-12-28",
    });
    expect(findFlightsArgs.safeParse({}).success).toBe(true);
  });

  it("treats empty arguments as left out", () => {
    expect(
      findFlightsArgs.safeParse({ starship: "", origin: " ", from_date: "" }).data
    ).toEqual({ starship: undefined, origin: undefined, from_date: undefined });
  });

  it.each([
    ["an unknown argument", { location: "Hoth" }],
    ["a date in another format", { from_date: "28/12/2026" }],
    ["a very long name", { origin: "x".repeat(51) }],
    ["a number for a planet", { destination: 7 }],
  ])("rejects %s", (_, args) => {
    expect(findFlightsArgs.safeParse(args).success).toBe(false);
  });
});

describe("findFlights", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
  });

  it("searches upcoming flights by planet name and date range", async () => {
    mockFindMany.mockResolvedValue([flight] as never);

    const result = await findFlights(
      { origin: "bespin", destination: "Endor", from_date: "2026-12-27", to_date: "2026-12-28" },
      NOW
    );

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          date: { gte: new Date("2026-12-27"), lt: new Date("2026-12-29") },
          cancelled: false,
          origin: { name: { equals: "bespin", mode: "insensitive" } },
          destination: { name: { equals: "Endor", mode: "insensitive" } },
        },
        take: 5,
      })
    );
    expect(result).toEqual({
      flights: [
        {
          from: "Bespin",
          to: "Endor",
          date: "Monday 28 December",
          departs: "10:00 UTC",
          starship: "B-wing",
          destination_climate: "temperate",
          destination_terrain: "forests, mountains, lakes",
        },
      ],
    });
  });

  it("finds a starship by part of its name", async () => {
    mockFindMany.mockResolvedValue([flight] as never);

    await findFlights({ starship: "droid" }, NOW);

    expect(mockFindMany.mock.calls[0][0]!.where).toMatchObject({
      starship: { name: { contains: "droid", mode: "insensitive" } },
    });
  });

  it("never searches the past, even when asked to", async () => {
    mockFindMany.mockResolvedValue([flight] as never);

    await findFlights({ from_date: "2026-01-01" }, NOW);

    expect(mockFindMany.mock.calls[0][0]!.where).toMatchObject({ date: { gte: NOW } });
  });

  it("returns the other upcoming flights when nothing matches", async () => {
    mockFindMany.mockResolvedValueOnce([] as never).mockResolvedValueOnce([flight] as never);

    const result = await findFlights({ destination: "Naboo" }, NOW);

    expect(result).toMatchObject({
      flights: [],
      note: "No flight matches.",
      other_upcoming_flights: [{ from: "Bespin", to: "Endor" }],
    });
    expect(mockFindMany.mock.calls[1][0]!.where).toEqual({ date: { gte: NOW }, cancelled: false });
  });
});
