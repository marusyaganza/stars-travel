// Creates an admin account. Admins can't be created through the app: sign-up always
// makes a regular user. Run it yourself; it prints the password, so keep it out of CI logs.
// Usage: yarn create-admin <email> [name]
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { emailSchema, nameSchema } from "@/lib/validation/common";

async function main() {
  const [emailArg, nameArg = "Admin"] = process.argv.slice(2);
  if (!emailArg) {
    throw new Error("Usage: yarn create-admin <email> [name]");
  }

  const email = emailSchema.safeParse(emailArg);
  const name = nameSchema.safeParse(nameArg);
  if (!email.success) throw new Error(email.error.issues[0].message);
  if (!name.success) throw new Error(name.error.issues[0].message);

  // An existing account is never promoted: whoever signed up with this email knows its password
  if (await db.user.findUnique({ where: { email: email.data } })) {
    throw new Error(`An account with the email ${email.data} already exists`);
  }

  const password = randomBytes(18).toString("base64url");
  await db.user.create({
    data: {
      email: email.data,
      name: name.data,
      password: await hashPassword(password),
      role: "ADMIN",
    },
  });

  const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Admin created in ${host}${pathname}`);
  console.log(`  Email:    ${email.data}`);
  console.log(`  Password: ${password}`);
  console.log("The password is not shown again.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
