import { describe, it, expect, vi, beforeEach } from "vitest";
import { sendMessage } from "./sendMessage";
import { getSession } from "@/lib/auth/session";
import {
  getOrCreateConversation,
  addMessageToConversation,
} from "@/lib/chat/chatUtils";
import { CacheInvalidation } from "@/lib/cache/databaseCache";
import { checkGlobalRateLimit, checkUserRateLimit } from "@/lib/auth/rateLimit";
import { CHAT_HISTORY_LIMIT, CHAT_MAX_MESSAGE_LENGTH } from "@/constants";
import { ChatModelError, getChatModel } from "@/lib/chat/model";

const mockReply = vi.fn();

// Keep the real error class, replace only the model
vi.mock("@/lib/chat/model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chat/model")>()),
  getChatModel: vi.fn(),
}));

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
  checkUserRateLimit: vi.fn(),
  RATE_LIMIT_CONFIGS: { CHAT_DAILY: { name: "daily" }, CHAT_USER: { name: "user" } },
}));

const mockGetSession = vi.mocked(getSession);
const mockChatLimit = vi.mocked(checkGlobalRateLimit);
const mockUserLimit = vi.mocked(checkUserRateLimit);
const RESET = new Date("2027-01-01T12:00:00Z");
const mockGetConversation = vi.mocked(getOrCreateConversation);
const mockAddMessage = vi.mocked(addMessageToConversation);
const mockGetChatModel = vi.mocked(getChatModel);

describe("sendMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetChatModel.mockReturnValue({
      configured: true,
      model: { name: "test:model", reply: mockReply },
    });
    vi.stubEnv("NEXT_PUBLIC_ENABLE_CHATBOT", "true");
    mockChatLimit.mockResolvedValue({ success: true });
    mockUserLimit.mockResolvedValue({ success: true, remaining: 9, resetTime: RESET });
    mockGetSession.mockResolvedValue({ userId: "user-1" });
    mockGetConversation.mockResolvedValue({ id: "conv-1", messages: [] });
    mockReply.mockResolvedValue({ text: "Strong with the Force, you are.", toolCalls: [] });
  });

  it("returns the reply and stores both messages", async () => {
    const result = await sendMessage("  Hello  ", "yoda");

    expect(mockReply).toHaveBeenCalledWith({
      systemPrompt: expect.stringContaining("Yoda"),
      messages: [{ role: "user", content: "Hello" }],
      tools: [expect.objectContaining({ name: "find_flights" })],
    });

    expect(result).toMatchObject({
      success: true,
      response: "Strong with the Force, you are.",
      character: "yoda",
      allowance: { remaining: 9, limit: 10, resetTime: "2027-01-01T12:00:00.000Z" },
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
    expect(mockReply).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", "   "],
    ["too long", "a".repeat(CHAT_MAX_MESSAGE_LENGTH + 1)],
  ])("rejects an %s message without storing it", async (_, message) => {
    const result = await sendMessage(message, "yoda");

    expect(result).toMatchObject({ success: false, error: "Invalid message" });
    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(mockReply).not.toHaveBeenCalled();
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

    const { messages: sent } = mockReply.mock.calls[0][0];
    // history window + new message
    expect(sent).toHaveLength(CHAT_HISTORY_LIMIT + 1);
    expect(sent[0]).toEqual({ role: "assistant", content: "message 5" });
    expect(sent.at(-2)).toEqual({ role: "user", content: "message 14" });
    expect(sent.at(-1)).toEqual({ role: "user", content: "Hello" });
  });

  it("stores nothing when the model fails", async () => {
    mockReply.mockRejectedValue(new Error("boom"));

    const result = await sendMessage("Hello", "yoda");

    expect(result.success).toBe(false);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("does not leak raw error details", async () => {
    mockReply.mockRejectedValue(new Error("secret internal detail"));

    const result = await sendMessage("Hello", "yoda");

    expect(JSON.stringify(result)).not.toContain("secret internal detail");
  });

  it("refuses an empty reply without storing it", async () => {
    mockReply.mockResolvedValue({ text: "", toolCalls: [] });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({ success: false });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it.each([
    ["configuration", "Configuration error"],
    ["quota", "Quota exceeded"],
    ["busy", "Service busy"],
    ["network", "Network error"],
    ["unknown", "Chat service error"],
  ] as const)("maps a %s error from the model", async (kind, error) => {
    mockReply.mockRejectedValue(new ChatModelError(kind, "details"));

    expect(await sendMessage("Hello", "yoda")).toMatchObject({
      success: false,
      error,
    });
  });

  it("reports a missing model configuration without using the daily budget", async () => {
    mockGetChatModel.mockReturnValue({
      configured: false,
      reason: "Missing CLOUDFLARE_API_TOKEN",
    });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({
      success: false,
      error: "Chat model not configured",
    });
    expect(mockChatLimit).not.toHaveBeenCalled();
  });

  it("refuses when the chatbot is disabled, without using the daily budget", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_CHATBOT", "false");

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({ success: false, error: "Chatbot disabled" });
    expect(mockChatLimit).not.toHaveBeenCalled();
    expect(mockReply).not.toHaveBeenCalled();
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
      limitReached: { reason: "global" },
    });
    expect(mockReply).not.toHaveBeenCalled();
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("refuses without storing when the cap is reached after a flight search", async () => {
    mockChatLimit
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, message: "Daily limit reached", statusCode: 429 });
    mockReply.mockResolvedValue({
      text: "",
      toolCalls: [{ id: "call-1", name: "unknown_tool", arguments: "{}" }],
    });

    const result = await sendMessage("Fly me to Hoth", "yoda");

    expect(result).toMatchObject({ success: false, error: "Daily chat limit reached" });
    expect(mockReply).toHaveBeenCalledTimes(1);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("refuses when the daily limit can't be enforced", async () => {
    mockChatLimit.mockResolvedValue({ success: false, statusCode: 503 });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({
      success: false,
      error: "Chat limit unavailable",
    });
    expect(mockReply).not.toHaveBeenCalled();
  });

  it("checks the user's limit before the shared cap", async () => {
    await sendMessage("Hello", "yoda");

    expect(mockUserLimit).toHaveBeenCalledWith({ name: "user" }, "chat", "user-1");
    expect(mockUserLimit.mock.invocationCallOrder[0]).toBeLessThan(
      mockChatLimit.mock.invocationCallOrder[0]
    );
  });

  it("refuses a user over their limit with the reset time, without using the shared cap", async () => {
    mockUserLimit.mockResolvedValue({
      success: false,
      message: "You have used all your chat messages for now.",
      statusCode: 429,
      remaining: 0,
      resetTime: RESET,
    });

    const result = await sendMessage("Hello", "c3po");

    expect(result).toEqual({
      success: false,
      message: "You have used all your chat messages for now.",
      error: "User chat limit reached",
      limitReached: { reason: "user", resetTime: "2027-01-01T12:00:00.000Z" },
      allowance: { remaining: 0, limit: 10, resetTime: "2027-01-01T12:00:00.000Z" },
    });
    expect(mockChatLimit).not.toHaveBeenCalled();
    expect(mockReply).not.toHaveBeenCalled();
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it("refuses when the user's limit can't be enforced", async () => {
    mockUserLimit.mockResolvedValue({ success: false, statusCode: 503 });

    const result = await sendMessage("Hello", "yoda");

    expect(result).toMatchObject({ success: false, error: "Chat limit unavailable" });
    expect(result.limitReached).toBeUndefined();
    expect(mockChatLimit).not.toHaveBeenCalled();
  });
});
