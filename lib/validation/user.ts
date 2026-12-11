import { z } from "zod";
import { emailSchema, passwordSchema, nameSchema } from "./common";

// User validation schemas. There is no role here: sign-up must not be able to set one
export const UserCreateSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: nameSchema,
});

export const UserLoginSchema = z.object({
  email: emailSchema,
  password: z.string("Password is required").min(1, "Password is required"),
});

export type UserCreateInput = z.infer<typeof UserCreateSchema>;

export type UserLoginInput = z.infer<typeof UserLoginSchema>;
