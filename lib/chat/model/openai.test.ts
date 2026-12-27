// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import OpenAI from "openai";
import { createOpenAIModel } from "./openai";
import { ChatModelError } from "./types";
import { REPLY_SETTINGS } from "./settings";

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

const model = createOpenAIModel({ apiKey: "key-1", model: "gpt-test" });

const request = {
  systemPrompt: "You are C-3PO.",
  messages: [
    { role: "user" as const, content: "Hi" },
    { role: "user" as const, content: "Is Hoth safe?" },
  ],
};

function apiError(status: number, code?: string) {
  return OpenAI.APIError.generate(status, { error: { code } }, "error", new Headers());
}

async function replyError() {
  return model.reply(request).then(
    () => expect.fail("expected an error"),
    (error: unknown) => error as ChatModelError
  );
}

describe("createOpenAIModel", () => {
  beforeEach(() => {
    mockCreate.mockReset();
  });

  it("sends the conversation with the shared reply settings", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: " Oh my! " } }] });

    expect(await model.reply(request)).toEqual({ text: "Oh my!", toolCalls: [] });
    expect(mockCreate).toHaveBeenCalledWith({
      model: "gpt-test",
      messages: [
        { role: "system", content: "You are C-3PO." },
        { role: "user", content: "Hi" },
        { role: "user", content: "Is Hoth safe?" },
      ],
      ...REPLY_SETTINGS,
    });
  });

  it.each([
    ["an invalid key", apiError(401), "configuration"],
    ["used-up quota", apiError(429, "insufficient_quota"), "quota"],
    ["a rate limit", apiError(429, "rate_limit_exceeded"), "busy"],
    ["a server error", apiError(500), "unknown"],
    ["a failed connection", new OpenAI.APIConnectionError({ message: "down" }), "network"],
  ])("maps %s to %s", async (_, error, kind) => {
    mockCreate.mockRejectedValue(error);

    expect(await replyError()).toMatchObject({ kind });
  });

  it("passes other errors through unchanged", async () => {
    const error = new Error("boom");
    mockCreate.mockRejectedValue(error);

    expect(await replyError()).toBe(error);
  });
});
