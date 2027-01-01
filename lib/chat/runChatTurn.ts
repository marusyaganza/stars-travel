import logger from "@/lib/logger";
import { logError } from "@/lib/logger-utils";
import { ChatModel, ChatTurn, ToolCall, ToolDefinition } from "@/lib/chat/model";
import { findFlights, findFlightsArgs, findFlightsDefinition } from "@/lib/chat/tools/findFlights";

/** Tool calls allowed per user message; the model's last call is made without tools */
export const MAX_TOOL_CALLS = 2;

export interface ChatTool {
  definition: ToolDefinition;
  /** Checks the model's arguments and runs the tool; the result goes back to the model as JSON */
  run(args: unknown): Promise<unknown>;
}

export const CHAT_TOOLS: ChatTool[] = [
  {
    definition: findFlightsDefinition,
    async run(args) {
      const parsed = findFlightsArgs.safeParse(args);
      if (!parsed.success) {
        return {
          error: `Invalid arguments: ${parsed.error.issues
            .map((issue) => `${issue.path.join(".") || "arguments"} ${issue.message}`)
            .join("; ")}`,
        };
      }
      return findFlights(parsed.data);
    },
  },
];

/** What the daily cap answers when a model call is charged to it */
export interface ChargeResult {
  success: boolean;
  message?: string;
  statusCode?: number;
  resetTime?: Date;
}

/** Thrown when the shared daily cap refuses a further model call within one message */
export class ChatLimitReachedError extends Error {
  constructor(readonly limitResult: ChargeResult) {
    super("Chat limit reached during a tool call");
    this.name = "ChatLimitReachedError";
  }
}

async function runToolCall(call: ToolCall, tools: ChatTool[]): Promise<unknown> {
  const tool = tools.find((t) => t.definition.name === call.name);
  if (!tool) return { error: `Unknown tool "${call.name}"` };

  let args: unknown;
  try {
    args = JSON.parse(call.arguments || "{}");
  } catch {
    return { error: "Arguments must be a JSON object" };
  }

  const start = Date.now();
  try {
    const result = await tool.run(args);
    logger.info({
      message: "Chat tool call",
      data: { tool: call.name, args, ms: Date.now() - start },
    });
    return result;
  } catch (error) {
    await logError("Chat tool call failed", error, { tool: call.name, args });
    return { error: "The search is unavailable right now." };
  }
}

/**
 * One user message: the model may call tools, up to MAX_TOOL_CALLS, before it answers.
 * Every model call after the first is charged to the daily cap by `chargeModelCall`
 * (the caller charges the first one), which returns false when the cap refuses it.
 */
export async function runChatTurn(options: {
  model: ChatModel;
  systemPrompt: string;
  history: ChatTurn[];
  message: string;
  tools?: ChatTool[];
  chargeModelCall: () => Promise<ChargeResult>;
}): Promise<string> {
  const tools = options.tools ?? CHAT_TOOLS;
  const messages: ChatTurn[] = [...options.history, { role: "user", content: options.message }];
  let toolCallsUsed = 0;

  for (;;) {
    const offerTools = tools.length > 0 && toolCallsUsed < MAX_TOOL_CALLS;
    const reply = await options.model.reply({
      systemPrompt: options.systemPrompt,
      messages,
      tools: offerTools ? tools.map((t) => t.definition) : undefined,
    });

    if (!offerTools || reply.toolCalls.length === 0) return reply.text;

    messages.push({ role: "assistant", content: reply.text, toolCalls: reply.toolCalls });
    // Every call needs an answer, even past the limit, or the provider rejects the next request
    for (const call of reply.toolCalls) {
      const result =
        toolCallsUsed < MAX_TOOL_CALLS
          ? (toolCallsUsed++, await runToolCall(call, tools))
          : { error: "Tool call limit reached. Answer with what you have." };
      messages.push({ role: "tool", toolCallId: call.id, content: JSON.stringify(result) });
    }

    const charged = await options.chargeModelCall();
    if (!charged.success) throw new ChatLimitReachedError(charged);
  }
}
