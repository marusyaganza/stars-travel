import { headers } from "next/headers";
import { Ratelimit } from "@upstash/ratelimit";
import { getRedis, isRedisConfigured } from "@/lib/redis";
import logger from "@/lib/logger";
import {
  CHAT_DAILY_LIMIT,
  CHAT_USER_LIMIT,
  CHAT_USER_WINDOW_HOURS,
} from "@/constants";
import {
  getClientIpFromHeaders,
  LOCAL_CLIENT,
  UNKNOWN_CLIENT,
} from "./clientIp";

interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Maximum requests per window
  message: string; // Error message when limit exceeded
  statusCode: number; // HTTP status code for rate limit exceeded
  // Fixed windows start at multiples of windowMs from the Unix epoch, so the reset is a
  // clock time (12 hours: 00:00 and 12:00 UTC). Sliding by default.
  fixedWindow?: boolean;
}

export interface RateLimitResult {
  success: boolean;
  message?: string;
  statusCode?: number;
  remaining?: number;
  resetTime?: Date;
}

// Rate limit configurations
export const RATE_LIMIT_CONFIGS = {
  // Sign in: 5 attempts per 15 minutes
  SIGN_IN: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5,
    message: "Too many sign-in attempts. Please try again later.",
    statusCode: 429,
  },
  // Sign up: 3 attempts per hour
  SIGN_UP: {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 3,
    message: "Too many sign-up attempts. Please try again later.",
    statusCode: 429,
  },
  // General auth: 10 attempts per 15 minutes (for authentication actions only)
  GENERAL_AUTH: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 10,
    message: "Too many authentication attempts. Please try again later.",
    statusCode: 429,
  },
  // CSRF token generation: 20 requests per 15 minutes
  CSRF: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 20,
    message: "Too many CSRF token requests. Please try again later.",
    statusCode: 429,
  },
  // Chat: one budget of model calls shared by all users, so provider spend stays bounded
  CHAT_DAILY: {
    windowMs: 24 * 60 * 60 * 1000, // 24 hours
    maxRequests: CHAT_DAILY_LIMIT,
    message:
      "The chat has reached its daily message limit. Please try again later.",
    statusCode: 429,
  },
  // Chat per user: messages, not model calls, so the allowance is easy to understand.
  // The shared cap above still bounds spend, since one person can make several accounts.
  CHAT_USER: {
    windowMs: CHAT_USER_WINDOW_HOURS * 60 * 60 * 1000,
    maxRequests: CHAT_USER_LIMIT,
    message: "You have used all your chat messages for now.",
    statusCode: 429,
    fixedWindow: true,
  },
} as const;

// Client IP for per-IP limits: see lib/auth/clientIp.ts for which header is trusted
async function getClientIP(): Promise<string> {
  try {
    const onVercel = Boolean(process.env.VERCEL);
    const ip = getClientIpFromHeaders(await headers(), onVercel);

    if (ip === UNKNOWN_CLIENT) {
      // Every such request shares one limit: worth knowing if it happens on Vercel
      await logger.warn({ message: "No client IP in x-forwarded-for" });
    }
    return ip;
  } catch {
    // headers() is unavailable outside a request, e.g. during the build
    return LOCAL_CLIENT;
  }
}

/**
 * Create a rate limiter instance for a specific configuration
 */
function createRateLimiter(config: RateLimitConfig): Ratelimit {
  const window = `${config.windowMs}ms` as const;
  return new Ratelimit({
    redis: getRedis(),
    limiter: config.fixedWindow
      ? Ratelimit.fixedWindow(config.maxRequests, window)
      : Ratelimit.slidingWindow(config.maxRequests, window),
    prefix: "upstash:ratelimit",
  });
}

/**
 * Check if a request is within rate limits
 */
