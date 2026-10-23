import { cookies } from "next/headers";
import { randomBytes, createHmac, timingSafeEqual } from "crypto";
import { CSRF_EXPIRES_IN } from "@/constants";

const CSRF_COOKIE_NAME = "csrf_token";

// Read lazily so a missing secret fails at request time, not at build time
function getCSRFSecret(): string {
  const secret = process.env.CSRF_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("CSRF_SECRET or JWT_SECRET environment variable not set");
  }
  return secret;
}

function sign(tokenPart: string, timestamp: string): string {
  return createHmac("sha256", getCSRFSecret())
    .update(tokenPart + timestamp)
    .digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function generateCSRFToken(): string {
  const token = randomBytes(32).toString("hex");
  const timestamp = Date.now().toString();

  return `${token}.${timestamp}.${sign(token, timestamp)}`;
}

export function validateCSRFToken(token: string): boolean {
  try {
    const [tokenPart, timestamp, signature] = token.split(".");

    if (!tokenPart || !timestamp || !signature) {
      return false;
    }

    // Check if token is not too old (24 hours)
    const tokenAge = Date.now() - parseInt(timestamp);
    if (tokenAge > CSRF_EXPIRES_IN * 1000) {
      return false;
    }

    return safeEqual(signature, sign(tokenPart, timestamp));
  } catch {
    return false;
  }
}

export async function getCSRFToken(): Promise<string> {
  const cookieStore = await cookies();
  let token = cookieStore.get(CSRF_COOKIE_NAME)?.value;

  if (!token || !validateCSRFToken(token)) {
    token = generateCSRFToken();
    cookieStore.set({
      name: CSRF_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: CSRF_EXPIRES_IN,
      path: "/",
      sameSite: "lax",
    });
  }

  return token;
}

// Double-submit check: the form token must be validly signed AND match the
// httpOnly cookie set by /api/csrf for this browser
export async function validateCSRFTokenFromRequest(
  formData: FormData
): Promise<boolean> {
  const token = formData.get("csrf_token");
  if (typeof token !== "string" || !token) {
    console.warn("CSRF token missing from request");
    return false;
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(CSRF_COOKIE_NAME)?.value;

  const isValid =
    !!cookieToken && safeEqual(token, cookieToken) && validateCSRFToken(token);
  if (!isValid) {
    console.warn("CSRF token validation failed");
  }

  return isValid;
}

export function extractTokenFromCSRF(csrfToken: string): string {
  return csrfToken.split(".")[0];
}
