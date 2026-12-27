// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ChatLimitReachedError, ChatTool, MAX_TOOL_CALLS, runChatTurn } from "./runChatTurn";
import { ChatReply } from "@/lib/chat/model";

vi.mock("@/lib/logger", () => ({ default: { info: vi.fn() } }));
vi.mock("@/lib/logger-utils", () => ({ logError: vi.fn() }));
vi.mock("@/lib/chat/tools/findFlights", () => ({
  findFlights: vi.fn(),
  findFlightsArgs: { safeParse: vi.fn() },
  findFlightsDefinition: { name: "find_flights", description: "", parameters: {} },
}));

const mockReply = vi.fn<(request: unknown) => Promise<ChatReply>>();
const mockRun = vi.fn();
const chargeModelCall = vi.fn();

const tool: ChatTool = {
  definition: { name: "find_flights", description: "Search", parameters: { type: "object" } },
  run: mockRun,
};

function toolCall(id: string, args = '{"destination":"Hoth"}') {
  return { text: "", toolCalls: [{ id, name: "find_flights", arguments: args }] };
}

function answer(text: string) {
  return { text, toolCalls: [] };
}

function run() {
  return runChatTurn({
    model: { name: "test", reply: mockReply },
    systemPrompt: "You are Yoda.",
    history: [{ role: "assistant", content: "Hello, young one." }],
    message: "Fly me to Hoth",
    tools: [tool],
    chargeModelCall,
  });
}

describe("runChatTurn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chargeModelCall.mockResolvedValue({ success: true });
    mockRun.mockResolvedValue({ flights: [{ from: "Alderaan", to: "Hoth" }] });
  });

  it("answers directly when the model calls no tool", async () => {
    mockReply.mockResolvedValue(answer("Cold, Hoth is."));

    expect(await run()).toBe("Cold, Hoth is.");
    expect(mockReply).toHaveBeenCalledTimes(1);
    expect(chargeModelCall).not.toHaveBeenCalled();
  });

  it("runs a tool call and sends the result back for the answer", async () => {
    mockReply
      .mockResolvedValueOnce(toolCall("call-1"))
      .mockResolvedValueOnce(answer("Alderaan to Hoth, Tuesday, there is."));

    expect(await run()).toBe("Alderaan to Hoth, Tuesday, there is.");
    expect(mockRun).toHaveBeenCalledWith({ destination: "Hoth" });
    expect(chargeModelCall).toHaveBeenCalledTimes(1);

    const second = mockReply.mock.calls[1][0] as { messages: unknown[] };
    expect(second.messages.slice(-2)).toEqual([
      { role: "assistant", content: "", toolCalls: toolCall("call-1").toolCalls },
      {
        role: "tool",
        toolCallId: "call-1",
        content: JSON.stringify({ flights: [{ from: "Alderaan", to: "Hoth" }] }),
      },
    ]);
  });

  it("sends an error back instead of running a call with invalid JSON", async () => {
    mockReply
      .mockResolvedValueOnce(toolCall("call-1", "{not json"))
      .mockResolvedValueOnce(answer("Hmm."));

    await run();

    expect(mockRun).not.toHaveBeenCalled();
    const second = mockReply.mock.calls[1][0] as { messages: { content: string }[] };
    expect(second.messages.at(-1)!.content).toContain("JSON");
  });

  it("sends an error back for an unknown tool", async () => {
    mockReply
      .mockResolvedValueOnce({ text: "", toolCalls: [{ id: "c", name: "book_flight", arguments: "{}" }] })
      .mockResolvedValueOnce(answer("Hmm."));

    await run();

    expect(mockRun).not.toHaveBeenCalled();
    const second = mockReply.mock.calls[1][0] as { messages: { content: string }[] };
    expect(second.messages.at(-1)!.content).toContain("Unknown tool");
  });

  it("stops offering tools after the call limit, so the loop ends", async () => {
    mockReply.mockResolvedValue(toolCall("call-n"));

    await run();

    expect(mockRun).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    expect(mockReply).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
    const last = mockReply.mock.calls.at(-1)![0] as { tools?: unknown };
    expect(last.tools).toBeUndefined();
  });

  it("answers every call in one reply, refusing those past the limit", async () => {
    mockReply
      .mockResolvedValueOnce({
        text: "",
        toolCalls: ["a", "b", "c"].map((id) => ({ id, name: "find_flights", arguments: "{}" })),
      })
      .mockResolvedValueOnce(answer("Done."));

    await run();

    expect(mockRun).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    const second = mockReply.mock.calls[1][0] as { messages: { role: string; content: string }[] };
    const results = second.messages.filter((m) => m.role === "tool");
    expect(results).toHaveLength(3);
    expect(results[2].content).toContain("limit");
  });

  it("stops when the daily cap refuses the next model call", async () => {
    chargeModelCall.mockResolvedValue({ success: false, statusCode: 429 });
    mockReply.mockResolvedValue(toolCall("call-1"));

    await expect(run()).rejects.toBeInstanceOf(ChatLimitReachedError);
    expect(mockReply).toHaveBeenCalledTimes(1);
  });

  it("tells the model when the tool fails, without failing the message", async () => {
    mockRun.mockRejectedValue(new Error("database down"));
    mockReply.mockResolvedValueOnce(toolCall("call-1")).mockResolvedValueOnce(answer("Hmm."));

    expect(await run()).toBe("Hmm.");
    const second = mockReply.mock.calls[1][0] as { messages: { content: string }[] };
    expect(second.messages.at(-1)!.content).toContain("unavailable");
    expect(second.messages.at(-1)!.content).not.toContain("database down");
  });
});
