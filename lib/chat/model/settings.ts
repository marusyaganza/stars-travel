import { ChatReply, ChatRequest, ToolCall } from "./types";

// Shared by every provider, so replies stay comparable when the provider changes
export const REPLY_SETTINGS = {
  max_tokens: 150,
  temperature: 0.8,
  presence_penalty: 0.6,
  frequency_penalty: 0.3,
  stop: ["\n\n", "User:", "Assistant:"], // Natural stopping points
};

// Both providers speak the OpenAI Chat Completions format
export function toWireRequest({ systemPrompt, messages, tools }: ChatRequest) {
  return {
    messages: [
      { role: "system" as const, content: systemPrompt },
      ...messages.map((turn) => {
        if (turn.role === "tool") {
          return { role: "tool" as const, tool_call_id: turn.toolCallId, content: turn.content };
        }
        if (turn.role === "assistant" && turn.toolCalls?.length) {
          return {
            role: "assistant" as const,
            // Cloudflare rejects null content on a tool-call message
            content: turn.content,
            tool_calls: turn.toolCalls.map((call) => ({
              id: call.id,
              type: "function" as const,
              function: { name: call.name, arguments: call.arguments },
            })),
          };
        }
        return { role: turn.role, content: turn.content };
      }),
    ],
    ...(tools?.length
      ? {
          tools: tools.map((tool) => ({
            type: "function" as const,
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          })),
        }
      : {}),
  };
}

interface WireToolCall {
  id?: unknown;
  function?: { name?: unknown; arguments?: unknown };
}

// Matching quotes around the whole reply, possibly doubled: ""Safe, it is.""
const WRAPPING_QUOTES = /^(["\u201C\u201D]+)([\s\S]*?)["\u201C\u201D]+$/;

/** The reply without whitespace or quotation marks around it, which models sometimes add */
function cleanText(content: unknown): string {
  if (typeof content !== "string") return "";
  const text = content.trim();
  const inner = WRAPPING_QUOTES.exec(text)?.[2];
  // Only when the quotes wrap the whole reply, not a quoted phrase at either end
  return inner !== undefined && !/["\u201C\u201D]/.test(inner) ? inner.trim() : text;
}

export function fromWireMessage(message: unknown): ChatReply {
  const msg = (message ?? {}) as { content?: unknown; tool_calls?: unknown };
  const calls = Array.isArray(msg.tool_calls) ? (msg.tool_calls as WireToolCall[]) : [];

  const toolCalls: ToolCall[] = calls.map((call, index) => {
    const args = call.function?.arguments;
    return {
      id: typeof call.id === "string" && call.id ? call.id : `call_${index}`,
      name: typeof call.function?.name === "string" ? call.function.name : "",
      // Some models send parsed objects instead of JSON text
      arguments: typeof args === "string" ? args : JSON.stringify(args ?? {}),
    };
  });

  return {
    text: cleanText(msg.content),
    toolCalls,
  };
}
