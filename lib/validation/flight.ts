import { z } from "zod";
import { stringSchema, dateSchema } from "./common";
import { FLIGHT_LOGOS } from "@/constants";

const logoValues = FLIGHT_LOGOS.map((logo) => logo.value);

export const FlightCreateSchema = z.object({
  origin: stringSchema.min(2, "Origin must be at least 2 characters"),
  destination: stringSchema.min(2, "Destination must be at least 2 characters"),
  starship: stringSchema.min(2, "Starship must be at least 2 characters"),
  date: dateSchema,
  // Only known local images: next/image throws on other hosts, which would
  // break every page that lists the flight
  logo: z
    .string()
    .refine(
      (value) => value === "" || logoValues.includes(value),
      "Invalid carrier logo"
    )
    .optional(),
});

export const FlightIdSchema = z.object({
  id: z.string("Invalid flight ID").cuid("Invalid flight ID"),
});

export type FlightCreateInput = z.infer<typeof FlightCreateSchema>;
export type FlightIdInput = z.infer<typeof FlightIdSchema>;
