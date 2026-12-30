// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createCloudflareModel } from "./cloudflare";
import { ChatModelError } from "./types";
import { REPLY_SETTINGS } from "./settings";

const mockFetch = vi.fn();

const model = createCloudflareModel({
  accountId: "account-1",
  apiToken: "token-1",
  model: "@cf/test/model",
});

const history = [
  { role: "user" as const, content: "Hi" },
  { role: "assistant" as const, content: "Hello, young one." },
];

const request = {
  systemPrompt: "You are Yoda.",
  messages: [...history, { role: "user" as const, content: "Where to go?" }],
};

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function cloudflareError(status: number, code: number) {
  return jsonResponse(status, {
    success: false,
    errors: [{ code, message: "details" }],
  });
}

async function replyError() {
  return model.reply(request).then(
    () => expect.fail("expected an error"),
    (error: unknown) => error as ChatModelError
  );
}

describe("createCloudflareModel", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the conversation to the account's OpenAI-compatible endpoint", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(200, { choices: [{ message: { content: " Tatooine, go to. " } }] })
    );

    expect(await model.reply(request)).toEqual({ text: "Tatooine, go to.", toolCalls: [] });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1/chat/completions"
    );
    expect(init.headers.Authorization).toBe("Bearer token-1");
    expect(JSON.parse(init.body)).toEqual({
      model: "@cf/test/model",
      messages: [
        { role: "system", content: "You are Yoda." },
        ...history,
        { role: "user", content: "Where to go?" },
      ],
      ...REPLY_SETTINGS,
    });
  });

  it("returns an empty reply when the model returns no content", async () => {
    mockFetch.mockResolvedValue(jsonResponse(200, { choices: [{ message: { content: null } }] }));

    expect(await model.reply(request)).toEqual({ text: "", toolCalls: [] });
  });

  it("offers tools and returns the model's tool calls", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(200, {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: { name: "find_flights", arguments: '{"destination":"Hoth"}' },
                },
              ],
            },
          },
        ],
      })
    );
    const tool = { name: "find_flights", description: "Search", parameters: { type: "object" } };

    const reply = await model.reply({ ...request, tools: [tool] });

    expect(reply).toEqual({
      text: "",
      toolCalls: [{ id: "call-1", name: "find_flights", arguments: '{"destination":"Hoth"}' }],
    });
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).tools).toEqual([
      { type: "function", function: tool },
    ]);
  });

  it.each([
    ["an invalid token", 401, 10000, "configuration"],
    ["an unknown model", 400, 5007, "configuration"],
    ["the daily free allocation used up", 429, 3036, "quota"],
    ["capacity exceeded", 429, 3040, "busy"],
    ["a server error", 500, 0, "busy"],
    ["a bad request", 400, 3003, "unknown"],
  ])("maps %s to %s", async (_, status, code, kind) => {
    mockFetch.mockResolvedValue(cloudflareError(status, code));

    const error = await replyError();

    expect(error).toBeInstanceOf(ChatModelError);
    expect(error).toMatchObject({ kind, status, code });
  });

  it("maps an error without a JSON body by its status", async () => {
    mockFetch.mockResolvedValue(new Response("Bad gateway", { status: 502 }));

    expect(await replyError()).toMatchObject({ kind: "busy", status: 502 });
  });

  it("maps a failed connection to a network error", async () => {
    mockFetch.mockRejectedValue(new TypeError("fetch failed"));

    expect(await replyError()).toMatchObject({ kind: "network" });
  });

  it("maps a timeout to busy", async () => {
    mockFetch.mockRejectedValue(new DOMException("timed out", "TimeoutError"));

    expect(await replyError()).toMatchObject({ kind: "busy" });
  });
});
