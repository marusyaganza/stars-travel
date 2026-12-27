import { z } from "zod";
import { db } from "@/lib/db";
import { ToolDefinition } from "@/lib/chat/model";

export const FIND_FLIGHTS_MAX_RESULTS = 5;

export const findFlightsDefinition: ToolDefinition = {
  name: "find_flights",
  description:
    "Search upcoming, not cancelled Stars Travel flights. All arguments are optional; with none, returns every upcoming flight.",
  parameters: {
    type: "object",
    properties: {
      origin: { type: "string", description: "Departure planet name, e.g. Tatooine" },
      destination: { type: "string", description: "Arrival planet name, e.g. Hoth" },
      from_date: { type: "string", description: "Earliest departure date, YYYY-MM-DD" },
      to_date: { type: "string", description: "Latest departure date, YYYY-MM-DD" },
    },
  },
};

// The model writes these arguments, so they are checked like any user input
export const findFlightsArgs = z
  .object({
    origin: z.string().trim().min(1).max(50).optional(),
    destination: z.string().trim().min(1).max(50).optional(),
    from_date: z.iso.date().optional(),
    to_date: z.iso.date().optional(),
  })
  .strict();

export type FindFlightsArgs = z.infer<typeof findFlightsArgs>;

const DAY_MS = 24 * 60 * 60 * 1000;

const flightSelect = {
  date: true,
  origin: { select: { name: true } },
  destination: { select: { name: true, climate: true, terrain: true } },
  starship: { select: { name: true } },
} as const;

type FoundFlight = {
  date: Date;
  origin: { name: string };
  destination: { name: string; climate: string; terrain: string };
  starship: { name: string };
};

// Separate from and to fields: with a single "route" string the model sometimes reversed it.
// Climate and terrain let the model match a flight to what the traveler asked for.
function describe(flight: FoundFlight) {
  return {
    from: flight.origin.name,
    to: flight.destination.name,
    date: flight.date.toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }),
    departs: `${flight.date.toISOString().slice(11, 16)} UTC`,
    starship: flight.starship.name,
    destination_climate: flight.destination.climate,
    destination_terrain: flight.destination.terrain,
  };
}

export type FindFlightsResult =
  | { flights: ReturnType<typeof describe>[] }
  | {
      flights: [];
      note: string;
      other_upcoming_flights: ReturnType<typeof describe>[];
    };

/** Upcoming flights matching the arguments; with no match, the other upcoming flights */
export async function findFlights(
  args: FindFlightsArgs,
  now: Date = new Date()
): Promise<FindFlightsResult> {
  const from = args.from_date ? new Date(args.from_date) : now;
  const upcoming = { date: { gte: from < now ? now : from }, cancelled: false };

  const flights = await db.flight.findMany({
    where: {
      ...upcoming,
      ...(args.to_date && {
        date: { ...upcoming.date, lt: new Date(new Date(args.to_date).getTime() + DAY_MS) },
      }),
      ...(args.origin && { origin: { name: { equals: args.origin, mode: "insensitive" } } }),
      ...(args.destination && {
        destination: { name: { equals: args.destination, mode: "insensitive" } },
      }),
    },
    select: flightSelect,
    orderBy: { date: "asc" },
    take: FIND_FLIGHTS_MAX_RESULTS,
  });

  if (flights.length) return { flights: flights.map(describe) };

  // Nothing matches: give the model the real alternatives, so it never has to invent one
  const others = await db.flight.findMany({
    where: { date: { gte: now }, cancelled: false },
    select: flightSelect,
    orderBy: { date: "asc" },
    take: FIND_FLIGHTS_MAX_RESULTS,
  });

  return {
    flights: [],
    note: "No flight matches.",
    other_upcoming_flights: others.map(describe),
  };
}
