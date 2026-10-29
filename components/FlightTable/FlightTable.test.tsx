// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FlightsTable } from "./FlightTable";
import { FlightResult } from "@/types/flight";

// ActionButton pulls in server actions; it isn't rendered without an action
vi.mock("../ActionButton/ActionButton", () => ({ ActionButton: () => null }));

function flightOn(id: string, date: string): FlightResult {
  return {
    id,
    date: new Date(date),
    cancelled: false,
    archived: false,
    logo: null,
    origin: { name: "Tatooine" },
    destination: { name: "Hoth" },
    starship: { name: "X-wing" },
  };
}

describe("FlightsTable", () => {
  // Both ends of the UTC day, so the test fails in any non-UTC time zone without the fix
  it.each(["2026-12-24T00:00:00Z", "2026-12-24T23:59:00Z"])(
    "shows the stored calendar day for %s",
    (date) => {
      render(<FlightsTable withAction={false} flights={[flightOn("f1", date)]} />);

      // Desktop table and mobile card both render the date
      expect(screen.getAllByText("12/24/2026").length).toBeGreaterThan(0);
      expect(screen.queryByText(/12\/2[35]\/2026/)).not.toBeInTheDocument();
    }
  );
});
