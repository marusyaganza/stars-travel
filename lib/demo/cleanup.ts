import { ROLE } from "@prisma/client";
import { db } from "@/lib/db";
import { CacheInvalidation } from "@/lib/cache/databaseCache";
import { DEMO_ACCOUNT_HOURS, PAST_FLIGHT_RETENTION_DAYS } from "@/constants";

const HOUR_MS = 60 * 60 * 1000;

// Deletes regular accounts older than DEMO_ACCOUNT_HOURS, with their bookings and chat
// history (both cascade in the database), and flights that departed more than
// PAST_FLIGHT_RETENTION_DAYS ago. Admins are kept: they are created by hand.
export async function cleanupDemoData(now: Date = new Date()) {
  const accountCutoff = new Date(now.getTime() - DEMO_ACCOUNT_HOURS * HOUR_MS);
  const flightCutoff = new Date(
    now.getTime() - PAST_FLIGHT_RETENTION_DAYS * 24 * HOUR_MS
  );

  const expiredUsers = await db.user.findMany({
    where: { role: ROLE.USER, createdAt: { lt: accountCutoff } },
    select: { id: true },
  });
  const userIds = expiredUsers.map((user) => user.id);

  const [users, flights] = await db.$transaction([
    db.user.deleteMany({ where: { id: { in: userIds } } }),
    db.flight.deleteMany({ where: { date: { lt: flightCutoff } } }),
  ]);

  // With Redis, a deleted user's cached profile would otherwise look signed in for
  // up to 10 minutes. Without Redis these calls do nothing.
  if (users.count > 0 || flights.count > 0) {
    await Promise.all(
      userIds.map((id) => CacheInvalidation.invalidateUserCaches(id))
    );
    await CacheInvalidation.invalidateFlights();
  }

  return { users: users.count, flights: flights.count };
}
