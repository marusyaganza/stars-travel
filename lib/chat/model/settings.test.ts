// @vitest-environment node
import { describe, it, expect } from "vitest";
import { fromWireMessage, toWireRequest } from "./settings";

describe("toWireRequest", () => {
  it("sends a tool round trip in the OpenAI format", () => {
    const wire = toWireRequest({
      systemPrompt: "You are Yoda.",
      messages: [
        { role: "user", content: "Fly me to Hoth" },
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "call-1", name: "find_flights", arguments: '{"destination":"Hoth"}' }],
        },
        { role: "tool", toolCallId: "call-1", content: '{"flights":[]}' },
      ],
    });

    expect(wire.messages).toEqual([
      { role: "system", content: "You are Yoda." },
      { role: "user", content: "Fly me to Hoth" },
      {
        role: "assistant",
        // Cloudflare rejects null here
        content: "",
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "find_flights", arguments: '{"destination":"Hoth"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call-1", content: '{"flights":[]}' },
    ]);
    expect(wire).not.toHaveProperty("tools");
  });
});

describe("fromWireMessage", () => {
  it("reads text and tool calls", () => {
    expect(fromWireMessage({ content: " Hello " })).toEqual({ text: "Hello", toolCalls: [] });
  });

  it("accepts arguments sent as an object and a missing call id", () => {
    expect(
      fromWireMessage({
        content: null,
        tool_calls: [{ function: { name: "find_flights", arguments: { origin: "Hoth" } } }],
      })
    ).toEqual({
      text: "",
      toolCalls: [{ id: "call_0", name: "find_flights", arguments: '{"origin":"Hoth"}' }],
    });
  });

  it.each([
    ['"Safe, it is."', "Safe, it is."],
    ['""Safe, it is.""', "Safe, it is."],
    ["\u201CSafe, it is.\u201D", "Safe, it is."],
  ])("removes quotation marks around the whole reply: %s", (content, text) => {
    expect(fromWireMessage({ content }).text).toBe(text);
  });

  it.each([
    'Say "hello" to Endor, you will.',
    '"Oh my!" said the droid. "Hoth is cold."',
    '"Patience" you need.',
  ])("keeps quoted phrases: %s", (content) => {
    expect(fromWireMessage({ content }).text).toBe(content);
  });

  it("returns an empty reply for a missing message", () => {
    expect(fromWireMessage(undefined)).toEqual({ text: "", toolCalls: [] });
  });
});
