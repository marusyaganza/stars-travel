import { db } from "@/lib/db";
import { planets } from "@/data/starwars/planets";
import { starships } from "@/data/starwars/starships";
import { logError } from "@/lib/logger-utils";

// skipDuplicates: rows are unique by name, so re-running the seed is safe
async function main() {
  await db.planet.createMany({
    data: planets,
    skipDuplicates: true,
  });

  await db.starship.createMany({
    data: starships,
    skipDuplicates: true,
  });
}

main()
  .then(async () => {
    await db.$disconnect();
  })
  .catch(async (e) => {
    await logError("Database seeding error", e);
    await db.$disconnect();
    process.exit(1);
  });
