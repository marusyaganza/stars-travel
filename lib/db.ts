import { PrismaClient } from "@prisma/client";

// Reuse one client across hot reloads in dev; otherwise every reload opens a new connection pool.
// Prisma disconnects on process exit by itself, so no signal handlers are needed.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: [
      {
        emit: "event",
        level: "error",
      },
    ],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
