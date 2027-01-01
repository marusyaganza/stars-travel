"use server";

import { getSession } from "@/lib/auth/session";
import { getUserRateLimitInfo, RATE_LIMIT_CONFIGS } from "@/lib/auth/rateLimit";
import { ActionResponse } from "./types";
import type { ChatAllowance } from "./sendMessage";

export interface GetChatAllowanceResponse extends ActionResponse {
  allowance?: ChatAllowance;
}

/** The signed-in user's chat messages left in the current window, without using one */
export async function getChatAllowance(): Promise<GetChatAllowanceResponse> {
  const session = await getSession();
  if (!session?.userId) {
    return {
      success: false,
      message: "Authentication required to use the chatbot",
      error: "User not authenticated",
    };
  }

  const info = await getUserRateLimitInfo(RATE_LIMIT_CONFIGS.CHAT_USER, "chat", session.userId);
  if (!info) {
    return {
      success: false,
      message: "Chat allowance is unavailable",
      error: "Chat limit unavailable",
    };
  }

  return {
    success: true,
    message: "Chat allowance loaded",
    allowance: {
      remaining: info.remaining,
      limit: info.limit,
      resetTime: info.resetTime.toISOString(),
    },
  };
}
