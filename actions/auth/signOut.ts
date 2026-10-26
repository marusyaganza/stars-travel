"use server";
import { deleteSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { logAuthError } from "@/lib/logger-utils";
import { validateCSRFTokenFromRequest } from "@/lib/auth/csrf";
import { checkRateLimit, RATE_LIMIT_CONFIGS } from "@/lib/auth/rateLimit";
import { ActionResponse } from "../types";

// Redirects on success; returns an error response otherwise so the user isn't
// sent to /signin while still signed in
export async function signOut(formData: FormData): Promise<ActionResponse> {
  try {
    const rateLimitResult = await checkRateLimit(
      RATE_LIMIT_CONFIGS.GENERAL_AUTH,
      "sign-out"
    );
    if (!rateLimitResult.success) {
      return {
        success: false,
        message: rateLimitResult.message || "Rate limit exceeded",
        error: "Rate limit exceeded",
      };
    }

    const isCSRFValid = await validateCSRFTokenFromRequest(formData);
    if (!isCSRFValid) {
      return {
        success: false,
        message: "Invalid request. Please refresh the page and try again.",
        error: "CSRF validation failed",
      };
    }

    await deleteSession();
  } catch (error) {
    await logAuthError("sign out", error);
    return {
      success: false,
      message: "Failed to sign out",
      error: "Failed to sign out",
    };
  }

  // redirect() throws, so it must stay outside the try/catch
  redirect("/signin");
}
