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
import { checkGlobalRateLimit, RATE_LIMIT_CONFIGS } from "@/lib/auth/rateLimit";
import { CHAT_HISTORY_LIMIT, CHAT_MAX_MESSAGE_LENGTH } from "@/constants";
import { ChatModelError, getChatModel } from "@/lib/chat/model";

export interface ChatMessage {
  content: string;
  isUser: boolean;
}

export interface SendMessageResponse extends ActionResponse {
  response?: string;
  character?: Character;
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

    // Signup is open, so a per-user limit alone wouldn't bound spend: cap all users together
    const chatLimit = await checkGlobalRateLimit(
      RATE_LIMIT_CONFIGS.CHAT_DAILY,
      "chat"
    );
    if (!chatLimit.success) {
      return {
        success: false,
        message: chatLimit.message || "Chat is temporarily unavailable",
        error:
          chatLimit.statusCode === 429
            ? "Daily chat limit reached"
            : "Chat limit unavailable",
      };
    }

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
    const response = await chatModel.model.reply({
      systemPrompt: getSystemPrompt(character),
      history,
      message: text,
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
    };
  } catch (error) {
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