export async function checkRateLimit(
  config: RateLimitConfig,
  identifier?: string
): Promise<RateLimitResult> {
  try {
    const clientIP = await getClientIP();
    const key = identifier ? `${clientIP}:${identifier}` : clientIP;

    const rateLimiter = createRateLimiter(config);
    const result = await rateLimiter.limit(key);

    if (!result.success) {
      // Rate limit exceeded
      await logger.warn({
        message: "Rate limit exceeded",
        data: {
          ip: clientIP,
          identifier,
          limit: config.maxRequests,
          windowMs: config.windowMs,
          reset: result.reset,
          key: key, // Include the full key for debugging
        },
      });

      return {
        success: false,
        message: config.message,
        statusCode: config.statusCode,
        resetTime: new Date(result.reset),
      };
    }

    return {
      success: true,
      remaining: result.remaining,
      resetTime: new Date(result.reset),
    };
  } catch (error) {
    // If rate limiting fails, log the error but allow the request to proceed
    await logger.error({
      message: "Rate limiting error",
      err: error,
      data: { identifier },
    });

    return { success: true };
  }
}

const LIMIT_UNAVAILABLE_MESSAGE =
  "This service is temporarily unavailable. Please try again later.";

/**
 * Check a limit by key, failing closed: if the limit can't be enforced (Redis missing
 * or unreachable), the request is refused.
 */
async function checkLimitFailClosed(
  config: RateLimitConfig,
  key: string,
  logData: Record<string, unknown>
): Promise<RateLimitResult> {
  if (!isRedisConfigured()) {
    return { success: false, message: LIMIT_UNAVAILABLE_MESSAGE, statusCode: 503 };
  }

  try {
    const result = await createRateLimiter(config).limit(key);

    if (!result.success) {
      await logger.warn({
        message: "Rate limit exceeded",
        data: { ...logData, limit: config.maxRequests, reset: result.reset },
      });

      return {
        success: false,
        message: config.message,
        statusCode: config.statusCode,
        remaining: 0,
        resetTime: new Date(result.reset),
      };
    }

    return {
      success: true,
      remaining: result.remaining,
      resetTime: new Date(result.reset),
    };
  } catch (error) {
    await logger.error({
      message: "Rate limiting error",
      err: error,
      data: logData,
    });

    return { success: false, message: LIMIT_UNAVAILABLE_MESSAGE, statusCode: 503 };
  }
}

/**
 * Check a limit shared by all clients (not per IP), e.g. a budget for a paid API.
 * Unlike checkRateLimit this fails closed.
 */
export async function checkGlobalRateLimit(
  config: RateLimitConfig,
  identifier: string
): Promise<RateLimitResult> {
  return checkLimitFailClosed(config, `global:${identifier}`, { scope: "global", identifier });
}

/**
 * Check a limit per signed-in user, whatever their IP. Fails closed like the global one.
 */
export async function checkUserRateLimit(
  config: RateLimitConfig,
  identifier: string,
  userId: string
): Promise<RateLimitResult> {
  return checkLimitFailClosed(config, `${identifier}-user:${userId}`, {
    scope: "user",
    identifier,
    userId,
  });
}

/**
 * What is left of a user's limit, without using any of it; null if it can't be read
 */
export async function getUserRateLimitInfo(
  config: RateLimitConfig,
  identifier: string,
  userId: string
): Promise<{ remaining: number; limit: number; resetTime: Date } | null> {
  if (!isRedisConfigured()) return null;
  try {
    const result = await createRateLimiter(config).getRemaining(`${identifier}-user:${userId}`);
    return {
      remaining: result.remaining,
      limit: config.maxRequests,
      resetTime: new Date(result.reset),
    };
  } catch (error) {
    await logger.error({
      message: "Rate limit info error",
      err: error,
      data: { identifier, userId },
    });
    return null;
  }
}

/**
 * Get rate limit info for a specific endpoint (read-only, does not use up a request)
 */
export async function getRateLimitInfo(
  config: RateLimitConfig,
  identifier?: string
): Promise<{ remaining: number; resetTime: Date } | null> {
  try {
    const clientIP = await getClientIP();
    const key = identifier ? `${clientIP}:${identifier}` : clientIP;

    const rateLimiter = createRateLimiter(config);
    const result = await rateLimiter.getRemaining(key);

    return {
      remaining: result.remaining,
      resetTime: new Date(result.reset),
    };
  } catch {
    return null;
  }
}
