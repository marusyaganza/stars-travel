"use server";

import OpenAI from "openai";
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
  if (error instanceof OpenAI.APIError) {
    if (error.status === 401) {
      return {
        success: false,
        message: "Chat service configuration error",
        error: "API key issue",
      };
    }
    if (error.status === 429) {
      const quotaExceeded = error.code === "insufficient_quota";
      return {
        success: false,
        message: quotaExceeded
          ? "Chat service quota exceeded. Please try again later."
          : "Chat service is busy. Please try again in a moment.",
        error: quotaExceeded ? "Quota exceeded" : "Rate limit exceeded",
      };
    }
    if (error instanceof OpenAI.APIConnectionError) {
      return {
        success: false,
        message: "Network error. Please check your connection and try again.",
        error: "Network error",
      };
    }
  }

  return {
    success: false,
    message: "Failed to send message. Please try again.",
    error: "Chat service error",
  };
}

export async function sendMessage(
  message: string,
  character: Character
): Promise<SendMessageResponse> {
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

    if (!process.env.OPENAI_API_KEY) {
      await logError(
        "OpenAI API key not configured",
        new Error("Missing OPENAI_API_KEY")
      );
      return {
        success: false,
        message: "Chat service is temporarily unavailable",
        error: "OpenAI API key not configured",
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

    const openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });

    // Only the most recent messages are sent, so cost doesn't grow with the conversation
    const history = conversation.messages.slice(-CHAT_HISTORY_LIMIT);

    const messages: Array<{
      role: "system" | "user" | "assistant";
      content: string;
    }> = [
      { role: "system", content: getSystemPrompt(character) },
      ...history.map((msg) => ({
        role: (msg.isUser ? "user" : "assistant") as "user" | "assistant",
        content: msg.content,
      })),
      { role: "user", content: text },
    ];

    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-3.5-turbo",
      messages,
      max_tokens: 150,
      temperature: 0.8,
      presence_penalty: 0.6,
      frequency_penalty: 0.3,
      stop: ["\n\n", "User:", "Assistant:"], // Natural stopping points
    });
    const response = completion.choices[0]?.message?.content?.trim();

    if (!response) {
      return {
        success: false,
        message: "Failed to generate response",
        error: "Empty response from OpenAI",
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
    await logError("Error sending message to OpenAI", error, {
      character,
      messageLength: typeof message === "string" ? message.length : 0,
      status: error instanceof OpenAI.APIError ? error.status : undefined,
    });

    return toErrorResponse(error);
  }
}
