// Deletes expired demo data (see lib/demo/cleanup.ts). Run daily on a deployed demo.
// Usage: yarn cleanup-demo
import { db } from "@/lib/db";
import { cleanupDemoData } from "@/lib/demo/cleanup";

async function main() {
  const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
  const deleted = await cleanupDemoData();
  console.log(
    `Demo cleanup in ${host}${pathname}: deleted ${deleted.users} accounts and ${deleted.flights} past flights`
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
