import "@testing-library/jest-dom/vitest";

import { vi } from "vitest";

// Mock Prisma client to prevent initialization errors during tests
vi.mock("@prisma/client", () => ({
  PrismaClient: vi.fn().mockImplementation(() => ({
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    flight: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    planet: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    starship: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    $disconnect: vi.fn(),
  })),
  ROLE: {
    USER: "USER",
    ADMIN: "ADMIN",
  },
}));

// Mock the database module to prevent Prisma client initialization
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    flight: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    planet: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    starship: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    $disconnect: vi.fn(),
  },
}));
