import { NextResponse } from "next/server";
import { isRedisConfigured, testRedisConnection } from "@/lib/redis";

export async function GET() {
  try {
    // Health checks must not use up rate limits; Redis reachability covers rate limiting
    const redisConnected = await testRedisConnection();

    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
        services: {
          redis: !isRedisConfigured()
            ? "not configured"
            : redisConnected
              ? "connected"
              : "disconnected",
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
        },
      }
    );
  } catch (error) {
    console.error("Health check failed:", error);
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: "Health check failed",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate", // Don't cache errors
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
        },
      }
    );
  }
}
