import { describe, it, expect } from "vitest";
import { createValidationError, validateFormData } from "./utils";
import { FlightCreateSchema } from "./flight";
import { UserCreateSchema, UserLoginSchema } from "./user";

describe("messages for missing form fields", () => {
  it.each([
    [
      "sign up",
      UserCreateSchema,
      {
        email: ["Email is required"],
        password: ["Password is required"],
        name: ["Name is required"],
        role: ["Select a role"],
      },
    ],
    [
      "sign in",
      UserLoginSchema,
      { email: ["Email is required"], password: ["Password is required"] },
    ],
    [
      "new flight",
      FlightCreateSchema,
      {
        origin: ["This field is required"],
        destination: ["This field is required"],
        starship: ["This field is required"],
        date: ["Date is required"],
      },
    ],
  ])("%s", (_name, schema, expected) => {
    const result = validateFormData<unknown>(schema, new FormData());

    if (result.success) throw new Error("expected validation to fail");
    expect(createValidationError(result.errors).errors).toEqual(expected);
  });
});
