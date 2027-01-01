"use server";

import { ActionResponse } from "./types";
import { getSession } from "@/lib/auth/session";
import { logError } from "@/lib/logger-utils";
import {
  getOrCreateConversation,
  addMessageToConversation,
} from "@/lib/chat/chatUtils";
import { getSystemPrompt, Character } from "@/lib/chat/systemPrompts";
import { CacheInvalidation } from "@/lib/cache/databaseCache";
import {
  checkGlobalRateLimit,
  checkUserRateLimit,
  RATE_LIMIT_CONFIGS,
  RateLimitResult,
} from "@/lib/auth/rateLimit";
import { CHAT_HISTORY_LIMIT, CHAT_MAX_MESSAGE_LENGTH, CHAT_USER_LIMIT } from "@/constants";
import { ChatModelError, getChatModel } from "@/lib/chat/model";
import { ChargeResult, ChatLimitReachedError, runChatTurn } from "@/lib/chat/runChatTurn";

export interface ChatMessage {
  content: string;
  isUser: boolean;
}

/** A user's chat messages left in the current window, and when the window ends */
export interface ChatAllowance {
  remaining: number;
  limit: number;
  resetTime: string; // ISO date; the client shows it in the user's time zone
}

export interface SendMessageResponse extends ActionResponse {
  response?: string;
  character?: Character;
  /** Set when a limit refused the message: the user's own, or the cap shared by all users */
  limitReached?: { reason: "user" | "global"; resetTime?: string };
  allowance?: ChatAllowance;
}

// User-facing messages only; details go to the logs
function toErrorResponse(error: unknown): SendMessageResponse {
  const kind = error instanceof ChatModelError ? error.kind : "unknown";
  switch (kind) {
    case "configuration":
      return {
        success: false,
        message: "Chat service configuration error",
        error: "Configuration error",
      };
    case "quota":
      return {
        success: false,
        message: "Chat service quota exceeded. Please try again later.",
        error: "Quota exceeded",
      };
    case "busy":
      return {
        success: false,
        message: "Chat service is busy. Please try again in a moment.",
        error: "Service busy",
      };
    case "network":
      return {
        success: false,
        message: "Network error. Please check your connection and try again.",
        error: "Network error",
      };
    default:
      return {
        success: false,
        message: "Failed to send message. Please try again.",
        error: "Chat service error",
      };
  }
}

function toAllowance(limit: RateLimitResult): ChatAllowance | undefined {
  if (limit.remaining === undefined || !limit.resetTime) return undefined;
  return {
    remaining: limit.remaining,
    limit: CHAT_USER_LIMIT,
    resetTime: limit.resetTime.toISOString(),
  };
}

function toLimitResponse(
  limit: ChargeResult,
  reason: "user" | "global"
): SendMessageResponse {
  // 503: the limit couldn't be checked, so the message is refused but no limit was reached
  if (limit.statusCode !== 429) {
    return {
      success: false,
      message: limit.message || "Chat is temporarily unavailable",
      error: "Chat limit unavailable",
    };
  }
  return {
    success: false,
    message: limit.message || "Chat is temporarily unavailable",
    error: reason === "user" ? "User chat limit reached" : "Daily chat limit reached",
    limitReached: { reason, resetTime: limit.resetTime?.toISOString() },
  };
}

export async function sendMessage(
  message: string,
  character: Character
): Promise<SendMessageResponse> {
  let model: string | undefined;
  try {
    const session = await getSession();
    if (!session?.userId) {
      return {
        success: false,
        message: "Authentication required to use the chatbot",
        error: "User not authenticated",
      };
    }

    // Validate input before anything is stored
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) {
      return {
        success: false,
        message: "Message cannot be empty",
        error: "Invalid message",
      };
    }

    if (text.length > CHAT_MAX_MESSAGE_LENGTH) {
      return {
        success: false,
        message: `Message is too long (max ${CHAT_MAX_MESSAGE_LENGTH} characters)`,
        error: "Invalid message",
      };
    }

    if (!character || !["yoda", "c3po"].includes(character)) {
      return {
        success: false,
        message: "Invalid character selection",
        error: "Invalid character",
      };
    }

    // The flag also hides the chat widget, but server actions can be called directly
    if (process.env.NEXT_PUBLIC_ENABLE_CHATBOT !== "true") {
      return {
        success: false,
        message: "Chat is disabled",
        error: "Chatbot disabled",
      };
    }

    const chatModel = getChatModel();
    if (!chatModel.configured) {
      await logError("Chat model not configured", new Error(chatModel.reason));
      return {
        success: false,
        message: "Chat service is temporarily unavailable",
        error: "Chat model not configured",
      };
    }

    // The user's own allowance first, so a refused user doesn't use the shared budget.
    // It counts messages, whatever the model does with them.
    const userLimit = await checkUserRateLimit(
      RATE_LIMIT_CONFIGS.CHAT_USER,
      "chat",
      session.userId
    );
    if (!userLimit.success) {
      return { ...toLimitResponse(userLimit, "user"), allowance: toAllowance(userLimit) };
    }
    const allowance = toAllowance(userLimit);

    // Signup is open, so a per-user limit alone wouldn't bound spend: cap all users together.
    // The cap counts model calls: a message that searches flights uses two or three.
    const chargeModelCall = () =>
      checkGlobalRateLimit(RATE_LIMIT_CONFIGS.CHAT_DAILY, "chat");
    const chatLimit = await chargeModelCall();
    if (!chatLimit.success) return { ...toLimitResponse(chatLimit, "global"), allowance };

    // Get or create conversation for this user and character
    const conversation = await getOrCreateConversation(
      session.userId,
      character
    );

    // Only the most recent messages are sent, so cost doesn't grow with the conversation
    const history = conversation.messages
      .slice(-CHAT_HISTORY_LIMIT)
      .map((msg) => ({
        role: msg.isUser ? ("user" as const) : ("assistant" as const),
        content: msg.content,
      }));

    model = chatModel.model.name;
    const response = await runChatTurn({
      model: chatModel.model,
      systemPrompt: getSystemPrompt(character),
      history,
      message: text,
      chargeModelCall,
    });

    if (!response) {
      return {
        success: false,
        message: "Failed to generate response",
        error: "Empty response from the chat model",
      };
    }

    // Store the exchange only once it succeeded, so history has no unanswered messages
    await addMessageToConversation(conversation.id, text, true);
    await addMessageToConversation(conversation.id, response, false);

    await CacheInvalidation.invalidateChatCaches(session.userId);

    return {
      success: true,
      message: "Message sent successfully",
      response,
      character,
      allowance,
    };
  } catch (error) {
    // The cap was reached between a flight search and the answer: nothing is stored
    if (error instanceof ChatLimitReachedError) {
      return toLimitResponse(error.limitResult, "global");
    }

    await logError("Error sending message to the chat model", error, {
      character,
      model,
      messageLength: typeof message === "string" ? message.length : 0,
      status: error instanceof ChatModelError ? error.status : undefined,
      code: error instanceof ChatModelError ? error.code : undefined,
    });

    return toErrorResponse(error);
  }
}
