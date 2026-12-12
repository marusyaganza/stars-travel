import { db } from "../db";
import { hashPassword } from "./password";
import { getSession } from "./session";
import { cache } from "react";
import { unstable_rethrow } from "next/navigation";
import { logError } from "@/lib/logger-utils";
import { ROLE } from "@prisma/client";
import type { UserCreateInput } from "../validation/user";
import { SecureCache, CACHE_CONFIG, CacheKeys } from "@/lib/cache/secureCache";

export type GetCurrentUserResult = {
  success: boolean;
  data?: {
    id: string;
    email: string;
    name: string | null;
    role: string;
    bookings: { id: string }[];
  };
  error?: string;
};

// Always a regular user. Admins are created with `yarn create-admin`
export async function createUser(userInput: UserCreateInput) {
  const { name, email, password } = userInput;
  const hashedPassword = await hashPassword(password);

  try {
    const user = await db.user.create({
      data: { email, password: hashedPassword, name, role: ROLE.USER },
    });

    return { id: user.id, email };
  } catch (error) {
    await logError("Error creating user", error, { email });
    return null;
  }
}

export async function getUserByEmail(email: string) {
  return await db.user.findUnique({ where: { email } });
}

export const getCurrentUser = cache(
  async function getCurrentUserFunc(): Promise<GetCurrentUserResult> {
    try {
      const sessionData = await getSession();
      if (!sessionData?.userId) {
        return {
          success: false,
          error: "User not authenticated. Please sign in again.",
        };
      }

      const cacheKey = CacheKeys.user.profile(sessionData.userId);

      const result = await SecureCache.cacheForUser(
        sessionData.userId,
        cacheKey,
        async () => {
          const user = await db.user.findUnique({
            where: { id: sessionData.userId },
            include: {
              bookings: {
                select: { id: true },
              },
            },
          });

          // The account was deleted (demo cleanup) while its session is still valid
          if (!user) return null;

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            bookings: user.bookings,
          };
        },
        {
          ttl: CACHE_CONFIG.USER.PROFILE,
        }
      );

      if (!result.success) {
        await logError(
          "Error fetching current user",
          new Error(result.error),
          {}
        );
        return {
          success: false,
          error: "Failed to load user data. Please try again later.",
        };
      }

      if (!result.data) {
        return {
          success: false,
          error: "User not found. Please try signing in again.",
        };
      }

      return {
        success: true,
        data: result.data,
      };
    } catch (error) {
      unstable_rethrow(error);
      await logError("Error fetching current user", error, {});
      return {
        success: false,
        error: "Failed to load user data. Please try again later.",
      };
    }
  }
);

export async function checkUserExists(userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId } });
  return Boolean(user);
}
