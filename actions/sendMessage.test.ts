import { describe, it, expect, vi, beforeEach } from "vitest";
import OpenAI from "openai";
import { sendMessage } from "./sendMessage";
import { getSession } from "@/lib/auth/session";
import {
  getOrCreateConversation,
  addMessageToConversation,
} from "@/lib/chat/chatUtils";
import { CacheInvalidation } from "@/lib/cache/databaseCache";
import { checkGlobalRateLimit } from "@/lib/auth/rateLimit";
import { CHAT_HISTORY_LIMIT, CHAT_MAX_MESSAGE_LENGTH } from "@/constants";

const mockCreate = vi.fn();

// Keep the real error classes, replace only the client
vi.mock("openai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("openai")>();
  class MockOpenAI {
    static APIError = actual.default.APIError;
    static APIConnectionError = actual.default.APIConnectionError;
    chat = { completions: { create: mockCreate } };
  }
  return { default: MockOpenAI };
});

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/chat/chatUtils", () => ({
  getOrCreateConversation: vi.fn(),
  addMessageToConversation: vi.fn(),
}));
vi.mock("@/lib/cache/databaseCache", () => ({
  CacheInvalidation: { invalidateChatCaches: vi.fn() },
}));
vi.mock("@/lib/logger-utils", () => ({ logError: vi.fn() }));
vi.mock("@/lib/auth/rateLimit", () => ({
  checkGlobalRateLimit: vi.fn(),
  RATE_LIMIT_CONFIGS: { CHAT_DAILY: {} },
}));

const mockGetSession = vi.mocked(getSession);
const mockChatLimit = vi.mocked(checkGlobalRateLimit);
const mockGetConversation = vi.mocked(getOrCreateConversation);
const mockAddMessage = vi.mocked(addMessageToConversation);

function completionWith(content: string | null) {
  return { choices: [{ message: { content } }] };
}

describe("sendMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_CHATBOT", "true");
    mockChatLimit.mockResolvedValue({ success: true });
    mockGetSession.mockResolvedValue({ userId: "user-1" });
    mockGetConversation.mockResolvedValue({ id: "conv-1", messages: [] });
    mockCreate.mockResolvedValue(completionWith(" Strong with the Force, you are. "));
  });

  it("returns the reply and stores both messages", async () => {
    const result = await sendMessage("  Hello  ", "yoda");

    expect(result).toMatchObject({
      success: true,
      response: "Strong with the Force, you are.",
      character: "yoda",
    });
    expect(mockAddMessage).toHaveBeenNthCalledWith(1, "conv-1", "Hello", true);
    expect(mockAddMessage).toHaveBeenNthCalledWith(
      2,
      "conv-1",
      "Strong with the Force, you are.",
      false
    );
    expect(CacheInvalidation.invalidateChatCaches).toHaveBeenCalledWith("user-1");
  });

  it("requires authentication", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await sendMessage("Hello", "yoda");

    expect(result.success).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", "   "],
    ["too long", "a".repeat(CHAT_MAX_MESSAGE_LENGTH + 1)],
  ])("rejects an %s message without storing it", async (_, message) => {
    const result = await sendMessage(message, "yoda");

    expect(result).toMatchObject({ success: false, error: "Invalid message" });
    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects an unknown character", async () => {
    const result = await sendMessage("Hello", "vader" as "yoda");

    expect(result).toMatchObject({ success: false, error: "Invalid character" });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("sends only the most recent history", async () => {
    const messages = Array.from({ length: CHAT_HISTORY_LIMIT + 5 }, (_, i) => ({
      content: `message ${i}`,
      isUser: i % 2 === 0,
    }));
    mockGetConversation.mockResolvedValue({ id: "conv-1", messages });

    await sendMessage("Hello", "c3po");

    const sent = mockCreate.mock.calls[0][0].messages;
    // system prompt + history window + new message
    expect(sent).toHaveLength(CHAT_HISTORY_LIMIT + 2);
    expect(sent[1].content).toBe("message 5");
    expect(sent.at(-1)).toEqual({ role: "user", content: "Hello" });
  });

  it("stores nothing when OpenAI fails", async () => {
    mockCreate.mockRejectedValue(new Error("boom"));

    const result = await sendMessage("Hello", "yoda");

    expect(result.success).toBe(false);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("does not leak raw error details", async () => {
    mockCreate.mockRejectedValue(new Error("secret internal detail"));

    const result = await sendMessage("Hello", "yoda");

    expect(JSON.stringify(result)).not.toContain("secret internal detail");
  });

  it("maps OpenAI rate limits and quota errors", async () => {
    mockCreate.mockRejectedValueOnce(
      OpenAI.APIError.generate(429, { error: { code: "rate_limit_exceeded" } }, "limit", new Headers())
    );
    expect(await sendMessage("Hello", "yoda")).toMatchObject({
      error: "Rate limit exceeded",
    });

    mockCreate.mockRejectedValueOnce(
      OpenAI.APIError.generate(429, { error: { code: "insufficient_quota" } }, "quota", new Headers())
    );
    expect(await sendMessage("Hello", "yoda")).toMatchObject({
      error: "Quota exceeded",
    });
  });

  it("reports a missing API key without calling OpenAI", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({ success: false });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("refuses when the chatbot is disabled, without using the daily budget", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_CHATBOT", "false");

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({ success: false, error: "Chatbot disabled" });
    expect(mockChatLimit).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("refuses when the daily chat limit is reached", async () => {
    mockChatLimit.mockResolvedValue({
      success: false,
      message: "Daily limit reached",
      statusCode: 429,
    });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({
      success: false,
      message: "Daily limit reached",
      error: "Daily chat limit reached",
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("refuses when the daily limit can't be enforced", async () => {
    mockChatLimit.mockResolvedValue({ success: false, statusCode: 503 });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({
      success: false,
      error: "Chat limit unavailable",
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
